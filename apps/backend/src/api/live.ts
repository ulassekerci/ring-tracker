import { createHash } from 'node:crypto'
import { gzipSync } from 'node:zlib'
import type { LiveDay, LiveDeparture, LiveLine, LiveResponse, LiveTime, LiveVehicle } from '@ring/types'
import type { DateTime } from 'luxon'
import type { Range } from '../predictor/range.ts'
import type { NoTimetableDays, UnfinishedDeparture } from '../today/departures.ts'
import type { ShownVehicle, Today } from '../today/today.ts'

/** The live response at `time`, made from today as it is then. */
export function liveResponse(today: Today, time: DateTime): LiveResponse {
  // A line with nothing to say isn't there.
  const lines: Record<string, LiveLine> = {}
  for (const line of today.lines) if (today.noEstimates.has(line)) lines[line.id] = { noEstimates: true }
  for (const { line, nextFirstDeparture: next } of today.finishedLines(time)) {
    const said = (lines[line.id] ??= {})
    said.finished = true
    if (next) said.nextFirstDeparture = { serviceDay: next.serviceDay, time: liveTime(next.time) }
  }
  const day = liveDay(today.noTimetable)
  return {
    vehicles: today.shown(time).map(liveVehicle),
    departures: today.unfinished(time).map(liveDeparture),
    lines,
    ...(day && { day }),
    ...(today.upstreamUnreachable && { upstreamUnreachable: true }),
  }
}

/**
 * What the response says of a vehicle shown. A tracked departure's vehicle is where its departure says. A
 * waiting bus says where its latest fix is by the departure it is expected for, and an unmatched vehicle that
 * lost a departure names it and says the same by that one.
 */
function liveVehicle(vehicle: ShownVehicle): LiveVehicle {
  const { plate, fix, listedAt } = vehicle
  if (vehicle.kind === 'tracked') return { plate }
  const said = { plate, lat: fix.lat, lng: fix.lng, listedAt: liveTime(listedAt) }
  if (vehicle.kind === 'waiting') return { ...said, at: vehicle.at }
  const { lost } = vehicle
  if (!lost) return said
  return { ...said, lost: { line: lost.line.id, time: liveTime(lost.time) }, at: lost.at }
}

/**
 * What the response says of a departure that hasn't finished. A ghost bus that lost its tracking keeps its
 * last fix, and names no vehicle.
 */
function liveDeparture(departure: UnfinishedDeparture): LiveDeparture {
  const said = { line: departure.line.id, time: liveTime(departure.time) }
  if (!('trip' in departure)) {
    const { state, expected, stopTimes, departedTimes, ranges } = departure
    const after = (times: DateTime[]) => times.map((time) => secondsAfter(departure.time, time))
    return {
      ...said,
      state,
      ...(expected.length > 0 && { expected }),
      ...(stopTimes && { stopTimes: after(stopTimes) }),
      ...(departedTimes && { departedTimes: after(departedTimes) }),
      ...(ranges && { ranges: ranges.map(liveRange) }),
    }
  }
  const { state, trip, fix: kept, estimates } = departure
  const fix = { place: Math.round(kept.s), time: nearestSecond(kept.time) }
  const made = estimates && {
    stopTimes: estimates.stopTimes.map(Math.round),
    departedTimes: estimates.departedTimes.map(Math.round),
    ranges: estimates.ranges.map(liveRange),
  }
  if (state === 'ghostBus') return { ...said, state, fix, ...made }
  return { ...said, state, vehicle: trip.plate, startedAt: liveTime(trip.startedAt), fix, ...made }
}

/** A range as the response writes it: its two ends in whole seconds, and null where a stop has none. */
const liveRange = (range: Range | undefined): [from: number, to: number] | null =>
  range ? [Math.round(range.from), Math.round(range.to)] : null

/** What the response says of the day: nothing, unless today or tomorrow has no timetable. */
function liveDay({ day, nextDay }: NoTimetableDays): LiveDay | undefined {
  if (!day && !nextDay) return undefined
  const said: LiveDay = {}
  if (day) {
    const { back, ...why } = day
    said.today = why
    if (back) {
      const firstDepartures = back.firstDepartures.map(({ line, time }) => [line.id, liveTime(time)])
      said.today.back = { serviceDay: back.serviceDay, firstDepartures: Object.fromEntries(firstDepartures) }
    }
  }
  if (nextDay) said.tomorrow = nextDay
  return said
}

/** The zone a time is written in, so that it reads as a clock on campus does. */
const zone = 'Europe/Istanbul'

/** A time as the response writes it. */
export const liveTime = (time: DateTime): LiveTime =>
  time.setZone(zone).startOf('second').toISO({ suppressMilliseconds: true })!

/** A time as the response writes it where stop times count from it: to the nearest second, as they are. */
const nearestSecond = (time: DateTime): LiveTime => liveTime(time.plus({ milliseconds: 500 }))

/** How long after a departure time a time is, in whole seconds. */
const secondsAfter = (departure: DateTime, time: DateTime) => Math.round(time.diff(departure).as('seconds'))

/** The live response as the backend serves it: made once, and sent to every phone from memory. */
export interface LiveCopy {
  /** The response as JSON. */
  json: string
  /** The same, compressed. */
  gzipped: Uint8Array<ArrayBuffer>
  /** A weak ETag in double quotes. The same response has the same one, from whichever backend. */
  etag: string
}

/** The copy to serve of a live response, given as JSON. */
export function liveCopy(json: string): LiveCopy {
  const hash = createHash('sha256').update(json).digest('base64url').slice(0, 22)
  return { json, gzipped: new Uint8Array(gzipSync(json)), etag: `W/"${hash}"` }
}

/**
 * Whether a request's `If-None-Match` names an ETag. The two are compared without the `W/` in front, which
 * the sender may have added or dropped.
 */
export function matchesEtag(ifNoneMatch: string | undefined, etag: string): boolean {
  if (!ifNoneMatch) return false
  const opaque = (tag: string) => tag.trim().replace(/^W\//, '')
  return ifNoneMatch.split(',').some((tag) => opaque(tag) === opaque(etag))
}
