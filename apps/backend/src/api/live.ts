import { createHash } from 'node:crypto'
import { gzipSync } from 'node:zlib'
import type { LiveLine, LiveResponse, LiveTime } from '@ring/types'
import type { DateTime } from 'luxon'
import type { Today } from '../today/today.ts'

/** The live response at `time`, made from today as it is then. */
export function liveResponse(today: Today, time: DateTime): LiveResponse {
  // With no finished nightly run, no line shows estimates.
  const lines: Record<string, LiveLine> = Object.fromEntries(
    today.lines.map((line) => [line.id, { noEstimates: true }]),
  )
  for (const { line, nextFirstDeparture: next } of today.finishedLines(time)) {
    lines[line.id].finished = true
    if (next) lines[line.id].nextFirstDeparture = { serviceDay: next.serviceDay, time: liveTime(next.time) }
  }
  return {
    vehicles: today.shown(time).map(({ plate, fix, listedAt }) => ({
      plate,
      lat: fix.lat,
      lng: fix.lng,
      listedAt: liveTime(listedAt),
    })),
    departures: today.unfinished(time).map(({ line, time, state }) => ({ line: line.id, time: liveTime(time), state })),
    lines,
    ...(today.upstreamUnreachable && { upstreamUnreachable: true }),
  }
}

/** The zone a time is written in, so that it reads as a clock on campus does. */
const zone = 'Europe/Istanbul'

/** A time as the response writes it. */
const liveTime = (time: DateTime): LiveTime =>
  time.setZone(zone).startOf('second').toISO({ suppressMilliseconds: true })!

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
