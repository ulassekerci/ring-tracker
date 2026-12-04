// How long a middle stop's 80 m takes on 2-door and 3-door buses, overall, per line, and among passages that had
// already taken longer than 5, 10, 20 and 30 s: the filter the winning rule applies. In-semester tracked trips
// of the 182 days up to the last derived day.
import { daysBefore } from '../../../../apps/backend/src/data/load.ts'
import { data, f1, history, lineOf, pct } from './lib.ts'

const doorsOf = new Map(data.vehicles.map((v) => [v.plate, v.doors]))
const lastDay = history.at(-1)!.serviceDay
const since = daysBefore(lastDay, 182)
const waits = [0, 5, 10, 20, 30]

interface Took {
  line: string
  position: number
  doors: number
  took: number
}
const all: Took[] = []
let unknownPlate = 0
const tripsByDoors: Record<string, number> = {}
for (const trip of history) {
  if (!trip.inSemester || trip.serviceDay < since) continue
  const line = lineOf.get(trip.line)
  if (!line) continue
  const doors = doorsOf.get(trip.plate)
  if (doors === undefined) {
    unknownPlate++
    continue
  }
  tripsByDoors[doors] = (tripsByDoors[doors] ?? 0) + 1
  for (const p of trip.passages) {
    if (p.position === 0 || p.position >= line.places.length - 1) continue
    if (p.reached === undefined || p.departed === undefined) continue
    all.push({ line: trip.line, position: p.position, doors, took: p.departed - p.reached })
  }
}

const q = (xs: number[]) =>
  xs.length ? `${f1(pct(xs, 0.5)).padStart(6)} ${f1(pct(xs, 0.7)).padStart(6)} ${f1(pct(xs, 0.9)).padStart(6)} ${String(xs.length).padStart(7)}` : '      -      -      -       0'
const pick = (rows: Took[], doors: number, w: number) => rows.filter((r) => r.doors === doors && r.took > w).map((r) => r.took)

console.log(`# The 80 m at middle stops by door count, in semester, ${since} to ${lastDay}\n`)
console.log(`tracked trips: 2 doors ${tripsByDoors[2]}, 3 doors ${tripsByDoors[3]}, plate not in vehicles.json ${unknownPlate}`)
console.log('2 doors: ' + data.vehicles.filter((v) => v.doors === 2).map((v) => `${v.plate} ${v.model}`).join(', '))
console.log('3 doors: ' + data.vehicles.filter((v) => v.doors === 3).map((v) => `${v.plate} ${v.model}`).join(', '))

for (const lineId of ['all', ...data.lines.map((l) => l.id)]) {
  const rows = lineId === 'all' ? all : all.filter((r) => r.line === lineId)
  console.log(`\n## ${lineId}: seconds the 80 m took, among passages that took longer than w`)
  console.log('  w   2 doors: p50    p70    p90       n   3 doors: p50    p70    p90       n   p70 gap (2 − 3)')
  for (const w of waits) {
    const [two, three] = [pick(rows, 2, w), pick(rows, 3, w)]
    const gap = two.length && three.length ? f1(pct(two, 0.7) - pct(three, 0.7)) : '-'
    console.log(`${String(w).padStart(3)}         ${q(two)}            ${q(three)}   ${gap}`)
  }
}

// The same gap, stop by stop: in each line and stop with at least 20 passages of each door count, the 2-door
// p70 minus the 3-door p70, averaged weighted by the smaller count. Takes out which stops each kind serves.
console.log('\n## Stop by stop: 2-door p70 − 3-door p70, weighted mean over lines and stops with ≥ 20 of each')
for (const w of waits) {
  let sum = 0
  let weight = 0
  let cells = 0
  let twoSlower = 0
  const keys = new Set(all.map((r) => `${r.line} ${r.position}`))
  for (const key of keys) {
    const rows = all.filter((r) => `${r.line} ${r.position}` === key)
    const [two, three] = [pick(rows, 2, w), pick(rows, 3, w)]
    if (two.length < 20 || three.length < 20) continue
    const n = Math.min(two.length, three.length)
    const gap = pct(two, 0.7) - pct(three, 0.7)
    sum += n * gap
    weight += n
    cells++
    if (gap > 0) twoSlower++
  }
  console.log(`w ${String(w).padStart(2)}: ${f1(sum / weight)} s over ${cells} stops; 2-door slower at ${twoSlower} of them`)
}
