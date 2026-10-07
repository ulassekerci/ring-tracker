import { expect, test } from 'vitest'
import { loadData } from './load.ts'
import type { ServiceDay } from './load.ts'
import { ServiceTime } from './service-time.ts'

// The files as committed.
const data = loadData()

/** One line's departures on a day, in minutes counted from 06:00. */
const times = (day: ServiceDay, line: string) =>
  day.departures.filter((departure) => departure.line.id === line).map((departure) => departure.time.minutes)

const unavailable = { noTimetable: { kind: 'unavailable' }, departures: [] }

test("2026-10-07, a weekday in semester, has the default schedule's weekday departures", () => {
  const day = data.serviceDay('2026-10-07')

  expect(day.noTimetable).toBeNull()
  expect(day.dayType).toBe('weekday')
  expect(day.departures).toHaveLength(44)
  expect(times(day, 'yellow-red')).toHaveLength(26)
  expect(times(day, 'blue')).toEqual([720, 750, 780, 810, 840])
  expect(times(day, 'brown')).toEqual([740, 760, 780, 800, 820, 840])
  expect(times(day, 'gray-day')).toEqual([])
  expect(times(day, 'gray-night')).toEqual([])
})

test("departures are held in service time, so Mor Ring's 00:30 comes after its 23:50, 40 min later", () => {
  const day = data.serviceDay('2026-10-07')

  expect(times(day, 'purple')).toEqual([870, 910, 950, 990, 1030, 1070, 1110])
  expect(day.departures.at(-1)).toMatchObject({ line: { id: 'purple' }, time: { minutes: 1110 } })
  expect(day.departures[0]).toMatchObject({ line: { id: 'yellow-red' }, time: { minutes: 180 } })
  expect(day.departures.every((departure) => departure.time.day === '2026-10-07')).toBe(true)
  const inOrder = day.departures.every(({ time }, i) => i === 0 || day.departures[i - 1].time <= time)
  expect(inOrder).toBe(true)
})

test("each line has its first and 3rd stop from lines.json, and its window from the spec's table", () => {
  const lines = Object.fromEntries(
    data.lines.map((line) => [
      line.id,
      [line.firstStop, line.thirdStop, line.window.before, line.window.after],
    ]),
  )

  expect(lines).toEqual({
    'yellow-red': ['a2Metro', 'boteOutbound', 3, 10],
    'gray-day': ['a2Metro', 'boteOutbound', 3, 20],
    'gray-night': ['a2Metro', 'boteOutbound', 3, 20],
    brown: ['a1Kapisi', 'rektorluk', 3, 10],
    purple: ['a1Kapisi', 'rektorluk', 3, 15],
    blue: ['doguYurtlar', 'kkm', 3, 15],
  })
})

test("a departure's window is its line's window around its departure time", () => {
  const day = data.serviceDay('2026-10-07')
  const window = (line: string, minutes: number) => {
    const departure = day.departures.find(({ line: { id }, time }) => id === line && time.minutes === minutes)!
    return [departure.window.from.minutes, departure.window.to.minutes]
  }

  expect(window('yellow-red', 180)).toEqual([177, 190])
  expect(window('brown', 840)).toEqual([837, 850])
  expect(window('blue', 840)).toEqual([837, 855])
  expect(window('purple', 1110)).toEqual([1107, 1125])
})

test("2026-07-14 has Summer School 2026's weekday departures, and a line it doesn't list doesn't run", () => {
  const day = data.serviceDay('2026-07-14')

  expect(day.noTimetable).toBeNull()
  expect(times(day, 'yellow-red')).toEqual([
    180, 210, 240, 270, 300, 330, 360, 390, 420, 450, 480, 510, 540, 570, 600, 630, 660,
  ])
  expect(times(day, 'purple')).toEqual([690, 750, 870, 990, 1050])
  expect(day.departures).toHaveLength(22)
})

test('a weekend day reads the weekends block, on the default and in Semester Break 2026', () => {
  const inSemester = data.serviceDay('2026-10-10')
  expect(inSemester.dayType).toBe('weekend')
  expect(times(inSemester, 'gray-day')).toEqual([150, 210, 270, 330, 390, 450, 510, 570, 630, 690, 750])
  expect(times(inSemester, 'gray-night')).toEqual([810, 870, 930, 990, 1050])
  expect(inSemester.departures).toHaveLength(16)

  const inBreak = data.serviceDay('2026-01-24')
  expect(times(inBreak, 'gray-day')).toEqual([150, 210, 270, 390, 510, 630, 750])
  expect(times(inBreak, 'gray-night')).toEqual([870, 990, 1050])
  expect(inBreak.departures).toHaveLength(10)
})

test('a holiday comes first: 2026-07-15 inside Summer School 2026, and 2026-10-28 in semester', () => {
  expect(data.serviceDay('2026-07-15')).toMatchObject({
    noTimetable: { kind: 'holiday', name: 'Demokrasi ve Millî Birlik Günü' },
    departures: [],
  })
  expect(data.serviceDay('2026-10-28')).toMatchObject({
    noTimetable: { kind: 'holiday', name: 'Cumhuriyet Bayramı' },
    departures: [],
  })
})

test('2026-07-05, which an unknown entry covers, has no departures and its timetable is unavailable', () => {
  expect(data.serviceDay('2026-07-05')).toMatchObject(unavailable)
})

test('2026-01-18, out of semester with no entry, has no departures and its timetable is unavailable', () => {
  expect(data.serviceDay('2026-01-18')).toMatchObject(unavailable)
})

test('a day after the last semester in semesters.json is out of semester', () => {
  expect(data.serviceDay('2027-06-20')).toMatchObject(unavailable)
  expect(data.serviceDay('2028-03-01')).toMatchObject(unavailable)
})

test('2026-06-25, out of semester under the default: true entry, runs the default schedule', () => {
  const thursday = data.serviceDay('2026-06-25')
  expect(thursday.noTimetable).toBeNull()
  expect(thursday.departures).toHaveLength(44)
  expect(times(thursday, 'brown')).toEqual([740, 760, 780, 800, 820, 840])

  const saturday = data.serviceDay('2026-06-20')
  expect(saturday.noTimetable).toBeNull()
  expect(times(saturday, 'gray-night')).toEqual([810, 870, 930, 990, 1050])
  expect(saturday.departures).toHaveLength(16)
})

test('both the start and the end of a semester and of an entry count', () => {
  const departures = (date: string) => data.serviceDay(date).departures.length

  // Fall 2025-2026 ends on Saturday 2026-01-17, and Semester Break 2026 starts on Monday 2026-01-19.
  expect(departures('2026-01-17')).toBe(16)
  expect(departures('2026-01-19')).toBe(25)
  // Summer School 2026 runs from Monday 2026-07-13 to Sunday 2026-09-13.
  expect(departures('2026-07-13')).toBe(22)
  expect(departures('2026-09-13')).toBe(9)
  expect(data.serviceDay('2026-09-14').noTimetable).toEqual({ kind: 'unavailable' })
  // Fall 2026-2027 starts on Monday 2026-09-28.
  expect(data.serviceDay('2026-09-27').noTimetable).toEqual({ kind: 'unavailable' })
  expect(departures('2026-09-28')).toBe(44)
})

test("Mor Ring's Friday-night 00:30 is a weekday departure of Friday's service day", () => {
  // Saturday 2026-10-10 on the calendar.
  const halfPastMidnight = new Date('2026-10-10T00:30:00+03:00')
  const day = data.serviceDay(ServiceTime.fromDate(halfPastMidnight).day)

  expect(day.date).toBe('2026-10-09')
  expect(day.dayType).toBe('weekday')
  expect(day.departures.at(-1)!.time.toDate()).toEqual(halfPastMidnight)
  expect(times(data.serviceDay('2026-10-10'), 'purple')).toEqual([])
})

test("asking for a service day that isn't a date fails", () => {
  expect(() => data.serviceDay('2026-10-7')).toThrow('"2026-10-7" is not a service day')
  expect(() => data.serviceDay('2026-02-30')).toThrow('"2026-02-30" is not a service day')
})

test("it loads the stops, the vehicles, every section's path and the two polygons", () => {
  expect(Object.keys(data.stops)).toHaveLength(36)
  expect(data.stops.a2Metro).toEqual({
    name: 'A2 Metro Çıkışı',
    lat: 39.907035,
    lng: 32.765866,
    address: 'ODTU A2 Kapisi',
  })
  expect(data.stops.odtukentKavsak).toEqual({ name: 'ODTÜKENT Kavşağı', lat: 39.889105, lng: 32.77759 })

  expect(data.vehicles).toHaveLength(12)
  expect(data.vehicles[4]).toEqual({
    plate: '06 BR 2698',
    doors: 3,
    brand: 'Mercedes-Benz',
    model: 'Conecto',
  })

  const sections = data.lines.flatMap((line) => line.sections)
  expect(sections.map((section) => [section.name, section.path.geometry.coordinates.length])).toEqual([
    ['Sarı Ring', 373],
    ['Kırmızı Ring', 221],
    ['Kahverengi Ring', 166],
    ['Lacivert Ring', 415],
    ['Mor Ring', 510],
    ['Gri Ring Sabah', 736],
    ['Gri Ring Akşam', 697],
  ])
  expect(sections[0].path.geometry.coordinates[0]).toEqual([32.765886, 39.907013])

  expect(data.campus.geometry.coordinates[0]).toHaveLength(5)
  expect(data.garage.geometry.coordinates[0][0]).toEqual([32.7682, 39.9062])
})

test("a line's stop order joins its sections, and the stop where two sections meet is in it once", () => {
  const line = data.lines.find((line) => line.id === 'yellow-red')!

  expect(line.stops).toHaveLength(33)
  expect(line.stops.slice(19, 23)).toEqual(['ziraat', 'doguYurtlar', 'isBank', 'kkm'])
})

test('on Gri, a stop the section passes twice heads to Doğu Yurtlar first, then to A2 Metro Çıkışı', () => {
  /** The stops of a section that carry `headsign`, in the section's order. */
  const heading = (name: string, headsign: string) => {
    const sections = data.lines.flatMap((line) => line.sections)
    const section = sections.find((section) => section.name === name)!
    return section.stops.filter((_, i) => section.headsigns[i] === headsign)
  }
  const outAndBack = ['isaOutbound', 'havacilik', 'isaInbound']

  expect(heading('Gri Ring Sabah', 'doguYurtlar')).toEqual([
    ...outAndBack,
    'odtukentSporInbound',
    'teknokentInbound',
    'iibf',
    'rektorluk',
  ])
  expect(heading('Gri Ring Sabah', 'a2Metro')).toEqual([
    'iibf',
    'rektorluk',
    ...outAndBack,
    'odtukentSporInbound',
    'teknokentInbound',
  ])
  expect(heading('Gri Ring Akşam', 'doguYurtlar')).toEqual(outAndBack)
  expect(heading('Gri Ring Akşam', 'a2Metro')).toEqual(outAndBack)
})

test("a stop a section passes once carries no headsign, and neither does a section's last stop", () => {
  const sections = data.lines.flatMap((line) => line.sections)
  const withHeadsigns = sections.filter((section) => section.headsigns.some((headsign) => headsign !== null))

  expect(withHeadsigns.map((section) => section.name)).toEqual(['Gri Ring Sabah', 'Gri Ring Akşam'])
  for (const section of sections) {
    expect(section.headsigns).toHaveLength(section.stops.length)
    expect(section.headsigns.at(-1)).toBeNull()
  }
  const griSabah = sections.find((section) => section.name === 'Gri Ring Sabah')!
  expect(griSabah.headsigns.filter((headsign) => headsign !== null)).toHaveLength(14)
})
