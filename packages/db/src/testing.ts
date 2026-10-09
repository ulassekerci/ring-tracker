import { applySqlFiles } from './apply.ts'
import { createEmptyDatabase } from './empty-database.ts'
import type { TestDatabase } from './empty-database.ts'

// A database with nothing in it, for a test that makes up another Postgres than ours, such as a legacy one.
export { createEmptyDatabase }
export type { TestDatabase }

/**
 * A test's own database: a new one with a unique name, on the server `DATABASE_URL` points at,
 * with every numbered SQL file applied. Create it in `beforeAll` and drop it in `afterAll`.
 */
export async function createTestDatabase(): Promise<TestDatabase> {
  const db = await createEmptyDatabase()
  try {
    await applySqlFiles(db.sql)
  } catch (error) {
    await db.drop()
    throw error
  }
  return db
}
