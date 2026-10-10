import { DateTime } from 'luxon'
import postgres from 'postgres'
import { dayAfter, dayBefore, serviceDayOf } from '../data/load.ts'
import type { Data } from '../data/load.ts'
import { deriveServiceDay } from '../derivation/derive.ts'
import { newReport } from '../derivation/report.ts'
import type { DerivationReport } from '../derivation/report.ts'
import { replay } from '../predictor/replay.ts'
import type { ReplayReport } from '../predictor/report.ts'
import { readNowChannel } from '../record/record.ts'
import { fingerprintOf } from './fingerprint.ts'

export interface NightlyRunOptions {
  data: Pick<Data, 'garage' | 'lines' | 'serviceDay' | 'stops'>
  /** The Postgres that holds the record, and everything the run writes. */
  databaseUrl: string
  /**
   * For a run by hand: the service days to derive whatever their fingerprints, from the first to the last,
   * each YYYY-MM-DD. Without it the run chooses its days, as the one the timer starts does.
   */
  days?: { first: string; last: string }
  /** The clock. */
  now?: () => DateTime
}

/** What a nightly run did: its derivation, then its replay. */
export interface NightlyRunReport {
  derivation: DerivationReport
  replay: ReplayReport
}

/**
 * The nightly run: derives service days from the record, then replays the last 365 days, and writes the days'
 * trips with their stop passages and fixes, the days' fingerprints, the replay's results and a row saying when
 * the run finished, all in one transaction. It then sends a Postgres notification. It reads the record and never
 * writes to it.
 *
 * It derives the service day that just ended, and every past one that was never derived or whose fingerprint
 * no longer matches the files. By hand it derives the days it is given, which must have ended: a day's record
 * isn't whole before.
 */
export async function nightlyRun({
  data,
  databaseUrl,
  days,
  now = () => DateTime.now(),
}: NightlyRunOptions): Promise<NightlyRunReport> {
  const today = serviceDayOf(now())
  const byHand = days && daysByHand(days, today)
  const sql = postgres(databaseUrl, { max: 1, onnotice: () => {} })
  try {
    // One snapshot of the record, so a listing and the observation written with it are read together.
    return await sql.begin('isolation level repeatable read', async (tx) => {
      const derivation = newReport(data.lines)
      for (const day of byHand ?? (await daysToDerive(tx, data, dayBefore(today)))) {
        const serviceDay = data.serviceDay(day)
        await deriveServiceDay(tx, data, serviceDay, derivation)
        const derivedWith = { service_day: day, fingerprint: fingerprintOf(serviceDay) }
        await tx`
          insert into service_day_fingerprints ${tx(derivedWith)}
          on conflict (service_day) do update set fingerprint = excluded.fingerprint`
      }
      const replayed = await replay(tx, data, today)
      await tx`insert into nightly_runs ${tx({ finished_at: now().toJSDate() })}`
      // Postgres sends it when the transaction commits, so a backend that reads on it finds the run's rows.
      await tx`select pg_notify(${readNowChannel}, '')`
      return { derivation, replay: replayed }
    })
  } finally {
    await sql.end()
  }
}

/** The service days of a run by hand, from the first to the last. */
function daysByHand({ first, last }: NonNullable<NightlyRunOptions['days']>, today: string): string[] {
  // Asking for the day after one refuses a day that isn't written as one.
  if (dayAfter(first) > dayAfter(last)) {
    throw new Error(`the first service day, ${first}, is after the last, ${last}`)
  }
  if (last >= today) throw new Error(`${last} hasn't ended`)
  return daysFrom(first, last)
}

/**
 * The service days a run derives: the one that just ended, and every past one that was never derived or whose
 * fingerprint no longer matches the files.
 *
 * The past ones are the record's, from the day its first row is on. A day from before the record that was
 * derived by hand is one of them too, but the days between it and the record aren't: nothing was recorded on
 * them.
 */
async function daysToDerive(
  tx: postgres.TransactionSql,
  data: NightlyRunOptions['data'],
  justEnded: string,
): Promise<string[]> {
  const [{ began }] = await tx<{ began: Date | null }[]>`
    select least(
      (select min(timestamp) from observations),
      (select min(listed_at) from listings),
      (select min(started_at) from blind_spots)
    ) as began`
  const derived = await tx<{ day: string; fingerprint: string }[]>`
    select service_day::text as day, fingerprint from service_day_fingerprints`
  const derivedWith = new Map(derived.map(({ day, fingerprint }) => [day, fingerprint]))
  const ofTheRecord = began ? daysFrom(serviceDayOf(DateTime.fromJSDate(began)), justEnded) : []
  return [...new Set([...derivedWith.keys(), ...ofTheRecord, justEnded])]
    .filter((day) => day === justEnded || derivedWith.get(day) !== fingerprintOf(data.serviceDay(day)))
    .sort()
}

/** Every service day from `first` to `last`. None when `first` is the later. */
function daysFrom(first: string, last: string): string[] {
  const days: string[] = []
  for (let day = first; day <= last; day = dayAfter(day)) days.push(day)
  return days
}
