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
const holiday = (json: any, start: string) => json.holidays.find((entry: any) => entry.start === start)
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
    json.temporary.splice(2, 0, june)
  })
  expect(failure()).toBe(
    `schedule.json: temporary entries aren't sorted by start: "June 2026" (2026-06-20) comes after "July 2026" (2026-07-01)`,
  )
})

test('an entry that ends the day before the next one starts is fine', () => {
  edit('schedule.json', (json) => {
    temporary(json, 'Semester Break 2026').end = '2026-06-19'
  })
  expect(loadData(dir).serviceDay('2026-06-20').noTimetable).toBeNull()
})

test('holidays that overlap fail, naming both', () => {
  edit('schedule.json', (json) => {
    holiday(json, '2026-10-28').end = '2026-10-29'
  })
  expect(failure()).toBe(
    'schedule.json: holidays "Cumhuriyet Bayramı Arifesi" (2026-10-28 to 2026-10-29) and "Cumhuriyet Bayramı" (2026-10-29 to 2026-10-29) overlap',
  )
})

test("holidays that aren't sorted by start fail, naming the one out of place", () => {
  edit('schedule.json', (json) => {
    json.holidays.push({ name: 'Snow', start: '2026-10-07', end: '2026-10-07' })
  })
  expect(failure()).toBe(
    `schedule.json: holidays aren't sorted by start: "Snow" (2026-10-07) comes after "Cumhuriyet Bayramı" (2027-10-28)`,
  )
})

test("a holiday's departures run on each of its days, a weekday or a weekend day", () => {
  // Kurban Bayramı 2027 runs from Saturday 15 May to Wednesday 19 May.
  edit('schedule.json', (json) => {
    holiday(json, '2027-05-15').departures = { 'gray-day': ['08:30', '10:30'] }
  })
  const { serviceDay } = loadData(dir)
  for (const date of ['2027-05-15', '2027-05-16', '2027-05-17', '2027-05-19']) {
    const { noTimetable, departures } = serviceDay(date)
    expect(noTimetable).toBeNull()
    expect(departures.map(({ line, time }) => [line.id, time.toHuman()])).toEqual([
      ['gray-day', '08:30'],
      ['gray-day', '10:30'],
    ])
  }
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

test('the overlap is named by its holiday, with the date it starts on', () => {
  edit('schedule.json', (json) => {
    holiday(json, '2027-01-01').departures['yellow-red'] = ['18:40']
  })
  expect(failure()).toBe(
    'schedule.json: holiday "Yılbaşı" (2027-01-01): "gray-day" 18:30 and "yellow-red" 18:40 both start at "a2Metro", and their windows overlap',
  )
})

test('windows that only touch overlap: Kahverengi 20:00 ends at 20:10, where Mor 20:15 begins', () => {
  edit('schedule.json', (json) => {
    json.default.weekdays.purple.push('20:15')
  })
  expect(failure()).toBe(
    'schedule.json: default schedule, weekdays: "brown" 20:00 and "purple" 20:15 both start at "a1Kapisi", and their windows overlap',
  )
})

test('a minute apart they pass: Kahverengi 20:00 against Mor 20:16', () => {
  edit('schedule.json', (json) => {
    json.default.weekdays.purple.push('20:16')
  })
  expect(loadData(dir).serviceDay('2026-10-07').departures).toHaveLength(45)
})

/** Where the window of one line's departure on 2026-10-07 opens and closes, in service-time seconds. */
function window(line: string, hhmm: string) {
  const { departures } = loadData(dir).serviceDay('2026-10-07')
  const departure = departures.find(({ line: { id }, time }) => id === line && time.toHuman() === hhmm)!
  return [departure.window.from.seconds, departure.window.to.seconds]
}

test('half of a gap of 25 min is 12 min 30 s', () => {
  edit('schedule.json', (json) => {
    json.default.weekdays.blue = ['18:00', '18:25']
  })
  // 18:00 is 43200 s from 06:00.
  expect(window('blue', '18:00')).toEqual([43200 - 300, 43200 + 750])
  expect(window('blue', '18:25')).toEqual([44700 - 300, 44700 + 750])
})

test('a line with one departure in a block has no gap, and its window closes after 20 min', () => {
  edit('schedule.json', (json) => {
    json.default.weekdays.blue = ['18:00']
  })
  expect(window('blue', '18:00')).toEqual([43200 - 300, 43200 + 1200])
})

test('a departure added close to another narrows every window of its line', () => {
  edit('schedule.json', (json) => {
    json.default.weekdays.blue.push('18:10')
  })
  expect(window('blue', '20:00')).toEqual([50400 - 300, 50400 + 300])
})

test('a new line needs nothing in the code: its windows come from its departures', () => {
  edit('lines.json', (json) => {
    json.lines.push({ ...line(json, 'blue'), id: 'pink', name: 'Pembe Ring' })
  })
  edit('schedule.json', (json) => {
    json.default.weekdays.pink = ['12:00', '12:24']
  })
  expect(window('pink', '12:00')).toEqual([21600 - 300, 21600 + 720])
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

test("a line whose stops can't be placed in order along its path fails, naming the line and the stop", () => {
  edit('lines.json', (json) => {
    // Kahverengi Ring passes ydyo last, on its way back to A1 Kapısı, and iibf long before it.
    const { stops } = line(json, 'brown').sections[0]
    stops.splice(1, 0, ...stops.splice(stops.indexOf('ydyo'), 1))
    expect(stops.slice(0, 3)).toEqual(['a1Kapisi', 'ydyo', 'iibf'])
  })
  expect(failure()).toBe(
    `lines.json: line "brown": its stops can't be placed in order along its path, which doesn't pass "iibf" after "ydyo"`,
  )
})

test("a line whose path doesn't start at its first stop fails, naming the line and the stop", () => {
  edit('stops.json', (json) => {
    // Over 1 km north of where Sarı Ring starts.
    json.a2Metro.lat += 0.01
  })
  expect(failure()).toBe(
    `lines.json: line "yellow-red": its stops can't be placed in order along its path, which doesn't start at "a2Metro"`,
  )
})

test("a line whose path doesn't end at its last stop fails, naming the line and the stop", () => {
  edit('lines.json', (json) => {
    // Kahverengi Ring ends at A1 Kapısı, and doesn't pass havacilik at all.
    const { stops } = line(json, 'brown').sections[0]
    stops[stops.length - 1] = 'havacilik'
  })
  expect(failure()).toBe(
    `lines.json: line "brown": its stops can't be placed in order along its path, which doesn't end at "havacilik"`,
  )
})

/** Draws devrimKavsak, which only Kahverengi Ring passes, on its path this far after rektorluk before it. */
function drawAfterRektorluk(metres: number) {
  const brown = loadData(dir).lines.find((line) => line.id === 'brown')!
  const [lng, lat] = brown.path.pointAt(brown.places[brown.stops.indexOf('rektorluk')] + metres)
  edit('stops.json', (json) => {
    Object.assign(json.devrimKavsak, { lat, lng })
  })
}

test("two stops in a row under 80 m apart along their line's path fail, naming the line and the two", () => {
  drawAfterRektorluk(79.5)
  expect(failure()).toBe(
    `lines.json: line "brown": its stops "rektorluk" and "devrimKavsak" are 79 m apart along its path, and need at least 80 m`,
  )
})

test('80 m apart they pass', () => {
  drawAfterRektorluk(80.5)
  const brown = loadData(dir).lines.find((line) => line.id === 'brown')!
  expect(Math.floor(brown.places[3] - brown.places[2])).toBe(80)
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
