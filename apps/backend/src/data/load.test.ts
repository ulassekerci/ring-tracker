import { DateTime } from 'luxon'
import { expect, test } from 'vitest'
import { loadData, serviceDayOf } from './load.ts'
import type { ServiceDay } from './load.ts'

// The files as committed.
const data = loadData()

/** One line's departures on a day, as HH:MM, in the order they depart. */
const times = (day: ServiceDay, line: string) =>
  day.departures.filter(({ line: { id } }) => id === line).map((departure) => departure.time.toHuman())

const unavailable = { noTimetable: { kind: 'unavailable' }, departures: [] }

test("2026-10-07, a weekday in semester, has the default schedule's weekday departures", () => {
  const day = data.serviceDay('2026-10-07')

  expect(day.noTimetable).toBeNull()
  expect(day.dayType).toBe('weekday')
  expect(day.departures).toHaveLength(44)
  expect(times(day, 'yellow-red')).toHaveLength(26)
  expect(times(day, 'blue')).toEqual(['18:00', '18:30', '19:00', '19:30', '20:00'])
  expect(times(day, 'brown')).toEqual(['18:20', '18:40', '19:00', '19:20', '19:40', '20:00'])
  expect(times(day, 'gray-day')).toEqual([])
  expect(times(day, 'gray-night')).toEqual([])
})

test("departures are held in service time, so Mor Ring's 00:30 comes after its 23:50, 40 min later", () => {
  const day = data.serviceDay('2026-10-07')

  expect(times(day, 'purple')).toEqual(['20:30', '21:10', '21:50', '22:30', '23:10', '23:50', '00:30'])
  const [tenToMidnight, halfPastMidnight] = day.departures.slice(-2).map((departure) => departure.time)
  expect(tenToMidnight.seconds).toBe(64200)
  expect(halfPastMidnight.seconds).toBe(66600)
  expect(halfPastMidnight.diff(tenToMidnight).as('minutes')).toBe(40)
  expect(day.departures[0]).toMatchObject({ line: { id: 'yellow-red' }, time: { seconds: 10800 } })
  const inOrder = day.departures.every(({ time }, i) => i === 0 || day.departures[i - 1].time <= time)
  expect(inOrder).toBe(true)
})

test('each line has its first and 3rd stop from lines.json', () => {
  const lines = Object.fromEntries(data.lines.map((line) => [line.id, [line.firstStop, line.thirdStop]]))

  expect(lines).toEqual({
    'yellow-red': ['a2Metro', 'boteOutbound'],
    'gray-day': ['a2Metro', 'boteOutbound'],
    'gray-night': ['a2Metro', 'boteOutbound'],
    brown: ['a1Kapisi', 'rektorluk'],
    purple: ['a1Kapisi', 'rektorluk'],
    blue: ['doguYurtlar', 'kkm'],
  })
})

/** The window of one line's departure on a day, as HH:MM. */
const window = (date: string, line: string, hhmm: string) => {
  const { departures } = data.serviceDay(date)
  const departure = departures.find(({ line: { id }, time }) => id === line && time.toHuman() === hhmm)!
  return [departure.window.from.toHuman(), departure.window.to.toHuman()]
}

test("a window opens 5 min before its departure time, and closes after half its line's shortest gap", () => {
  // Kahverengi departs every 20 min, Lacivert every 30 and Mor every 40.
  expect(window('2026-10-07', 'brown', '20:00')).toEqual(['19:55', '20:10'])
  expect(window('2026-10-07', 'blue', '20:00')).toEqual(['19:55', '20:15'])
  expect(window('2026-10-07', 'purple', '00:30')).toEqual(['00:25', '00:50'])
  const [first] = data.serviceDay('2026-10-07').departures
  expect(first.window).toMatchObject({ from: { seconds: 10500 }, to: { seconds: 11400 } })
})

test("the shortest gap sets every window of the line: Sarı-Kırmızı's 17:35 is 30 min after its 17:05", () => {
  expect(window('2026-10-07', 'yellow-red', '09:00')).toEqual(['08:55', '09:10'])
  expect(window('2026-10-07', 'yellow-red', '17:35')).toEqual(['17:30', '17:45'])
})

test('a window closes after 20 min at most: Gri departs every hour, and every 2 h in summer school', () => {
  expect(window('2026-10-10', 'gray-day', '08:30')).toEqual(['08:25', '08:50'])
  expect(window('2026-10-10', 'gray-night', '23:30')).toEqual(['23:25', '23:50'])
  expect(window('2026-07-18', 'gray-day', '10:30')).toEqual(['10:25', '10:50'])
})

test("the gap is each timetable's own: Sarı-Kırmızı departs every 30 min in Summer School 2026", () => {
  expect(window('2026-07-14', 'yellow-red', '09:00')).toEqual(['08:55', '09:15'])
  expect(window('2026-07-14', 'purple', '17:30')).toEqual(['17:25', '17:50'])
})

test("2026-07-14 has Summer School 2026's weekday departures, and a line it doesn't list doesn't run", () => {
  const day = data.serviceDay('2026-07-14')

  expect(day.noTimetable).toBeNull()
  expect(times(day, 'yellow-red')).toEqual([
    ...['09:00', '09:30', '10:00', '10:30', '11:00', '11:30', '12:00', '12:30', '13:00'],
    ...['13:30', '14:00', '14:30', '15:00', '15:30', '16:00', '16:30', '17:00'],
  ])
  expect(times(day, 'purple')).toEqual(['17:30', '18:30', '20:30', '22:30', '23:30'])
  expect(day.departures).toHaveLength(22)
})

test('a weekend day reads the weekends block, on the default and in Semester Break 2026', () => {
  const inSemester = data.serviceDay('2026-10-10')
  expect(inSemester.dayType).toBe('weekend')
  expect(times(inSemester, 'gray-day')).toEqual([
    ...['08:30', '09:30', '10:30', '11:30', '12:30', '13:30'],
    ...['14:30', '15:30', '16:30', '17:30', '18:30'],
  ])
  expect(times(inSemester, 'gray-night')).toEqual(['19:30', '20:30', '21:30', '22:30', '23:30'])
  expect(inSemester.departures).toHaveLength(16)

  const inBreak = data.serviceDay('2026-01-24')
  expect(times(inBreak, 'gray-day')).toEqual(['08:30', '09:30', '10:30', '12:30', '14:30', '16:30', '18:30'])
  expect(times(inBreak, 'gray-night')).toEqual(['20:30', '22:30', '23:30'])
  expect(inBreak.departures).toHaveLength(10)
})

test('a holiday with no timetable entered comes first: 2026-07-15 inside Summer School 2026, and 2026-03-19 in semester', () => {
  expect(data.serviceDay('2026-07-15')).toMatchObject({
    noTimetable: { kind: 'holiday', name: 'Demokrasi ve Millî Birlik Günü' },
    departures: [],
  })
  expect(data.serviceDay('2026-03-19')).toMatchObject({
    noTimetable: { kind: 'holiday', name: 'Ramazan Bayramı' },
    departures: [],
  })
})

test('a holiday with its timetable entered runs it: Cumhuriyet Bayramı 2026 runs Sarı-Kırmızı until 14:00 on the 28th, then Gri every hour until 23:30 on the 29th', () => {
  const arife = data.serviceDay('2026-10-28')
  expect(arife.noTimetable).toBeNull()
  expect(times(arife, 'yellow-red').at(-1)).toBe('14:00')
  expect(times(arife, 'gray-day')).toEqual(['14:30', '15:30', '16:30', '17:30', '18:30'])
  expect(times(arife, 'gray-night')).toEqual(['19:30', '20:30', '21:30', '22:30', '23:30'])
  expect(arife.departures).toHaveLength(26)

  const bayram = data.serviceDay('2026-10-29')
  expect(bayram.noTimetable).toBeNull()
  expect(bayram.departures.map((departure) => departure.line.id)).not.toContain('yellow-red')
  expect(times(bayram, 'gray-day')[0]).toBe('08:30')
  expect(times(bayram, 'gray-night').at(-1)).toBe('23:30')
  expect(bayram.departures).toHaveLength(16)
})

test('2026-07-05, which an unknown entry covers, has no departures and its timetable is unavailable', () => {
  expect(data.serviceDay('2026-07-05')).toMatchObject(unavailable)
})

test('2026-01-18, out of semester with no entry, has no departures and its timetable is unavailable', () => {
  expect(data.serviceDay('2026-01-18')).toMatchObject(unavailable)
})

test('a day after the last semester in semesters.json is out of semester', () => {
  expect(data.serviceDay('2099-03-01')).toMatchObject(unavailable)
})

test('2026-06-25, out of semester under the default: true entry, runs the default schedule', () => {
  const thursday = data.serviceDay('2026-06-25')
  expect(thursday.noTimetable).toBeNull()
  expect(thursday.departures).toHaveLength(44)
  expect(times(thursday, 'brown')).toEqual(['18:20', '18:40', '19:00', '19:20', '19:40', '20:00'])

  const saturday = data.serviceDay('2026-06-20')
  expect(saturday.noTimetable).toBeNull()
  expect(times(saturday, 'gray-night')).toEqual(['19:30', '20:30', '21:30', '22:30', '23:30'])
  expect(saturday.departures).toHaveLength(16)
})

test('a service day is in semester or out of it by semesters.json, whichever timetable it has', () => {
  const inSemester = (date: string) => data.serviceDay(date).inSemester

  // Spring 2025-2026 runs from 2026-02-16 to 2026-06-19, and both of those days count.
  expect(['2026-02-15', '2026-02-16', '2026-06-19', '2026-06-20'].map(inSemester)).toEqual([false, true, true, false])
  // A holiday is in semester where it falls in one: Ramazan Bayramı 2026 does, and the one in Summer School 2026 doesn't.
  expect(['2026-03-19', '2026-07-15'].map(inSemester)).toEqual([true, false])
  // Out of semester with a temporary schedule, with an unknown one, and with no entry.
  expect(['2026-01-24', '2026-07-05', '2026-01-18'].map(inSemester)).toEqual([false, false, false])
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

test("one service day's list of departures is its own", () => {
  const wednesday = data.serviceDay('2026-10-07')
  wednesday.departures.length = 0

  expect(data.serviceDay('2026-10-08').departures).toHaveLength(44)
})

test("Mor Ring's Friday-night 00:30 is a weekday departure of Friday's service day", () => {
  // Saturday 2026-10-10 on the calendar.
  const halfPastMidnight = DateTime.fromISO('2026-10-10T00:30:00+03:00')
  const day = data.serviceDay(serviceDayOf(halfPastMidnight))

  expect(day.date).toBe('2026-10-09')
  expect(day.dayType).toBe('weekday')
  expect(day.departures.at(-1)!.time.toLuxon(day.date).toMillis()).toBe(halfPastMidnight.toMillis())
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
