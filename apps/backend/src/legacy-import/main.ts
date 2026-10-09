// `pnpm legacy-import`: brings the legacy logs into the record in the Postgres `DATABASE_URL` names, and prints
// what it read and wrote. `LEGACY_DATABASE_URL` names the legacy logger's Postgres and `RESTORED_DATABASE_URL`
// the one the 2026-01-18 backup was restored to. It writes to neither.
import { importLegacy } from './legacy-import.ts'
import { reportText } from './report.ts'

/** A database's address, from the environment. */
function address(variable: string): string {
  const url = process.env[variable]
  if (!url) throw new Error(`${variable} is not set`)
  return url
}

const report = await importLegacy({
  databaseUrl: address('DATABASE_URL'),
  legacyUrl: address('LEGACY_DATABASE_URL'),
  restoredUrl: address('RESTORED_DATABASE_URL'),
})
console.log(reportText(report))
