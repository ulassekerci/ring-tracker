import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, test } from 'vitest'
import { DataError, loadData } from './load.ts'

// Each test loads a copy of `data/` as committed, with one thing changed.
const committed = join(import.meta.dirname, '../../../../data')
let dir: string

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'ring-data-'))
  cpSync(committed, dir, { recursive: true })
})

afterEach(() => {
  rmSync(dir, { recursive: true })
})

/** Changes one JSON file of the copy. */
function edit(file: string, change: (json: any) => void) {
  const json = JSON.parse(readFileSync(join(dir, file), 'utf8'))
  change(json)
  writeFileSync(join(dir, file), JSON.stringify(json))
}

/** What loading the copy fails with. */
function failure(): string {
  try {
    loadData(dir)
  } catch (error) {
    if (error instanceof DataError) return error.message
    throw error
  }
  throw new Error('the copy loaded')
}

test('the copy loads when nothing is changed', () => {
  expect(loadData(dir).lines).toHaveLength(6)
})

test('a missing file is named', () => {
  rmSync(join(dir, 'stops.json'))
  expect(failure()).toBe('stops.json: the file is missing')
})

test("a file that isn't JSON is named", () => {
  writeFileSync(join(dir, 'vehicles.json'), '[{ "plate": "06 GE 5351", ]')
  expect(failure()).toMatch(/^vehicles\.json: not valid JSON: /)
})

test('a section whose path file is missing fails, naming the file', () => {
  rmSync(join(dir, 'geojson/red-ring.geojson'))
  expect(failure()).toBe('geojson/red-ring.geojson: the file is missing')
})

test('a missing polygon fails, naming the file', () => {
  rmSync(join(dir, 'geojson/polygons/garage.geojson'))
  expect(failure()).toBe('geojson/polygons/garage.geojson: the file is missing')
})

const line = (json: any, id: string) => json.lines.find((line: any) => line.id === id)
const temporary = (json: any, name: string) => json.temporary.find((entry: any) => entry.name === name)
// Gri Ring Sabah, which passes seven stops twice.
const griSabah = (json: any) => line(json, 'gray-day').sections[0]

test("a headsign that isn't one of its section's stops fails, naming the section and the headsign", () => {
  edit('lines.json', (json) => {
    griSabah(json).headsigns = ['doguYurtlar', 'kolejKarsisi']
  })
  expect(failure()).toBe(
    `lines.json: section "Gri Ring Sabah": the headsign "kolejKarsisi" isn't one of the section's stops`,
  )
})

test('a stop a section passes twice that would get the same headsign on both stop passages fails', () => {
  edit('lines.json', (json) => {
    griSabah(json).headsigns = ['a2Metro']
  })
  expect(failure()).toBe(
    'lines.json: section "Gri Ring Sabah": it passes "isaOutbound" more than once, and its 1st and 2nd stop passages there would both get the headsign "a2Metro"',
  )
})

test('a stop a section passes twice fails when the section has no headsigns', () => {
  edit('lines.json', (json) => {
    delete griSabah(json).headsigns
  })
  expect(failure()).toBe(
    'lines.json: section "Gri Ring Sabah": it passes "isaOutbound" more than once and has no headsigns',
  )
})

test("headsigns that don't end with the section's last stop fail", () => {
  edit('lines.json', (json) => {
    griSabah(json).headsigns = ['doguYurtlar', 'garajlar']
  })
  expect(failure()).toBe(
    `lines.json: section "Gri Ring Sabah": its headsigns end with "garajlar", not with its last stop, "a2Metro"`,
  )
})

test('headsigns listed out of the order the section reaches them fail', () => {
  edit('lines.json', (json) => {
    griSabah(json).headsigns = ['a1Kapisi', 'doguYurtlar', 'a2Metro']
  })
  expect(failure()).toBe(
    `lines.json: section "Gri Ring Sabah": the headsign "doguYurtlar" doesn't come after "a1Kapisi" in the section's stops`,
  )
})

test('a section that starts and ends at the same stop needs no headsign for it', () => {
  edit('lines.json', (json) => {
    const kahverengi = line(json, 'brown').sections[0]
    expect(kahverengi.stops[0]).toBe(kahverengi.stops.at(-1))
    expect(kahverengi.headsigns).toBeUndefined()
  })
  expect(loadData(dir).lines).toHaveLength(6)
})

test('temporary entries that overlap fail, naming both', () => {
  edit('schedule.json', (json) => {
    temporary(json, 'June 2026').end = '2026-07-01'
  })
  expect(failure()).toBe(
    'schedule.json: temporary entries "June 2026" (2026-06-20 to 2026-07-01) and "July 2026" (2026-07-01 to 2026-07-12) overlap',
  )
})

test("temporary entries that aren't sorted by start fail, naming the one out of place", () => {
  edit('schedule.json', (json) => {
    const [june] = json.temporary.splice(1, 1)
    json.temporary.push(june)
  })
  expect(failure()).toBe(
    `schedule.json: temporary entries aren't sorted by start: "June 2026" (2026-06-20) comes after "September 2026" (2026-09-14)`,
  )
})

test('an entry that ends the day before the next one starts is fine', () => {
  edit('schedule.json', (json) => {
    temporary(json, 'Semester Break 2026').end = '2026-06-19'
  })
  expect(loadData(dir).serviceDay('2026-06-20').noTimetable).toBeNull()
})

test('lines sharing a first stop whose windows overlap fail, compared by service time across midnight', () => {
  // Kahverengi's 00:00 is 10 min after Mor's 23:50, not 23 h 50 min before it.
  edit('schedule.json', (json) => {
    json.default.weekdays.brown.push('00:00')
  })
  expect(failure()).toBe(
    'schedule.json: default schedule, weekdays: "purple" 23:50 and "brown" 00:00 both start at "a1Kapisi", and their windows overlap',
  )
})

test('the overlap is named by its temporary entry and block', () => {
  edit('schedule.json', (json) => {
    temporary(json, 'Summer School 2026').weekends['yellow-red'] = ['18:40']
  })
  expect(failure()).toBe(
    'schedule.json: temporary entry "Summer School 2026", weekends: "gray-day" 18:30 and "yellow-red" 18:40 both start at "a2Metro", and their windows overlap',
  )
})

test('windows that only touch overlap: Kahverengi 20:17 ends at 20:27, where Mor 20:30 begins', () => {
  edit('schedule.json', (json) => {
    json.default.weekdays.brown.push('20:17')
  })
  expect(failure()).toBe(
    'schedule.json: default schedule, weekdays: "brown" 20:17 and "purple" 20:30 both start at "a1Kapisi", and their windows overlap',
  )
})

test('a minute apart they pass: Kahverengi 20:16 against Mor 20:30', () => {
  edit('schedule.json', (json) => {
    json.default.weekdays.brown.push('20:16')
  })
  expect(loadData(dir).serviceDay('2026-10-07').departures).toHaveLength(45)
})

test("one line's own departures may have windows that overlap", () => {
  edit('schedule.json', (json) => {
    json.default.weekdays['yellow-red'].push('09:05')
  })
  expect(loadData(dir).serviceDay('2026-10-07').departures).toHaveLength(45)
})

test('lines with different first stops may leave at the same time', () => {
  edit('schedule.json', (json) => {
    json.default.weekdays.blue.push('20:30')
  })
  expect(loadData(dir).serviceDay('2026-10-07').departures).toHaveLength(45)
})

test("a block that names a line lines.json doesn't have fails", () => {
  edit('schedule.json', (json) => {
    json.default.weekdays.pink = ['10:00']
  })
  expect(failure()).toBe(`schedule.json: default.weekdays.pink: "pink" isn't a line of lines.json`)
})

test("a departure that isn't HH:MM fails", () => {
  edit('schedule.json', (json) => {
    json.default.weekdays.blue[0] = '18.00'
  })
  expect(failure()).toBe('schedule.json: default.weekdays.blue[0]: expected a time as HH:MM, found "18.00"')
})

test('a departure listed twice on one line fails', () => {
  edit('schedule.json', (json) => {
    json.default.weekdays.blue.push('18:30')
  })
  expect(failure()).toBe('schedule.json: default.weekdays.blue: 18:30 is listed twice')
})

test("a date that isn't a real YYYY-MM-DD fails", () => {
  edit('schedule.json', (json) => {
    json.holidays[0].start = '2025-10-32'
  })
  expect(failure()).toBe('schedule.json: holidays[0].start: expected a date as YYYY-MM-DD, found "2025-10-32"')
})

test('an entry that ends before it starts fails, naming it', () => {
  edit('schedule.json', (json) => {
    temporary(json, 'July 2026').end = '2026-06-30'
  })
  expect(failure()).toBe('schedule.json: temporary entry "July 2026" ends on 2026-06-30, before it starts on 2026-07-01')
})

test('a temporary entry that is more than one kind fails, naming it', () => {
  edit('schedule.json', (json) => {
    temporary(json, 'July 2026').default = true
  })
  expect(failure()).toBe(
    'schedule.json: temporary entry "July 2026" must be one of: a timetable with weekdays and weekends, unknown: true, or default: true',
  )
})

test('a temporary entry that is no kind fails, naming it', () => {
  edit('schedule.json', (json) => {
    delete temporary(json, 'June 2026').default
  })
  expect(failure()).toBe(
    'schedule.json: temporary entry "June 2026" must be one of: a timetable with weekdays and weekends, unknown: true, or default: true',
  )
})

test('a timetable without one of its two blocks fails', () => {
  edit('schedule.json', (json) => {
    delete temporary(json, 'Summer School 2026').weekends
  })
  expect(failure()).toBe('schedule.json: temporary[3].weekends: expected an object, found nothing')
})

test('a semester without a date fails', () => {
  edit('semesters.json', (json) => {
    delete json.dates[2].end_date
  })
  expect(failure()).toBe('semesters.json: dates[2].end_date: expected text, found nothing')
})

test("a section stop that stops.json doesn't have fails", () => {
  edit('lines.json', (json) => {
    line(json, 'yellow-red').sections[0].stops[2] = 'boteOutbond'
  })
  expect(failure()).toBe(`lines.json: lines[0].sections[0].stops[2]: "boteOutbond" isn't a stop of stops.json`)
})

test('a line with no window in the code fails', () => {
  edit('lines.json', (json) => {
    json.lines.push({ ...line(json, 'brown'), id: 'pink', name: 'Pembe Ring' })
  })
  expect(failure()).toBe('lines.json: lines[6].id: the line "pink" has no window in apps/backend/src/data/lines.ts')
})

test('two lines with one id fail', () => {
  edit('lines.json', (json) => {
    line(json, 'blue').id = 'brown'
  })
  expect(failure()).toBe('lines.json: lines[2].id: "brown" is the id of an earlier line too')
})

test("a section that doesn't start where the one before it ends fails", () => {
  edit('lines.json', (json) => {
    line(json, 'yellow-red').sections[1].stops.shift()
  })
  expect(failure()).toBe(
    'lines.json: line "yellow-red": section "Kırmızı Ring" starts at "isBank", not at "doguYurtlar", where "Sarı Ring" ends',
  )
})

test('a line with under three stops has no 3rd stop, and fails', () => {
  edit('lines.json', (json) => {
    line(json, 'brown').sections[0].stops = ['a1Kapisi', 'iibf']
  })
  expect(failure()).toBe('lines.json: line "brown": it has 2 stops, and needs at least 3')
})

test('a field of the wrong kind is named by where it sits', () => {
  edit('lines.json', (json) => {
    line(json, 'purple').sections[0].color = 9600
  })
  expect(failure()).toBe('lines.json: lines[3].sections[0].color: expected text, found 9600')
})

test('a stop without a coordinate fails', () => {
  edit('stops.json', (json) => {
    delete json.kolej.lat
  })
  expect(failure()).toBe('stops.json: kolej.lat: expected a number, found nothing')
})

test('a stop may leave out its address, and nothing else', () => {
  edit('stops.json', (json) => {
    delete json.kolej.address
    delete json.garajlar.name
  })
  expect(failure()).toBe('stops.json: garajlar.name: expected text, found nothing')
})

test('a vehicle with a field of the wrong kind fails', () => {
  edit('vehicles.json', (json) => {
    json[3].doors = '2'
  })
  expect(failure()).toBe('vehicles.json: [3].doors: expected a number, found "2"')
})

test("a path that isn't one line fails", () => {
  edit('geojson/red-ring.geojson', (json) => {
    json.geometry = { type: 'MultiLineString', coordinates: [json.geometry.coordinates] }
  })
  expect(failure()).toBe('geojson/red-ring.geojson: geometry.type: expected "LineString", found "MultiLineString"')
})

test("a path point that isn't a longitude and a latitude fails", () => {
  edit('geojson/blue-ring.geojson', (json) => {
    json.geometry.coordinates[5] = [32.79]
  })
  expect(failure()).toBe('geojson/blue-ring.geojson: geometry.coordinates[5]: expected [longitude, latitude], found a list')
})

test("a polygon file that isn't a polygon fails", () => {
  edit('geojson/polygons/campus.geojson', (json) => {
    json.geometry = { type: 'LineString', coordinates: json.geometry.coordinates[0] }
  })
  expect(failure()).toBe('geojson/polygons/campus.geojson: geometry.type: expected "Polygon", found "LineString"')
})
