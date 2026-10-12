// `pnpm morning-check`: the 09:00 check, on the Postgres `DATABASE_URL` names. It sends the user's phone a
// message through ntfy when today or tomorrow has no timetable entered, and when no nightly run has finished
// since 06:00, at the address with its topic that `NTFY_URL` names. It prints each message it sends, and exits
// with 1 when ntfy doesn't take one.
//
// The backend's timer starts it at 09:00, and the user may run it by hand.
import { DateTime } from 'luxon'
import { loadData } from '../data/load.ts'
import { sendToNtfy } from '../ntfy.ts'
import { nightlyRunReminder, timetableReminder } from './morning-check.ts'

const ntfyUrl = process.env.NTFY_URL

/** Sends a message. One ntfy doesn't take is printed as not sent, and the command exits with 1 at its end. */
async function send(message: string): Promise<void> {
  try {
    await sendToNtfy(ntfyUrl, message)
  } catch (error) {
    console.error(`09:00 check: not sent to ntfy: ${message} ${error instanceof Error ? error.message : error}`)
    process.exitCode = 1
  }
}

const now = DateTime.now()
// The timetable's goes first, from the files alone, so that a Postgres that can't be read doesn't hold it back.
const timetable = timetableReminder(loadData(), now)
if (timetable) await send(timetable)
const databaseUrl = process.env.DATABASE_URL
if (!databaseUrl) throw new Error('DATABASE_URL is not set')
const nightlyRun = await nightlyRunReminder(databaseUrl, now)
if (nightlyRun) await send(nightlyRun)
if (!timetable && !nightlyRun) console.log('Nothing to send.')
