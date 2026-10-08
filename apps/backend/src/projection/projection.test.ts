import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { along } from '@turf/along'
import { bearing } from '@turf/bearing'
import { distance } from '@turf/distance'
import { lineSliceAlong } from '@turf/line-slice-along'
import { nearestPointOnLine } from '@turf/nearest-point-on-line'
import { DateTime } from 'luxon'
import { expect, test } from 'vitest'
import { loadData } from '../data/load.ts'
import type { Line } from '../data/load.ts'
import { Projection } from './projection.ts'
import type { Fix } from './projection.ts'

const data = loadData()

const line = (id: string) => data.lines.find((line) => line.id === id)!

/** When every made-up trip's first fix comes. */
const start = DateTime.fromISO('2026-10-08T09:00:00+03:00')

/** A fix `seconds` into a made-up trip, at the point turf finds `s` metres along a line's path. */
function fixAt(line: Line, s: number, seconds: number): Fix {
  const [lng, lat] = along({ type: 'LineString', coordinates: line.path.coordinates }, s, { units: 'meters' })
    .geometry.coordinates
  return { time: start.plus({ seconds }), lat, lng }
}

/** The move from one fix to the next, as turf measures it: how many metres, and on what bearing. */
const move = (from: Fix, to: Fix) => ({
  metres: distance([from.lng, from.lat], [to.lng, to.lat], { units: 'meters' }),
  bearing: bearing([from.lng, from.lat], [to.lng, to.lat]),
})

/** The direction of travel turf finds `s` metres along a line's path, as a bearing. */
function directionAt(line: Line, s: number): number {
  const [before, after] = [fixAt(line, s - 5, 0), fixAt(line, s + 5, 0)]
  return move(before, after).bearing
}

/** The angle between two bearings, in degrees. */
const apart = (a: number, b: number) => Math.abs(((a - b + 540) % 360) - 180)

/** A recorded trace: the fixes of one vehicle on one trip, from the legacy logs. */
function recorded(name: string): { line: Line; fixes: Fix[] } {
  const trace: { line: string; fixes: { time: string; lat: number; lng: number }[] } = JSON.parse(
    readFileSync(join(import.meta.dirname, 'test-traces', `${name}.json`), 'utf8'),
  )
  const fixes = trace.fixes.map((fix) => ({ ...fix, time: DateTime.fromISO(fix.time) }))
  return { line: line(trace.line), fixes }
}

/** What the projection makes of each fix of a trip, fed one at a time. */
function project(line: Line, fixes: Fix[]) {
  const projection = new Projection(line, data.stops)
  return fixes.map((fix) => projection.add(fix))
}

/** Metres from a fix to its line's first stop, as turf measures them. */
function fromFirstStop(line: Line, fix: Fix): number {
  const { lat, lng } = data.stops[line.firstStop]
  return distance([fix.lng, fix.lat], [lng, lat], { units: 'meters' })
}

/** A trip's `s` at each fix from where its projection starts: its last fix within 150 m of the first stop. */
function fromStart(line: Line, fixes: Fix[], made: { s: number }[]): number[] {
  const firstBeyond = fixes.findIndex((fix) => fromFirstStop(line, fix) > 150)
  return made.slice(firstBeyond - 1).map(({ s }) => s)
}

/** A fix `seconds` into a made-up trip, kilometres from every line's path. */
const elsewhere = (seconds: number): Fix => ({ time: start.plus({ seconds }), lat: 39.95, lng: 32.85 })

/** A fix moved west, by so many metres. */
function west(fix: Fix, metres: number): Fix {
  const westward = [[fix.lng, fix.lat], [fix.lng - 0.01, fix.lat]]
  const [lng, lat] = along({ type: 'LineString', coordinates: westward }, metres, { units: 'meters' }).geometry
    .coordinates
  return { ...fix, lat, lng }
}

/**
 * Where turf finds a line's path comes nearest to a fix: metres along it, and metres from the fix. `between`
 * keeps it to a stretch of the path, from so many metres along to so many.
 */
function nearestOn(line: Line, fix: Fix, between?: [from: number, to: number]) {
  const path = { type: 'LineString' as const, coordinates: line.path.coordinates }
  const stretch = between ? lineSliceAlong(path, ...between, { units: 'meters' }) : path
  const { location, dist } = nearestPointOnLine(stretch, [fix.lng, fix.lat], { units: 'meters' }).properties
  return { s: (between?.[0] ?? 0) + location, distance: dist }
}

test('the first fix is placed where the path passes it', () => {
  const sariKirmizi = line('yellow-red')
  const projection = new Projection(sariKirmizi, data.stops)

  const { s, kept } = projection.add(fixAt(sariKirmizi, 1000, 0))

  expect(kept).toBe(true)
  expect(s).toBeCloseTo(1000, 1)
})

test('a fix with no pass within 15 m is placed on the nearest pass within 80 m, and is off-route with none', () => {
  const sariKirmizi = line('yellow-red')
  // Sarı Ring runs south 1,450 m along, so a fix west of it is that far from the path.
  const [near, far] = [west(fixAt(sariKirmizi, 1450, 0), 30), west(fixAt(sariKirmizi, 1450, 0), 100)]
  expect(nearestOn(sariKirmizi, near).distance).toBeCloseTo(30, 0)
  expect(nearestOn(sariKirmizi, far).distance).toBeCloseTo(100, 0)

  const placed = new Projection(sariKirmizi, data.stops).add(near)
  const offRoute = new Projection(sariKirmizi, data.stops).add(far)

  expect(placed).toEqual({ s: expect.closeTo(nearestOn(sariKirmizi, near).s, 0), kept: true })
  expect(Math.round(placed.s / 10)).toBe(145)
  expect(offRoute).toEqual({ s: 0, kept: false })
})

test('the first fix is placed up to 1,500 m along, and so is each fix until one is kept', () => {
  const sariKirmizi = line('yellow-red')
  const projection = new Projection(sariKirmizi, data.stops)

  // Sarı Ring passes these points once, 1,700 m and 1,540 m along.
  expect(projection.add(fixAt(sariKirmizi, 1700, 0))).toEqual({ s: 0, kept: false })
  expect(projection.add(fixAt(sariKirmizi, 1540, 1))).toEqual({ s: 0, kept: false })
  expect(projection.add(fixAt(sariKirmizi, 1400, 2))).toEqual({ s: expect.closeTo(1400, 1), kept: true })
})

test('a fix is placed up to 400 m ahead, or as far as 30 m/s since the last kept fix takes it', () => {
  const sariKirmizi = line('yellow-red')
  /** A projection that has kept a first fix 1,400 m along. */
  const from1400 = () => {
    const projection = new Projection(sariKirmizi, data.stops)
    projection.add(fixAt(sariKirmizi, 1400, 0))
    return projection
  }

  expect(from1400().add(fixAt(sariKirmizi, 1790, 1))).toEqual({ s: expect.closeTo(1790, 1), kept: true })
  // 10 m and 60 m past the window's end are off-route, though the end is near them.
  expect(from1400().add(fixAt(sariKirmizi, 1810, 1))).toEqual({ s: expect.closeTo(1400, 1), kept: false })
  expect(from1400().add(fixAt(sariKirmizi, 1860, 1))).toEqual({ s: expect.closeTo(1400, 1), kept: false })
  // 590 m ahead is 190 m past the window's end 10 s later, and inside it 20 s later.
  expect(from1400().add(fixAt(sariKirmizi, 1990, 10))).toEqual({ s: expect.closeTo(1400, 1), kept: false })
  expect(from1400().add(fixAt(sariKirmizi, 1990, 20))).toEqual({ s: expect.closeTo(1990, 1), kept: true })

  // 10 s after a fix that wasn't kept is 20 s after the last kept one.
  const projection = from1400()
  projection.add(fixAt(sariKirmizi, 1990, 10))
  expect(projection.add(fixAt(sariKirmizi, 1990, 20))).toEqual({ s: expect.closeTo(1990, 1), kept: true })
})

test('after 5 off-route fixes in a row, a fix is placed up to 3,000 m ahead', () => {
  const sariKirmizi = line('yellow-red')
  /** What a fix 1,000 m ahead of `s` is made of, a second after each run of so many off-route fixes. */
  const afterOffRoute = (...runs: number[]) => {
    const projection = new Projection(sariKirmizi, data.stops)
    let seconds = 0
    for (const run of runs) {
      projection.add(fixAt(sariKirmizi, 1400, seconds++))
      for (let i = 0; i < run; i++) {
        expect(projection.add(elsewhere(seconds++))).toEqual({ s: expect.closeTo(1400, 1), kept: false })
      }
    }
    return projection.add(fixAt(sariKirmizi, 2400, seconds))
  }

  expect(afterOffRoute(4)).toEqual({ s: expect.closeTo(1400, 1), kept: false })
  expect(afterOffRoute(5)).toEqual({ s: expect.closeTo(2400, 1), kept: true })
  // A kept fix between them starts the count again.
  expect(afterOffRoute(3, 3)).toEqual({ s: expect.closeTo(1400, 1), kept: false })
})

test('a fix placed up to 50 m behind s is kept and s stays where it was, and one further behind is off-route', () => {
  const sariKirmizi = line('yellow-red')
  const projection = new Projection(sariKirmizi, data.stops)
  projection.add(fixAt(sariKirmizi, 1400, 0))
  projection.add(fixAt(sariKirmizi, 1800, 15))
  // A fix 75 m off the path, where the path is 40 m behind s: too far from where s is to be placed there.
  const beside = west(fixAt(sariKirmizi, 1765, 30), 75)
  expect(Math.round(nearestOn(sariKirmizi, beside).s / 10)).toBe(176)
  expect(nearestOn(sariKirmizi, beside).distance).toBeCloseTo(75, 0)

  expect(projection.add(fixAt(sariKirmizi, 1770, 20))).toEqual({ s: expect.closeTo(1800, 1), kept: true })
  expect(projection.add(beside)).toEqual({ s: expect.closeTo(1800, 1), kept: true })
  // 60 m, 100 m and 200 m behind s.
  for (const s of [1740, 1700, 1600]) {
    expect(projection.add(fixAt(sariKirmizi, s, 40))).toEqual({ s: expect.closeTo(1800, 1), kept: false })
  }
  expect(projection.add(fixAt(sariKirmizi, 1810, 50))).toEqual({ s: expect.closeTo(1810, 1), kept: true })
})

test('a fix is placed on the earliest pass within 15 m of it, though a later pass is nearer', () => {
  const mor = line('purple')
  const projection = new Projection(mor, data.stops)
  // Into the Doğu Yurtları loop, to where Mor's way out of it runs 7 m beside its way in.
  projection.add(fixAt(mor, 1400, 0))
  projection.add(fixAt(mor, 1750, 10))
  projection.add(fixAt(mor, 2100, 20))
  projection.add(fixAt(mor, 2210, 30))
  // A fix on the way out, 7 m from the fix before it.
  const fix = fixAt(mor, 2460, 40)
  const wayIn = nearestOn(mor, fix, [2150, 2300])
  expect(Math.round(wayIn.s)).toBe(2211)
  expect(wayIn.distance).toBeGreaterThan(5)
  expect(wayIn.distance).toBeLessThan(15)

  expect(projection.add(fix)).toEqual({ s: expect.closeTo(wayIn.s, 0), kept: true })
})

test('a fix is placed on a later pass within 15 m of it, though an earlier pass is within 80 m', () => {
  const mor = line('purple')
  // A fix on Mor's way out of the Doğu Yurtları loop, where its way in runs 26 m beside it and comes first.
  const fix = fixAt(mor, 2420, 40)
  const wayIn = nearestOn(mor, fix, [2150, 2330])
  expect(Math.round(wayIn.distance)).toBe(26)
  // The fix before it is halfway between the two: it is placed on the way in, and gives this one no heading.
  const onWayIn = fixAt(mor, wayIn.s, 30)
  const between = { ...onWayIn, lat: (onWayIn.lat + fix.lat) / 2, lng: (onWayIn.lng + fix.lng) / 2 }
  expect(move(between, fix).metres).toBeLessThan(15)
  const projection = new Projection(mor, data.stops)
  projection.add(fixAt(mor, 1400, 0))
  projection.add(fixAt(mor, 1750, 10))
  projection.add(fixAt(mor, 2100, 20))

  expect(projection.add(between)).toEqual({ s: expect.closeTo(wayIn.s, 0), kept: true })
  expect(projection.add(fix)).toEqual({ s: expect.closeTo(2420, 1), kept: true })
})

test('a fix 15 m or more from the fix before it is placed on the earliest pass that heads the way it moved', () => {
  const mor = line('purple')
  // A fix on Mor's way out of the Doğu Yurtları loop, where its way in runs 2 m beside it and comes first.
  const fix = fixAt(mor, 2530, 80)
  const wayIn = nearestOn(mor, fix, [2100, 2200])
  expect(Math.round(wayIn.s)).toBe(2148)
  expect(wayIn.distance).toBeLessThan(2)
  /** What that fix is made of after a fix so many metres along, on the way in. */
  const after = (s: number) => {
    const projection = new Projection(mor, data.stops)
    projection.add(fixAt(mor, 1400, 0))
    projection.add(fixAt(mor, 1750, 10))
    projection.add(fixAt(mor, 2100, 20))
    projection.add(fixAt(mor, s, 30))
    return projection.add(fix)
  }

  // From 2,180 m along the vehicle has moved 32 m back up the road, against the way in and with the way out.
  const moved = move(fixAt(mor, 2180, 30), fix)
  expect(moved.metres).toBeGreaterThan(15)
  expect(apart(directionAt(mor, wayIn.s), moved.bearing)).toBeGreaterThan(90)
  expect(apart(directionAt(mor, 2530), moved.bearing)).toBeLessThan(90)
  expect(after(2180)).toEqual({ s: expect.closeTo(2530, 1), kept: true })

  // From 2,160 m along it has moved under 15 m, which gives no heading: the way in passes it first, behind s.
  expect(move(fixAt(mor, 2160, 30), fix).metres).toBeLessThan(15)
  expect(after(2160)).toEqual({ s: expect.closeTo(2160, 1), kept: true })
})

test('when no pass heads the way the fix moved, the heading is ignored', () => {
  const mor = line('purple')
  const projection = new Projection(mor, data.stops)
  projection.add(fixAt(mor, 1400, 0))
  projection.add(fixAt(mor, 1750, 10))
  projection.add(fixAt(mor, 2100, 20))
  // The same fix on the way out of the loop, now after an off-route fix 2 km to its west-south-west.
  const fix = fixAt(mor, 2530, 40)
  const before = { time: start.plus({ seconds: 30 }), lat: fix.lat - 0.00466, lng: fix.lng - 0.02265 }
  const wayIn = nearestOn(mor, fix, [2100, 2200])
  const moved = move(before, fix)
  expect(apart(directionAt(mor, wayIn.s), moved.bearing)).toBeGreaterThan(90)
  expect(apart(directionAt(mor, 2530), moved.bearing)).toBeGreaterThan(90)

  expect(projection.add(before)).toEqual({ s: expect.closeTo(2100, 1), kept: false })
  expect(projection.add(fix)).toEqual({ s: expect.closeTo(wayIn.s, 0), kept: true })
})

test("a trip's projection starts at its vehicle's last fix within 150 m of the first stop", () => {
  const sariKirmizi = line('yellow-red')
  const projection = new Projection(sariKirmizi, data.stops)
  // The vehicle pulls 120 m forward, comes back to the stop, and is next seen 300 m along.
  const [forward, back] = [fixAt(sariKirmizi, 120, 0), fixAt(sariKirmizi, 20, 30)]
  const gone = fixAt(sariKirmizi, 300, 90)
  expect(fromFirstStop(sariKirmizi, forward)).toBeLessThan(150)
  expect(fromFirstStop(sariKirmizi, back)).toBeLessThan(150)
  expect(fromFirstStop(sariKirmizi, gone)).toBeGreaterThan(150)

  expect(projection.add(forward)).toEqual({ s: expect.closeTo(120, 1), kept: true })
  expect(projection.add(back)).toEqual({ s: expect.closeTo(20, 1), kept: true })
  expect(projection.add(gone)).toEqual({ s: expect.closeTo(300, 1), kept: true })
  // It has left now, so a fix back by the first stop is 280 m behind s and off-route.
  expect(projection.add(fixAt(sariKirmizi, 20, 120))).toEqual({ s: expect.closeTo(300, 1), kept: false })
})

test.each([
  // Sarı Ring drives down the road by havacilik and back up it. It turns round 3,190 m along.
  { trace: 'havacilik', turns: [3190] },
  // Mor drives into the Doğu Yurtları loop and out the way it came. It turns round 2,335 m along.
  { trace: 'dogu-yurtlari', turns: [2335] },
  // Gri Ring Sabah does both, 3,190 m and 7,240 m along, then drives out to A1 Kapısı and back, 9,650 m
  // along.
  { trace: 'a1-kapisi', turns: [3190, 7240, 9650] },
])('on the recorded $trace trace, s follows the vehicle out and back, never jumping across', ({ trace, turns }) => {
  const { line, fixes } = recorded(trace)
  for (const turn of turns) {
    expect(apart(directionAt(line, turn - 40), directionAt(line, turn + 40))).toBeGreaterThan(150)
  }
  // The stretches of path between the turns, and after the last one as far as the trace goes.
  const stretches = [0, ...turns].map((from, i): [number, number] => [from, turns[i] ?? from + 2500])
  // The fix nearest each turn. The fixes before it are on the stretch that leads to the turn.
  const atTurn = turns.map((turn) => {
    const fromTurn = fixes.map((fix) => move(fix, fixAt(line, turn, 0)).metres)
    return fromTurn.indexOf(Math.min(...fromTurn))
  })

  const made = project(line, fixes)

  fixes.forEach((fix, i) => {
    const stretch = atTurn.filter((turnFix) => turnFix < i).length
    // The fix nearest a turn is on the stretch before it or the one after.
    const mayBeOn = atTurn.includes(i) ? [stretch, stretch + 1] : [stretch]
    const offBy = mayBeOn.map((each) => Math.abs(made[i].s - nearestOn(line, fix, stretches[each]).s))
    expect(made[i].kept).toBe(true)
    // s is where turf finds that stretch nearest the fix. A waiting vehicle's fixes wander back, and s stays.
    expect(Math.min(...offBy)).toBeLessThan(5)
  })
  expect(fromStart(line, fixes, made)).toEqual(fromStart(line, fixes, made).toSorted((a, b) => a - b))
})

test('on the recorded off-route trace, s waits where the vehicle left the path until it is back', () => {
  // A vehicle on Sarı-Kırmızı turns round 8.7 km along, drives back down the road it came up, then up to
  // 700 m from every part of the path, and is on the path again 6 min later: fixes 59 to 77 are off-route.
  const { line: sariKirmizi, fixes } = recorded('off-route')
  const ahead = (fix: Fix) => nearestOn(sariKirmizi, fix, [8600, sariKirmizi.path.length])
  for (const fix of fixes.slice(59, 78)) expect(ahead(fix).distance).toBeGreaterThan(80)
  for (const fix of fixes.slice(64, 73)) expect(nearestOn(sariKirmizi, fix).distance).toBeGreaterThan(100)
  expect(ahead(fixes[58]).distance).toBeLessThan(80)
  expect(ahead(fixes[78]).distance).toBeLessThan(15)
  // Earlier it drives back down its way out, and is next on the path 2 km further along: fixes 30 to 35.
  const skipped = (fix: Fix) => nearestOn(sariKirmizi, fix, [3800, 6800])
  for (const fix of fixes.slice(30, 36)) expect(skipped(fix).distance).toBeGreaterThan(80)
  expect(skipped(fixes[36]).distance).toBeLessThan(15)

  const made = project(sariKirmizi, fixes)

  expect(made.slice(59, 78)).toEqual(fixes.slice(59, 78).map(() => ({ s: made[58].s, kept: false })))
  expect(made[78]).toEqual({ s: expect.closeTo(ahead(fixes[78]).s, 0), kept: true })
  expect(made[78].s - made[58].s).toBeGreaterThan(100)
  // It is 2 km ahead of s when it is back, which the window reaches by then.
  expect(made.slice(30, 36)).toEqual(fixes.slice(30, 36).map(() => ({ s: made[29].s, kept: false })))
  expect(made[36]).toEqual({ s: expect.closeTo(skipped(fixes[36]).s, 0), kept: true })
  expect(Math.round((made[36].s - made[29].s) / 100)).toBe(21)
  expect(made.filter(({ kept }) => !kept)).toHaveLength(25)
  expect(fromStart(sariKirmizi, fixes, made)).toEqual(fromStart(sariKirmizi, fixes, made).toSorted((a, b) => a - b))
})

test('on the recorded loop-again trace, s waits while the vehicle drives a loop it has passed again', () => {
  // Mor's 23:10 leaves its path 9.8 km along, drives round the Doğu Yurtları loop it passed 7 km earlier,
  // and is back on the path 4 min later: fixes 83 to 93 are on the detour.
  const { line: mor, fixes } = recorded('loop-again')
  const ahead = (fix: Fix) => nearestOn(mor, fix, [9700, mor.path.length]).distance
  const detour = fixes.slice(83, 94)
  for (const fix of detour) {
    expect(ahead(fix)).toBeGreaterThan(80)
    expect(nearestOn(mor, fix, [1800, 3100]).distance).toBeLessThan(5)
  }
  expect(ahead(fixes[82])).toBeLessThan(80)
  expect(ahead(fixes[94])).toBeLessThan(80)

  const made = project(mor, fixes)

  expect(made.slice(83, 94)).toEqual(detour.map(() => ({ s: made[82].s, kept: false })))
  expect(made.filter(({ kept }) => !kept)).toHaveLength(11)
  expect(made[94].s).toBeGreaterThan(made[82].s)
  expect(made[94].s).toBeCloseTo(nearestOn(mor, fixes[94], [9700, mor.path.length]).s, 0)
  expect(fromStart(mor, fixes, made)).toEqual(fromStart(mor, fixes, made).toSorted((a, b) => a - b))
  // Mor ends on the stop it starts on. Back there, s is the whole path and doesn't start over.
  expect(fromFirstStop(mor, fixes.at(-1)!)).toBeLessThan(150)
  expect(made.at(-1)!.s).toBeCloseTo(mor.path.length, 3)
})

test("a fix's s doesn't change with the fixes that come after it", () => {
  const { line, fixes } = recorded('a1-kapisi')
  const whole = project(line, fixes)

  for (const count of [1, 4, 21, 22, 53, 67, 68]) {
    expect(project(line, fixes.slice(0, count))).toEqual(whole.slice(0, count))
  }
})
