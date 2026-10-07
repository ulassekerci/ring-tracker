import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import type postgres from 'postgres'

/** `packages/db`, where the numbered SQL files are. */
const packageDir = join(import.meta.dirname, '..')

/**
 * Applies the numbered SQL files of `dir` that the database doesn't remember yet, and returns their
 * names. The order is by the number in front of the name, as a number, then by name. A file and its
 * row in `applied_sql_files` are one transaction.
 */
export async function applySqlFiles(sql: postgres.Sql, dir = packageDir): Promise<string[]> {
  await sql`
    create table if not exists applied_sql_files (
      name text primary key,
      applied_at timestamptz not null default now()
    )`
  const rows = await sql<{ name: string }[]>`select name from applied_sql_files`
  const remembered = new Set(rows.map((row) => row.name))

  const names = (await readdir(dir))
    .filter((name) => /^\d+_.*\.sql$/.test(name))
    .sort((a, b) => parseInt(a) - parseInt(b) || (a < b ? -1 : 1))
  const applied: string[] = []
  for (const name of names) {
    if (remembered.has(name)) continue
    const text = await readFile(join(dir, name), 'utf8')
    try {
      await sql.begin(async (tx) => {
        await tx.unsafe(text)
        await tx`insert into applied_sql_files (name) values (${name})`
      })
    } catch (error) {
      throw new Error(`${name}: ${error instanceof Error ? error.message : error}`, { cause: error })
    }
    applied.push(name)
  }
  return applied
}
