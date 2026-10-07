import { randomUUID } from 'node:crypto'
import postgres from 'postgres'

export interface TestDatabase {
  /** A client connected to the test database. */
  sql: postgres.Sql
  /** The test database's address, for code that opens its own connection. */
  url: string
  /** Closes `sql` and drops the database. */
  drop(): Promise<void>
}

/**
 * Creates a database with a unique name and nothing in it, on the server `DATABASE_URL` points at.
 * The database `DATABASE_URL` names is connected to only to create and to drop the new one.
 */
export async function createEmptyDatabase(): Promise<TestDatabase> {
  const serverUrl = process.env.DATABASE_URL
  if (!serverUrl) throw new Error('DATABASE_URL is not set')

  const name = `ring_test_${randomUUID().replaceAll('-', '')}`
  // template0 can't be connected to, so no other session can block the copy.
  await onServer(serverUrl, (server) => server.unsafe(`create database ${name} template template0`))

  const url = new URL(serverUrl)
  url.pathname = `/${name}`
  const sql = postgres(url.href, { onnotice: () => {} })

  return {
    sql,
    url: url.href,
    async drop() {
      await sql.end({ timeout: 5 })
      await onServer(serverUrl, (server) => server.unsafe(`drop database ${name} with (force)`))
    },
  }
}

async function onServer(serverUrl: string, run: (server: postgres.Sql) => Promise<unknown>): Promise<void> {
  const server = postgres(serverUrl, { max: 1, onnotice: () => {} })
  try {
    await run(server)
  } finally {
    await server.end()
  }
}
