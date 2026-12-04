// Prints a few trips' fixes around their stops, to see how a tracker reports a bus that stops and departs.
import { fixesOf, history, lineOf } from './lib.ts'

let shown = 0
let seed = 7
const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
for (const trip of history) {
  const fixes = fixesOf.get((trip as any).id)
  if (!fixes || random() > 0.01) continue
  const line = lineOf.get(trip.line)!
  console.log('trip', (trip as any).id, trip.line, trip.serviceDay)
  for (const p of trip.passages.slice(1, 7)) {
    const place = line.places[p.position]
    console.log(
      ` stop ${p.position} ${line.stops[p.position]} reached ${p.reached?.toFixed(1)} departed ${p.departed?.toFixed(1)} took ${(p.departed! - p.reached!).toFixed(1)}`,
    )
    for (const f of fixes) if (f.s > place - 150 && f.s < place + 150) console.log(`   t ${f.after.toFixed(1)} ds ${(f.s - place).toFixed(1)} sp ${f.sp}`)
  }
  if (++shown >= 3) break
}
