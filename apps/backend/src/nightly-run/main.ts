// `pnpm nightly-run [<first service day> [<last service day>]]`: the nightly run, on the Postgres
// `DATABASE_URL` names. It prints how each line's departures came out in the days it derived, what the replay
// found of each line in semester and out of it, and how long the replay and the whole run took.
//
// Once the run has finished, it sends the user's phone a message through ntfy for each line and semester status
// that starts or stops showing estimates, at the address with its topic that `NTFY_URL` names, and prints it.
//
// With no day it is the run the backend's timer starts at 06:05. With days it is a run by hand, which derives
// them whatever their fingerprints: with one day that day, with two every day from the first to the last.
import { loadData } from '../data/load.ts'
import { reportText } from '../derivation/report.ts'
import { sendToNtfy } from '../ntfy.ts'
import { estimatesMessages, replayText } from '../predictor/report.ts'
import { nightlyRun } from './nightly-run.ts'

const startedAt = performance.now()
const [first, last = first, ...more] = process.argv.slice(2)
if (more.length > 0) {
  throw new Error('run it as: pnpm nightly-run [<first service day> [<last service day>]]')
}
const databaseUrl = process.env.DATABASE_URL
if (!databaseUrl) throw new Error('DATABASE_URL is not set')
const ntfyUrl = process.env.NTFY_URL

const days = first && last ? { first, last } : undefined
const report = await nightlyRun({ data: loadData(), databaseUrl, days })
console.log(reportText(report.derivation))
console.log(replayText(report.replay))
console.log(`The run took ${Math.round((performance.now() - startedAt) / 1000)} s.`)

// The run has finished whatever becomes of its messages.
for (const message of estimatesMessages(report.replay)) {
  try {
    await sendToNtfy(ntfyUrl, message)
  } catch (error) {
    console.error(`nightly run: not sent to ntfy: ${message} ${error instanceof Error ? error.message : error}`)
  }
}
