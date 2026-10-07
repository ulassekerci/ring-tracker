// `pnpm db:setup`: applies the numbered SQL files the database `DATABASE_URL` names doesn't have yet.
import postgres from 'postgres'
import { applySqlFiles } from './apply.ts'

const url = process.env.DATABASE_URL
if (!url) throw new Error('DATABASE_URL is not set')

const sql = postgres(url, { onnotice: () => {} })
try {
  const applied = await applySqlFiles(sql)
  for (const name of applied) console.log(`applied ${name}`)
  if (applied.length === 0) console.log('nothing to apply')
} finally {
  await sql.end()
}
