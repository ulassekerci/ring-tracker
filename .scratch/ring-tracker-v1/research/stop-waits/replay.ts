// The stop-waits replay. For every tracked trip of the days with speeds, it places each version's pin from one
// of the trip's kept fixes at the time of the trip's next kept fix, and sets it against that fix. It uses the
// backend's own profile, pace and range code and the page's own pin code, so v72 is what is built.
//
// Run: node replay.ts            (writes out/replay.txt via tee)
import { daysBefore } from '../../../../apps/backend/src/data/load.ts'
import type { Line } from '../../../../apps/backend/src/data/load.ts'
import { drivenOf, Pace, priorDays } from '../../../../apps/backend/src/predictor/pace.ts'
import type { Driven } from '../../../../apps/backend/src/predictor/pace.ts'
import { lastDays, profileOf } from '../../../../apps/backend/src/predictor/profile.ts'
import type { Profile, Spread } from '../../../../apps/backend/src/predictor/profile.ts'
import { Arrivals } from '../../../../apps/backend/src/predictor/fit.ts'
import { horizonOf, rangeOf } from '../../../../apps/backend/src/predictor/range.ts'
import type { StoredTrip } from '../../../../apps/backend/src/predictor/history.ts'
import * as after72 from '../../../../apps/web/src/live/place.ts'
import * as before72 from './place-before-72.ts'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { data, departsAt, f1, fixesOf, history, isoWeek, lineOf, pct, share, stopAlong, stopStraight } from './lib.ts'
import type { Fix } from './lib.ts'

const speedsFrom = '2026-10-13'
const around = 40

// ---------------------------------------------------------------------------------------------------------------
// What a version gets at one fix, and what it gives back.

export interface Context {
  trip: StoredTrip
  line: Line
  profile: Profile
  /** The line's trips in this semester status, from before this day, for pools wider than the profile. */
  past: StoredTrip[]
  fixes: Fix[]
  i: number
  fix: Fix
  pace: number
  /** The estimates the backend makes at this fix: reached times by position, departed times by position − 1. */
  stop: number[]
  dep: number[]
  /** The middle stop whose 80 m holds the fix along the path, before its departed mark. */
  k?: number
  /** The middle stop within 40 m of the fix straight-line. */
  kStraight?: number
}

/** A version's times: what the backend would send. `hold` caps the pin at a place until the next fix. */
interface Made {
  stop: number[]
  dep: number[]
  /** Which stop it changed, if any, for the departure-error and later-stop measures. */
  changed?: number
  /** The page's pin code to place it with. */
  page?: 'before72' | 'after72'
  /** The pin holds at this place, if it is ahead of the fix, until a fix has the bus past it. */
  holdAt?: number
}

type Version = (c: Context) => Made

const places = (line: Line) => line.places

/** Speed of the stretch after stop k in m/s, as the page reads it from the times: departed mark to the next mark. */
function speedAfter(c: Context, k: number): number {
  const p = places(c.line)
  const nextTime = c.stop[k + 1]
  const v = (p[k + 1] - around - (p[k] + around)) / (nextTime - c.dep[k - 1])
  return Number.isFinite(v) && v > 0.5 ? v : 8
}

/**
 * Times with stop k's departed time set to `departed`. With `shift`, the stops after it move by the same amount
 * (times `shift`).
 */
function withDeparted(c: Context, k: number, departed: number, shift: number): Made {
  const stop = [...c.stop]
  const dep = [...c.dep]
  const delta = departed - dep[k - 1]
  dep[k - 1] = departed
  for (let p = k + 1; p < stop.length; p++) {
    stop[p] += shift * delta
    if (p - 1 < dep.length) dep[p - 1] += shift * delta
  }
  return { stop, dep, changed: k }
}

/** The departed time that has the pin leave stop k at `leave`, waiting where it waits. */
function departedLeaving(c: Context, k: number, leave: number): number {
  const p = places(c.line)
  const waitsAt = Math.max(p[k], c.fix.s)
  return leave + (p[k] + around - waitsAt) / speedAfter(c, k)
}

/** Which stop "shows the bus waiting", by the chosen sense of near. */
function waitingAt(c: Context, near: 'along' | 'straight'): number | undefined {
  if (c.fix.sp !== 0) return undefined
  if (near === 'along') return c.k
  const k = c.kStraight
  // A stop the bus is already past along the path isn't the one it waits at.
  if (k === undefined || c.fix.s >= places(c.line)[k] + around) return undefined
  return k
}

/** The fixes where a conditional median had too few past trips left and fell back. */
const fellBack = new Set<string>()

const asIs = (c: Context): Made => ({ stop: c.stop, dep: c.dep })

const versions: Record<string, Version> = {
  // Today's pin before ticket 72: no departed times.
  before72: (c) => ({ stop: c.stop, dep: [], page: 'before72' }),
  // Ticket 72 alone.
  v72: asIs,
  // A pin that holds on at the stop ahead until a fix has the bus past it (on top of ticket 72).
  holdUntilFix: (c) => {
    const p = places(c.line)
    for (let k = 1; k < p.length - 1; k++) if (p[k] + around > c.fix.s) return { ...asIs(c), holdAt: p[k], changed: k }
    return asIs(c)
  },
}

/** A waiting fix keeps the pin at the stop `hold` s past the fix (never earlier than ticket 72 has it). */
function holdPastFix(hold: number, shift: number, near: 'along' | 'straight' = 'along'): Version {
  return (c) => {
    const k = waitingAt(c, near)
    if (k === undefined) return asIs(c)
    const departed = Math.max(c.dep[k - 1], departedLeaving(c, k, c.fix.after + hold))
    return withDeparted(c, k, departed, shift)
  }
}

/**
 * A waiting fix sets stop k's departed time from past trips: of those whose 80 m took longer than this bus has
 * been there so far, the median. With under `fewest` left, it falls back to holding `fallback` s past the fix.
 */
function conditionalMedian(
  pool: 'profile' | 'line',
  fewest: number,
  fallback: number,
  shift: number,
  near: 'along' | 'straight' = 'along',
  floorAt72 = false,
  share = 0.5,
  /** 'zero': a fix at 0 shows the bus waiting; 'any': any fix in the stop's 80 m does, whatever its speed. */
  which: 'zero' | 'any' = 'zero',
): Version {
  return (c) => {
    const k = which === 'any' ? c.k : waitingAt(c, near)
    if (k === undefined) return asIs(c)
    const own = c.trip.passages.find((p) => p.position === k)
    const reached = own?.reached !== undefined && own.reached <= c.fix.after ? own.reached : c.fix.after
    const been = c.fix.after - reached
    const trips = pool === 'profile' ? c.profile.trips : c.past
    const took: number[] = []
    for (const t of trips) {
      const p = t.passages.find((x) => x.position === k)
      if (p?.reached !== undefined && p.departed !== undefined && p.departed - p.reached > been) {
        took.push(p.departed - p.reached)
      }
    }
    if (took.length < fewest) fellBack.add(`${c.trip.serviceDay} ${(c.trip as any).id} ${c.i}`)
    let departed =
      took.length >= fewest
        ? reached + pct(took, share)
        : Math.max(c.dep[k - 1], departedLeaving(c, k, c.fix.after + fallback))
    if (floorAt72) departed = Math.max(departed, c.dep[k - 1])
    return withDeparted(c, k, departed, shift)
  }
}

/**
 * A fix that shows the bus moving off a stop it waited at (the fix before was at 0 at the same stop, this one is
 * over 0 and before the departed mark) has it departed `soon` s after the fix. Otherwise as `rest`.
 */
function departingNow(soon: number, shift: number, rest: Version): Version {
  return (c) => {
    const prev = c.fixes[c.i - 1]
    const k = c.k
    if (k !== undefined && c.fix.sp !== null && c.fix.sp > 0 && prev?.sp === 0 && stopAlong(c.line, prev.s) === k) {
      return withDeparted(c, k, c.fix.after + soon, shift)
    }
    return rest(c)
  }
}

for (const h of [0, 5, 10, 15, 20, 30]) {
  versions[`hold${h}`] = holdPastFix(h, 0)
  versions[`hold${h}+shift`] = holdPastFix(h, 1)
}
versions['hold10+shift/straight'] = holdPastFix(10, 1, 'straight')
for (const pool of ['profile', 'line'] as const) {
  for (const n of [3, 5, 8]) {
    versions[`cond/${pool}/n${n}`] = conditionalMedian(pool, n, 10, 0)
    versions[`cond/${pool}/n${n}+shift`] = conditionalMedian(pool, n, 10, 1)
  }
}
versions['cond/line/n5+shift/straight'] = conditionalMedian('line', 5, 10, 1, 'straight')
versions['cond/line/n5+shift/floor72'] = conditionalMedian('line', 5, 10, 1, 'along', true)
versions['cond/line/n5+halfshift'] = conditionalMedian('line', 5, 10, 0.5)
versions['hold10+halfshift'] = holdPastFix(10, 0.5)
for (const soon of [0, 3, 5, 8]) {
  versions[`departing${soon}+v72`] = departingNow(soon, 1, asIs)
  versions[`departing${soon}+cond/line/n5+shift`] = departingNow(soon, 1, conditionalMedian('line', 5, 10, 1))
  versions[`departing${soon}+hold10+shift`] = departingNow(soon, 1, holdPastFix(10, 1))
}

// Round 2: a later share than the median, a rule that ignores speed, and a departing fix that moves no later stop.
for (const q of [0.6, 0.7, 0.8]) {
  versions[`cond/line/n5/q${q}+shift`] = conditionalMedian('line', 5, 10, 1, 'along', false, q)
  versions[`departing5+cond/line/n5/q${q}+shift`] = departingNow(5, 1, conditionalMedian('line', 5, 10, 1, 'along', false, q))
  versions[`departing8+cond/line/n5/q${q}+shift`] = departingNow(8, 1, conditionalMedian('line', 5, 10, 1, 'along', false, q))
}
versions['cond/line/n5+shift/anySpeed'] = conditionalMedian('line', 5, 10, 1, 'along', false, 0.5, 'any')
versions['cond/line/n5/q0.7+shift/anySpeed'] = conditionalMedian('line', 5, 10, 1, 'along', false, 0.7, 'any')
for (const soon of [5, 8, 12]) {
  versions[`departing${soon}/noshift+cond/line/n5+shift`] = departingNow(soon, 0, conditionalMedian('line', 5, 10, 1))
}
versions['departing12+cond/line/n5+shift'] = departingNow(12, 1, conditionalMedian('line', 5, 10, 1))
// Round 3: the chosen share with each pool, with and without moving the stops after.
versions['cond/profile/n5/q0.7+shift'] = conditionalMedian('profile', 5, 10, 1, 'along', false, 0.7)
versions['cond/profile/n5/q0.7'] = conditionalMedian('profile', 5, 10, 0, 'along', false, 0.7)
versions['cond/line/n5/q0.7'] = conditionalMedian('line', 5, 10, 0, 'along', false, 0.7)
versions['departing8+cond/profile/n5/q0.7+shift'] = departingNow(8, 1, conditionalMedian('profile', 5, 10, 1, 'along', false, 0.7))

// Round 4: past trips pooled by the bus's door count.
const doorsOf = new Map(data.vehicles.map((v) => [v.plate, v.doors]))
/** The version being run, for counting fallbacks by version. */
let current = ''
/** By version: waiting fixes it saw, and how often it fell back to all profile trips, and to 10 s past the fix. */
const falls: Record<string, { waiting: number; toAll: number; to10: number }> = {}

/**
 * The winner, with past trips of the bus's door count only. With under 5 left it falls back to all the profile's
 * trips when `thenAll`, then to 10 s past the fix. `shareOf` gives the percentile for a door count.
 */
function byDoors(pool: 'profile' | 'line', sameDoors: boolean, thenAll: boolean, shareOf: (doors?: number) => number): Version {
  return (c) => {
    const k = waitingAt(c, 'along')
    if (k === undefined) return asIs(c)
    const f = (falls[current] ??= { waiting: 0, toAll: 0, to10: 0 })
    f.waiting++
    const own = c.trip.passages.find((p) => p.position === k)
    const reached = own?.reached !== undefined && own.reached <= c.fix.after ? own.reached : c.fix.after
    const been = c.fix.after - reached
    const doors = doorsOf.get(c.trip.plate)
    const tookOf = (trips: StoredTrip[], filter: boolean) => {
      const took: number[] = []
      for (const t of trips) {
        if (filter && doors !== undefined && doorsOf.get(t.plate) !== doors) continue
        const p = t.passages.find((x) => x.position === k)
        if (p?.reached !== undefined && p.departed !== undefined && p.departed - p.reached > been) took.push(p.departed - p.reached)
      }
      return took
    }
    let took = tookOf(pool === 'profile' ? c.profile.trips : c.past, sameDoors)
    if (took.length < 5 && thenAll) {
      f.toAll++
      took = tookOf(c.profile.trips, false)
    }
    const departed =
      took.length >= 5
        ? reached + pct(took, shareOf(doors))
        : Math.max(c.dep[k - 1], departedLeaving(c, k, c.fix.after + 10))
    if (took.length < 5) f.to10++
    return withDeparted(c, k, departed, 1)
  }
}
versions['winner'] = byDoors('profile', false, false, () => 0.7)
versions['doors/profile+thenAll'] = byDoors('profile', true, true, () => 0.7)
versions['doors/profile+then10'] = byDoors('profile', true, false, () => 0.7)
versions['doors/line+thenAll'] = byDoors('line', true, true, () => 0.7)
versions['doors/line+then10'] = byDoors('line', true, false, () => 0.7)
for (const q of [0.6, 0.65, 0.75, 0.8]) {
  versions[`winner/2doors-q${q}`] = byDoors('profile', false, false, (d) => (d === 2 ? q : 0.7))
  versions[`winner/3doors-q${q}`] = byDoors('profile', false, false, (d) => (d === 3 ? q : 0.7))
}

// Only the versions whose names match the first argument, as a regular expression, are run.
if (process.argv[2]) {
  const only = new RegExp(process.argv[2])
  for (const name of Object.keys(versions)) if (!only.test(name)) delete versions[name]
}

// ---------------------------------------------------------------------------------------------------------------
// Placing a pin as the page does.

const routeLines = new Map(
  data.lines.map((line) => [line.id, { id: line.id, name: line.name, sections: [], stops: line.places.map((place) => ({ place })) }]),
)
const iso = (ms: number) => new Date(ms).toISOString()

/** The departure as the live response sends it at this fix, with a version's times. */
function sent(c: Context, made: Made) {
  const departs = departsAt(c.trip)
  return {
    line: c.line.id,
    time: iso(departs),
    state: 'tracked',
    fix: { place: Math.round(c.fix.s), time: iso(Math.round((departs + c.fix.after * 1000) / 1000) * 1000) },
    stopTimes: made.stop.map(Math.round),
    ...(made.dep.length ? { departedTimes: made.dep.map(Math.round) } : {}),
  } as any
}

function place(c: Context, made: Made, atSecondsAfter: number): number {
  const page = made.page === 'before72' ? before72 : after72
  const line = routeLines.get(c.line.id) as any
  const at = departsAt(c.trip) + atSecondsAfter * 1000
  let placed = page.placeAt(line, sent(c, made), at)
  if (made.holdAt !== undefined && made.holdAt > c.fix.s) placed = Math.min(placed, made.holdAt)
  return placed
}

/** When the pin passes `target` along the path, in seconds after the departure. Infinity if it never does. */
function passesAt(c: Context, made: Made, target: number): number {
  const page = made.page === 'before72' ? before72 : after72
  const way = page.wayOf(routeLines.get(c.line.id) as any, sent(c, made))
  const departs = departsAt(c.trip)
  const j = way.findIndex((knot: any) => knot.place >= target)
  if (j < 0) return Infinity
  if (j === 0) return (way[0].time - departs) / 1000
  const [a, b] = [way[j - 1], way[j]]
  return (a.time + ((target - a.place) / (b.place - a.place)) * (b.time - a.time) - departs) / 1000
}

// ---------------------------------------------------------------------------------------------------------------
// The walk, as the backend's replay walks: each day's profiles from earlier days, a pace from the vehicle's
// trips that day and the 7 before.

const results = JSON.parse(readFileSync(join(import.meta.dirname, 'cache/replay_results.json'), 'utf8'))
const trackedFactors = (line: string, inSemester: boolean) => {
  const r = results.find((x: any) => x.line === line && x.in_semester === inSemester)
  return {
    upTo10Min: { low: r.tracked_f_low_up_to_10_min, high: r.tracked_f_high_up_to_10_min },
    beyond: { low: r.tracked_f_low_beyond, high: r.tracked_f_high_beyond },
  }
}

interface Tally {
  err: number[]
  back10: number
  fwd50: number
  /** For waiting fixes: expected minus real departure from the stop, s. */
  depErr: number[]
  /** For waiting fixes: estimate minus real arrival at the next stop and at every later stop, s. */
  nextErr: number[]
  laterErr: number[]
  /** Ranges at later stops that held the real arrival, of those with a range. */
  inRange: number
  ranges: number
  /** For waiting fixes: how far the version moved the stop's departed time from ticket 72's, s. */
  delta: number[]
}
const tally = (): Tally => ({ err: [], back10: 0, fwd50: 0, depErr: [], nextErr: [], laterErr: [], inRange: 0, ranges: 0, delta: [] })
const groups = ['all', 'aroundStop', 'waiting', 'waitingLong', 'all/2doors', 'waiting/2doors', 'all/3doors', 'waiting/3doors'] as const
const splits = ['odd', 'even'] as const
const scores = new Map<string, Record<string, Tally>>()
for (const name of Object.keys(versions)) {
  const t: Record<string, Tally> = {}
  for (const s of splits) for (const g of groups) t[`${s} ${g}`] = tally()
  scores.set(name, t)
}

/** With FIT=1 the replay also fits the range factors on each version's tracked estimates. */
const fitting = process.env.FIT === '1'
const fits: Record<string, Record<'upTo10Min' | 'beyond', Arrivals>> = {}

const readFrom = daysBefore(speedsFrom, priorDays)
const walked = history.filter((trip) => trip.serviceDay >= readFrom)
let lately: Driven[] = []
let counted = { trips: 0, pairs: 0, waiting: 0 }
for (const [day, trips] of Map.groupBy(walked, (trip) => trip.serviceDay)) {
  lately = lately.filter(({ trip }) => trip.serviceDay >= daysBefore(day, priorDays))
  const todays = trips.flatMap((trip) => {
    const line = lineOf.get(trip.line)
    if (!line) return []
    const past = history.filter((t) => t.line === trip.line && t.inSemester === trip.inSemester && t.serviceDay < day)
    const profile = profileOf(past, { date: day, inSemester: trip.inSemester }, { line, time: trip.time })
    const driven = drivenOf(trip, profile)
    lately.push(driven)
    const recent = past.filter((t) => t.serviceDay >= daysBefore(day, lastDays))
    return profile ? [{ trip, line, profile, driven, past: recent }] : []
  })
  if (day < speedsFrom) continue
  const split = isoWeek(day) % 2 === 1 ? 'odd' : 'even'
  for (const { trip, line, profile, driven, past } of todays) {
    const fixes = fixesOf.get((trip as any).id)
    if (!fixes || fixes.length < 2) continue
    counted.trips++
    const pace = new Pace(driven, lately)
    const factors = trackedFactors(trip.line, trip.inSemester)
    for (let i = 0; i + 1 < fixes.length; i++) {
      const fix = fixes[i]
      const next = fixes[i + 1]
      const paceThen = pace.at(fix.after)
      const k = stopAlong(line, fix.s)
      const c: Context = {
        trip,
        line,
        profile,
        past,
        fixes,
        i,
        fix,
        pace: paceThen,
        stop: profile.estimatesFrom(fix, paceThen),
        dep: profile.departedFrom(fix, paceThen),
        k: k !== undefined && fix.s < line.places[k] + around ? k : undefined,
        kStraight: stopStraight(line, fix),
      }
      const aroundStop = c.k !== undefined || stopAlong(line, next.s) !== undefined
      const waiting = c.k !== undefined && fix.sp === 0
      const passage = waiting ? trip.passages.find((p) => p.position === c.k) : undefined
      const waitingLong =
        waiting && passage?.reached !== undefined && passage.departed !== undefined && passage.departed - passage.reached > 40
      counted.pairs++
      if (waiting) counted.waiting++
      const spreads: (Spread | undefined)[] | undefined =
        waiting || fitting ? profile.spreadsFrom(trip.passages, fix.after) : undefined
      for (const [name, version] of Object.entries(versions)) {
        current = name
        const made = version(c)
        if (fitting) {
          // As the nightly replay scores a tracked bus: every stop reached after the fix, against its range.
          const kept = (fits[name] ??= { upTo10Min: new Arrivals(), beyond: new Arrivals() })
          for (const p of trip.passages) {
            if (p.reached === undefined || p.reached <= fix.after || p.position >= line.places.length) continue
            const spread = spreads![p.position]
            if (!spread) continue
            const estimate = made.stop[p.position]
            kept[horizonOf(estimate - fix.after)].add(trip, p.reached - estimate, spread, paceThen)
          }
        }
        const placed = place(c, made, next.after)
        const err = placed - next.s
        const t = scores.get(name)!
        const inGroups = [
          'all',
          ...(aroundStop ? ['aroundStop'] : []),
          ...(waiting ? ['waiting'] : []),
          ...(waitingLong ? ['waitingLong'] : []),
          `all/${doorsOf.get(trip.plate)}doors`,
          ...(waiting ? [`waiting/${doorsOf.get(trip.plate)}doors`] : []),
        ]
        for (const g of inGroups) {
          const x = t[`${split} ${g}`]
          if (!x) continue
          x.err.push(Math.abs(err))
          if (err > 10) x.back10++
          if (err < -50) x.fwd50++
          if (!waiting || !g.startsWith('waiting')) continue
          const kk = c.k!
          if (made.dep.length) x.delta.push(made.dep[kk - 1] - c.dep[kk - 1])
          // When the pin passes the stop's departed mark, against when the bus did.
          if (passage?.departed !== undefined) {
            let leaves = passesAt(c, made, line.places[kk] + around)
            if (made.holdAt !== undefined) {
              const past = fixes.slice(i + 1).find((f) => f.s > line.places[kk])
              leaves = Math.max(leaves, past ? past.after : Infinity)
            }
            if (Number.isFinite(leaves)) x.depErr.push(leaves - passage.departed)
          }
          for (const p of trip.passages) {
            if (p.position <= kk || p.reached === undefined || p.position >= line.places.length) continue
            const e = made.stop[p.position] - p.reached
            if (p.position === kk + 1) x.nextErr.push(e)
            x.laterErr.push(e)
            const spread = spreads![p.position]
            if (spread) {
              const estimate = made.stop[p.position]
              const r = rangeOf({ estimate, spread, factors: factors[horizonOf(estimate - fix.after)], pace: paceThen, now: fix.after })
              x.ranges++
              if (p.reached >= r.from && p.reached <= r.to) x.inRange++
            }
          }
        }
      }
    }
  }
}

if (fitting) {
  console.log('# Range factors fitted on the tracked estimates of each version, all lines pooled, 2026-10-13 on')
  const base = fits['v72']
  for (const [name, kept] of Object.entries(fits)) {
    for (const h of ['upTo10Min', 'beyond'] as const) {
      const own = Arrivals.factors([kept[h]])
      const with72 = base ? Arrivals.factors([base[h]]) : own
      console.log(
        `${name.padEnd(40)} ${h.padEnd(10)} n ${kept[h].estimates}  own factors low ${own.low.toFixed(3)} high ${own.high.toFixed(3)} inside ${share(kept[h].inside(own), kept[h].estimates)}  with v72's factors inside ${share(kept[h].inside(with72), kept[h].estimates)}`,
      )
    }
  }
  process.exit(0)
}
console.log(`# Stop-waits replay, ${speedsFrom} to ${history.at(-1)!.serviceDay}`)
console.log(`fixes where a conditional median fell back for too few past trips: ${fellBack.size}`)
for (const [name, f] of Object.entries(falls)) {
  console.log(`fallbacks ${name}: of ${f.waiting} waiting fixes, to all profile trips ${share(f.toAll, f.waiting)}, to 10 s past the fix ${share(f.to10, f.waiting)}`)
}
console.log(`scored trips ${counted.trips}, fix pairs ${counted.pairs}, from a waiting fix ${counted.waiting}`)
console.log('waiting = the fix is within a middle stop\'s 80 m along the path, before its departed mark, at speed 0')
console.log('waitingLong = waiting, at a stop whose 80 m this trip took over 40 s')
console.log('err = |pin − next fix| in m; back10 = pin ahead of the next fix by >10 m; fwd50 = behind it by >50 m')
console.log('dep = when the pin passes the departed mark − when the bus did, s (waiting fixes)')
console.log('next/later = estimate − real arrival at the next stop / every later stop, s (waiting fixes)\n')
for (const split of splits) {
  for (const g of groups) {
    console.log(`\n## ${split} ISO weeks, ${g}`)
    console.log(
      'version'.padEnd(34) +
        'n'.padStart(7) +
        'mean'.padStart(7) +
        'p50'.padStart(7) +
        'p90'.padStart(7) +
        'back10'.padStart(8) +
        'fwd50'.padStart(8) +
        (g.startsWith('waiting')
          ? '  dep p50 |·|  p90 |·|  early>10  late>10   next p50|·| bias   later p90|·|  inRange'
          : ''),
    )
    for (const [name, t] of scores) {
      const x = t[`${split} ${g}`]
      const n = x.err.length
      const mean = x.err.reduce((a, b) => a + b, 0) / n
      let line =
        name.padEnd(34) +
        String(n).padStart(7) +
        f1(mean).padStart(7) +
        f1(pct(x.err, 0.5)).padStart(7) +
        f1(pct(x.err, 0.9)).padStart(7) +
        share(x.back10, n).padStart(8) +
        share(x.fwd50, n).padStart(8)
      if (g.startsWith('waiting')) {
        const abs = x.depErr.map(Math.abs)
        const nabs = x.nextErr.map(Math.abs)
        line +=
          f1(pct(abs, 0.5)).padStart(13) +
          f1(pct(abs, 0.9)).padStart(9) +
          share(x.depErr.filter((e) => e < -10).length, x.depErr.length).padStart(10) +
          share(x.depErr.filter((e) => e > 10).length, x.depErr.length).padStart(9) +
          f1(pct(nabs, 0.5)).padStart(13) +
          f1(pct(x.nextErr, 0.5)).padStart(6) +
          f1(pct(x.laterErr.map(Math.abs), 0.9)).padStart(14) +
          share(x.inRange, x.ranges).padStart(9) +
          `   moved p10 ${f1(pct(x.delta, 0.1))} p50 ${f1(pct(x.delta, 0.5))} p90 ${f1(pct(x.delta, 0.9))}`
      }
      console.log(line)
    }
  }
}
