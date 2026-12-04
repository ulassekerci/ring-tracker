// What upstream's speed says at stops: how often a fix is at exactly 0, how often it has none, and whether a
// bus waiting at a stop sends fixes that say so. Over the tracked trips of the days with speeds.
import { f1, fixesOf, history, lineOf, metres, pct, share, stopAlong, stopStraight } from './lib.ts'

let all = 0
let nulls = 0
let zeros = 0
let zerosAtStop = 0
let zerosAtFirstOrLast = 0
let inZone = 0
let inZoneZero = 0
let zeroMoved = 0
let zeroWithNext = 0
const gapAll: number[] = []
const gapZeroAtStop: number[] = []
const gapMovingAtStop: number[] = []
const speedNextAfterZero: number[] = []
// Passages, by how long the 80 m took.
const buckets = [
  [0, 15],
  [15, 25],
  [25, 40],
  [40, 60],
  [60, 120],
  [120, 9999],
] as const
const byDwell = buckets.map(() => ({ n: 0, withFix: 0, withZero: 0, firstZero: [] as number[], lastZeroToDeparted: [] as number[] }))
// Straight-line vs along the path.
let zeroStraightOnly = 0
let zeroAlongOnly = 0
let zeroBoth = 0
// Where in the zone the zero fixes sit, metres from the stop along the path.
const zeroOffset: number[] = []
// Is the fix after a zero one at the same place?
const nextMove: number[] = []

for (const trip of history) {
  const fixes = fixesOf.get((trip as any).id)
  if (!fixes) continue
  const line = lineOf.get(trip.line)!
  const last = line.places.length - 1
  for (const [i, fix] of fixes.entries()) {
    all++
    if (fix.sp === null) nulls++
    const next = fixes[i + 1]
    if (next) gapAll.push(next.after - fix.after)
    const k = stopAlong(line, fix.s)
    const ks = stopStraight(line, fix)
    if (k !== undefined) {
      inZone++
      if (fix.sp === 0) inZoneZero++
      if (next) (fix.sp === 0 ? gapZeroAtStop : gapMovingAtStop).push(next.after - fix.after)
    }
    if (fix.sp === 0) {
      zeros++
      if (k !== undefined) {
        zerosAtStop++
        zeroOffset.push(fix.s - line.places[k])
      }
      if (k !== undefined && ks !== undefined) zeroBoth++
      else if (k !== undefined) zeroAlongOnly++
      else if (ks !== undefined) zeroStraightOnly++
      if (k === undefined && (fix.s < line.places[0] + 150 || fix.s > line.places[last] - 150)) zerosAtFirstOrLast++
      if (next) {
        zeroWithNext++
        const moved = metres(fix, next)
        nextMove.push(moved)
        if (moved > 10) zeroMoved++
        if (next.sp !== null) speedNextAfterZero.push(next.sp)
      }
    }
  }
  for (const p of trip.passages) {
    if (p.position === 0 || p.position >= last || p.reached === undefined || p.departed === undefined) continue
    const took = p.departed - p.reached
    const b = buckets.findIndex(([lo, hi]) => took >= lo && took < hi)
    const kept = byDwell[b]
    kept.n++
    const inside = fixes.filter((f) => f.after >= p.reached! && f.after <= p.departed!)
    if (inside.length) kept.withFix++
    const z = inside.filter((f) => f.sp === 0)
    if (z.length) {
      kept.withZero++
      kept.firstZero.push(z[0].after - p.reached)
      kept.lastZeroToDeparted.push(p.departed - z.at(-1)!.after)
    }
  }
}

console.log('# Speeds on kept fixes of tracked trips, 2026-10-13 to 2026-12-02\n')
console.log(`fixes ${all}, with no speed ${nulls} (${share(nulls, all)}), at exactly 0 ${zeros} (${share(zeros, all)})`)
console.log(`zero fixes within a middle stop's 80 m along the path: ${zerosAtStop} (${share(zerosAtStop, zeros)})`)
console.log(`zero fixes elsewhere within 150 m of the line's first or last stop: ${zerosAtFirstOrLast} (${share(zerosAtFirstOrLast, zeros)})`)
console.log(`zero fixes: along-path and straight-line(40 m) both ${zeroBoth}, along only ${zeroAlongOnly}, straight only ${zeroStraightOnly}`)
console.log(`fixes within a middle stop's 80 m: ${inZone}, of which at 0: ${share(inZoneZero, inZone)}`)
console.log(`zero fix offset from the stop along the path, m: p10 ${f1(pct(zeroOffset, 0.1))} p50 ${f1(pct(zeroOffset, 0.5))} p90 ${f1(pct(zeroOffset, 0.9))}`)
console.log(`zero fix -> next fix moved straight-line, m: p50 ${f1(pct(nextMove, 0.5))} p75 ${f1(pct(nextMove, 0.75))} p90 ${f1(pct(nextMove, 0.9))}; moved >10 m ${share(zeroMoved, zeroWithNext)}`)
console.log(`speed of the fix after a zero fix: share 0 ${share(speedNextAfterZero.filter((x) => x === 0).length, speedNextAfterZero.length)}, p50 ${f1(pct(speedNextAfterZero, 0.5))}`)
console.log(`\ngap to the next fix, s: all p50 ${f1(pct(gapAll, 0.5))} p90 ${f1(pct(gapAll, 0.9))}`)
console.log(`  from a fix at a middle stop at 0: p50 ${f1(pct(gapZeroAtStop, 0.5))} p75 ${f1(pct(gapZeroAtStop, 0.75))} p90 ${f1(pct(gapZeroAtStop, 0.9))} (n ${gapZeroAtStop.length})`)
console.log(`  from a fix at a middle stop moving: p50 ${f1(pct(gapMovingAtStop, 0.5))} p90 ${f1(pct(gapMovingAtStop, 0.9))} (n ${gapMovingAtStop.length})`)
console.log('\nstop passages (middle stops) by how long the 80 m took, s:')
console.log('took      n   with a fix inside   with a 0 fix inside   first 0 after reached p50   last 0 to departed p50 / p90')
for (const [b, [lo, hi]] of buckets.entries()) {
  const k = byDwell[b]
  console.log(
    `${String(lo).padStart(3)}-${String(hi).padEnd(5)} ${String(k.n).padStart(5)}   ${share(k.withFix, k.n).padStart(8)}            ${share(k.withZero, k.n).padStart(8)}              ${f1(pct(k.firstZero, 0.5)).padStart(6)}                  ${f1(pct(k.lastZeroToDeparted, 0.5))} / ${f1(pct(k.lastZeroToDeparted, 0.9))}`,
  )
}
