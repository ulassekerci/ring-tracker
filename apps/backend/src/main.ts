// The backend: loads `data/`, then history and the replay's results from the last finished nightly run in the
// Postgres `DATABASE_URL` names, rebuilds today from the record there, then keeps reading the record and
// answers the page. It refuses to start on a `data/` file it can't load.
//
// At 06:05 it starts the nightly run, and at 09:00 the 09:00 check, each as its own process.
import { join } from 'node:path'
import { serve } from '@hono/node-server'
import { createBackend } from './backend.ts'
import { everyDayAt } from './daily-timer.ts'
import { DataError, loadData } from './data/load.ts'
import { inOwnProcess } from './own-process.ts'

/** How often the record is read when no notification asks for it, in ms. */
const readEvery = 3_000

/** How often the live response is made anew, in ms. */
const refreshEvery = 1_000

const databaseUrl = process.env.DATABASE_URL
if (!databaseUrl) throw new Error('DATABASE_URL is not set')

let data
try {
  data = loadData()
} catch (error) {
  if (!(error instanceof DataError)) throw error
  console.error(`backend: not starting, as data/ can't be loaded. ${error.message}`)
  process.exit(1)
}

// `PAGE_ORIGIN` is for a page served somewhere else, such as a local one.
const backend = createBackend({ data, databaseUrl, pageOrigin: process.env.PAGE_ORIGIN || undefined })

// Until today is rebuilt every answer is "not ready".
serve({ fetch: backend.app.fetch, port: Number(process.env.PORT ?? 3000) }, ({ port }) => {
  console.log(`backend: listening on port ${port}`)
})

let reading = false
let askedMeanwhile = false
let rebuilt = false
let failing = false
let loadFailing = false
const rebuildStartedAt = performance.now()

/**
 * Reads the record, one read at a time. A read asked for while one is under way follows it: the one under
 * way may have looked before the row it was asked for was written.
 */
async function read() {
  if (reading) {
    askedMeanwhile = true
    return
  }
  reading = true
  try {
    do {
      askedMeanwhile = false
      const result = await backend.read()
      if (result.successful) {
        const { loaded, loadError } = result
        if (loaded) {
          const { run, trips, took } = loaded
          if (run === undefined) console.log('backend: no nightly run has finished, so no line shows estimates')
          else console.log(`backend: history loaded from nightly run ${run}: ${trips} trips in ${took} ms`)
        }
        if (loadError && !loadFailing) {
          console.error(
            `backend: what the newest nightly run left can't be loaded, so it keeps what it has: ${reason(loadError)}`,
          )
        }
        loadFailing = Boolean(loadError)
      }
      if (result.successful && !rebuilt) {
        // Counted from the first read's start: a slow rebuild's answer comes to a later read.
        const took = Math.round(performance.now() - rebuildStartedAt)
        console.log(`backend: today rebuilt from ${result.rows} rows of the record in ${took} ms`)
        rebuilt = true
      }
      if (!result.successful && !failing) {
        console.error(`backend: reads of the record are failing: ${reason(result.error)}`)
      }
      if (result.successful && failing) console.log('backend: reads of the record are successful again')
      failing = !result.successful
    } while (askedMeanwhile)
  } finally {
    reading = false
  }
}

void read()
setInterval(read, readEvery)
setInterval(() => backend.refresh(), refreshEvery)
// A notification sent while this connection is down is lost, and the next read by the clock has its row.
backend.listen(() => void read()).catch((error) => {
  console.error(`backend: not listening for the logger's notifications yet: ${reason(error)}`)
})

// The run is its own process, so the backend keeps answering meanwhile and a crash in it stays there. A
// backend that starts after 06:05 starts none: the next night's run makes the day up.
everyDayAt({ hour: 6, minute: 5 }, async () => {
  console.log('backend: starting the nightly run')
  const failure = await inOwnProcess(process.execPath, [join(import.meta.dirname, 'nightly-run/main.ts')])
  if (failure) console.error(`backend: the nightly run failed: ${failure}`)
  else console.log('backend: the nightly run finished')
})

// The check is its own process too. A backend that starts after 09:00 starts none that day.
everyDayAt({ hour: 9, minute: 0 }, async () => {
  console.log('backend: starting the 09:00 check')
  const failure = await inOwnProcess(process.execPath, [join(import.meta.dirname, 'morning-check/main.ts')])
  if (failure) console.error(`backend: the 09:00 check failed: ${failure}`)
  else console.log('backend: the 09:00 check finished')
})

/** What an error says, with what caused it. */
function reason(error: unknown): string {
  if (!(error instanceof Error)) return String(error)
  return error.cause instanceof Error ? `${error.message}: ${error.cause.message}` : error.message
}
