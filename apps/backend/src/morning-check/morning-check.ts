import { DateTime } from 'luxon'
import postgres from 'postgres'
import { dayAfter, serviceDayOf, ServiceTime } from '../data/load.ts'
import type { Data } from '../data/load.ts'

/**
 * The 09:00 check's message about a timetable that isn't entered: when today or tomorrow is out of semester
 * with no holiday and no temporary entry, it names the stretch of such days the first of them is in. Null when
 * neither is.
 */
export function timetableReminder(data: Pick<Data, 'uncoveredStretch'>, now: DateTime): string | null {
  const today = serviceDayOf(now)
  const stretch = data.uncoveredStretch(today) ?? data.uncoveredStretch(dayAfter(today))
  if (!stretch) return null
  const { from, to } = stretch
  const named =
    to === null ? `from ${dated(from)} on` : `for ${from === to ? dated(from) : `${dated(from)} – ${dated(to)}`}`
  return (
    `No timetable ${named}. Check your email for the break's timetable, then enter it or mark the stretch ` +
    'unknown. Until then the map shows live buses only.'
  )
}

/**
 * The 09:00 check's message about a nightly run that didn't finish: when none has finished since today's 06:00,
 * it names the last service day the history holds, which is the last one a finished run derived. Null when one
 * has, by hand or by the timer.
 */
export async function nightlyRunReminder(databaseUrl: string, now: DateTime): Promise<string | null> {
  const sql = postgres(databaseUrl, { max: 1, onnotice: () => {} })
  try {
    const since = new ServiceTime(0).toLuxon(serviceDayOf(now)).toJSDate()
    const [{ finished, last }] = await sql<{ finished: boolean; last: string | null }[]>`
      select
        exists (select from nightly_runs where finished_at >= ${since}) as finished,
        (select max(service_day)::text from service_day_fingerprints) as last`
    if (finished) return null
    const map = last
      ? `The map is still using history up to ${dated(last)}.`
      : 'No run has finished yet, so the map shows no estimates.'
    return `The nightly run didn't finish this morning. ${map}`
  } finally {
    await sql.end()
  }
}

/** A service day as a message names it: Sat 20 Jun. */
function dated(day: string): string {
  return DateTime.fromISO(day).setLocale('en').toFormat('EEE d MMM')
}
