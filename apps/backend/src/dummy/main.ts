// A dummy backend for a page run on your own machine, at any hour: it answers as the backend does, with the
// route data from `data/`, and a live response made up for a time of a service day, with made-up buses on that
// day's timetable. Its clock runs on from that time. It reads no database, and lets any origin read its answers.
//
// `pnpm dummy` starts it at 12:15 of the latest weekday with a timetable. A time as HH:mm and a service day as
// YYYY-MM-DD, in either order, start it at another.
import { serve } from '@hono/node-server'
import { DateTime } from 'luxon'
import { createApp } from '../api/app.ts'
import { liveCopy } from '../api/live.ts'
import { DataError, loadData, serviceDayOf, ServiceTime } from '../data/load.ts'
import { createDummy, dummyDay } from './dummy.ts'

const args = process.argv.slice(2)
const at = args.find((arg) => /^\d\d:\d\d$/.test(arg)) ?? '12:15'
const asked = args.find((arg) => /^\d{4}-\d\d-\d\d$/.test(arg))
const unknown = args.filter((arg) => arg !== at && arg !== asked)
if (unknown.length > 0) fail(`not a time as HH:mm or a service day as YYYY-MM-DD: ${unknown.join(' ')}`)

let data
try {
  data = loadData()
} catch (error) {
  if (!(error instanceof DataError)) throw error
  fail(`data/ can't be loaded. ${error.message}`)
}

const day = asked ?? dummyDay(data, serviceDayOf(DateTime.now()))
if (!day) fail('no weekday within a year has a timetable')
if (data.serviceDay(day).departures.length === 0) fail(`${day} has no timetable`)
const time = ServiceTime.fromFormat(at, 'HH:mm')
if (!time) fail(`${at} is not a time`)

const startsAt = time.toLuxon(day).toMillis()
const shift = startsAt - Date.now()
const now = () => new Date(Date.now() + shift)
const dummy = createDummy(data, day)
const app = createApp(data, {
  pageOrigin: '*',
  now,
  live: () => liveCopy(JSON.stringify(dummy(DateTime.fromJSDate(now())))),
})

serve({ fetch: app.fetch, port: Number(process.env.PORT ?? 3000) }, ({ port }) => {
  console.log(`dummy: listening on port ${port}, at ${at} of ${day}`)
})

function fail(problem: string): never {
  console.error(`dummy: not starting, as ${problem}`)
  process.exit(1)
}
