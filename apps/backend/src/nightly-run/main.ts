// `pnpm nightly-run [<first service day> [<last service day>]]`: the nightly run, on the Postgres
// `DATABASE_URL` names. It prints how each line's departures came out in the days it derived, and how long it
// took.
//
// With no day it is the run the backend's timer starts at 06:05. With days it is a run by hand, which derives
// them whatever their fingerprints: with one day that day, with two every day from the first to the last.
import { loadData } from '../data/load.ts'
import { reportText } from '../derivation/report.ts'
import { nightlyRun } from './nightly-run.ts'

const startedAt = performance.now()
const [first, last = first, ...more] = process.argv.slice(2)
if (more.length > 0) {
  throw new Error('run it as: pnpm nightly-run [<first service day> [<last service day>]]')
}
const databaseUrl = process.env.DATABASE_URL
if (!databaseUrl) throw new Error('DATABASE_URL is not set')

const days = first && last ? { first, last } : undefined
console.log(reportText(await nightlyRun({ data: loadData(), databaseUrl, days })))
console.log(`The run took ${Math.round((performance.now() - startedAt) / 1000)} s.`)
