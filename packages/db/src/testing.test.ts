import postgres from 'postgres'
import { expect, onTestFinished, test } from 'vitest'
import { applySqlFiles } from './apply.ts'
import { createTestDatabase } from './testing.ts'

async function testDatabase() {
  const db = await createTestDatabase()
  onTestFinished(() => db.drop())
  return db
}

async function nameOf(sql: postgres.Sql): Promise<string> {
  const [row] = await sql<{ name: string }[]>`select current_database() as name`
  return row!.name
}

test('each test database is a new database on the server DATABASE_URL points at', async () => {
  const first = await testDatabase()
  const second = await testDatabase()

  const given = new URL(process.env.DATABASE_URL!)
  const names = [await nameOf(first.sql), await nameOf(second.sql), given.pathname.slice(1)]
  expect(new Set(names).size).toBe(3)
  expect(new URL(first.url).host === given.host).toBe(true)
})

test('every numbered SQL file is already applied to it', async () => {
  const db = await testDatabase()

  expect(await applySqlFiles(db.sql)).toEqual([])
})

test('its address opens the same database from another connection', async () => {
  const db = await testDatabase()
  const other = postgres(db.url, { max: 1 })
  onTestFinished(() => other.end())

  expect(await nameOf(other)).toBe(await nameOf(db.sql))
})

test('dropping it removes the database', async () => {
  const db = await createTestDatabase()
  const name = await nameOf(db.sql)

  await db.drop()

  const late = postgres(db.url, { max: 1 })
  onTestFinished(() => late.end())
  await expect(late`select 1`).rejects.toThrow(`database "${name}" does not exist`)
})
