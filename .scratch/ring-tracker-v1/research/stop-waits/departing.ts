// How trackers report a bus moving off a stop it waited at: after the last fix at 0 at a middle stop, what the
// next fix is, and how long after the bus really departed (its departed mark, 40 m past the stop) the first fix
// past the stop comes. This is what a pin that holds on until a fix has the bus past the stop would wait for.
import { f1, fixesOf, history, lineOf, pct, share } from './lib.ts'

let passages = 0
let withZero = 0
let movingFixInside = 0
const movingToDeparted: number[] = []
const movingSp: number[] = []
const firstPastAfterDeparted: number[] = []
const firstPastAfterDepartedNoMoving: number[] = []
const firstPastBeyond: number[] = []
const lastZeroToDeparted: number[] = []
const lastZeroToNextFix: number[] = []

for (const trip of history) {
  const fixes = fixesOf.get((trip as any).id)
  if (!fixes) continue
  const line = lineOf.get(trip.line)!
  const last = line.places.length - 1
  for (const p of trip.passages) {
    if (p.position === 0 || p.position >= last || p.reached === undefined || p.departed === undefined) continue
    passages++
    const place = line.places[p.position]
    const inZone = fixes.filter((f) => f.s >= place - 40 && f.s < place + 40 && f.after <= p.departed! + 1)
    const zeros = inZone.filter((f) => f.sp === 0)
    if (!zeros.length) continue
    withZero++
    const lastZero = zeros.at(-1)!
    lastZeroToDeparted.push(p.departed - lastZero.after)
    const idx = fixes.indexOf(lastZero)
    const next = fixes[idx + 1]
    if (next) lastZeroToNextFix.push(next.after - lastZero.after)
    // A fix over 0 after the last 0 one, still before the departed mark.
    const moving = next && next.sp! > 0 && next.s < place + 40 ? next : undefined
    if (moving) {
      movingFixInside++
      movingToDeparted.push(p.departed - moving.after)
      movingSp.push(moving.sp!)
    }
    const past = fixes.slice(idx + 1).find((f) => f.s > place + 40)
    if (past) {
      firstPastAfterDeparted.push(past.after - p.departed)
      if (!moving) firstPastAfterDepartedNoMoving.push(past.after - p.departed)
      firstPastBeyond.push(past.s - (place + 40))
    }
  }
}
const q = (xs: number[]) => `p10 ${f1(pct(xs, 0.1))} p50 ${f1(pct(xs, 0.5))} p90 ${f1(pct(xs, 0.9))} (n ${xs.length})`
console.log('# A bus moving off a stop it waited at, middle stops, 2026-10-13 to 2026-12-02\n')
console.log(`stop passages with both times ${passages}; with a fix at 0 inside the 80 m ${withZero} (${share(withZero, passages)})`)
console.log(`last 0 fix -> departed mark, s: ${q(lastZeroToDeparted)}`)
console.log(`last 0 fix -> next fix, s: ${q(lastZeroToNextFix)}`)
console.log(`the next fix is over 0 and still before the departed mark: ${movingFixInside} (${share(movingFixInside, withZero)})`)
console.log(`  its speed, km/h: ${q(movingSp)}`)
console.log(`  it -> departed mark, s: ${q(movingToDeparted)}`)
console.log(`first fix past the departed mark comes after the bus passed it by, s: ${q(firstPastAfterDeparted)}`)
console.log(`  of those with no moving fix inside: ${q(firstPastAfterDepartedNoMoving)}`)
console.log(`  and is this far past the departed mark, m: ${q(firstPastBeyond)}`)
