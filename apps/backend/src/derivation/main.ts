// `pnpm derive <first service day> [<last service day>]`: derives those days' trips and their stop passages
// from the record in the Postgres `DATABASE_URL` names, replaces those days' trips and stop passages with
// them, and prints how each line's departures came out. With one day it derives that day.
import { loadData } from '../data/load.ts'
import { deriveTrips } from './derive.ts'
import { reportText } from './report.ts'

const [from, to = from, ...more] = process.argv.slice(2)
if (!from || !to || more.length > 0) {
  throw new Error('run it as: pnpm derive <first service day> [<last service day>]')
}
const databaseUrl = process.env.DATABASE_URL
if (!databaseUrl) throw new Error('DATABASE_URL is not set')

console.log(reportText(await deriveTrips({ data: loadData(), databaseUrl, from, to })))
