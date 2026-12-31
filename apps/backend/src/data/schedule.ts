import { DataError } from './files.ts'
import type { Value } from './files.ts'
import type { Line } from './lines.ts'
import { dayAfter, dayBefore, isServiceDay, isWeekend, ServiceTime } from './service-time.ts'

/** A departure of a timetable, which runs on every service day the timetable has. */
export interface Departure {
  line: Line
  /** Its departure time, the same on every one of those days. */
  time: ServiceTime
  /** The stretch a start can be matched to the departure in. */
  window: { from: ServiceTime; to: ServiceTime }
}

/** How long before its departure time a window opens, in seconds. */
const opensBefore = 5 * 60

/** The longest a window stays open after its departure time, in seconds. */
const longestAfter = 20 * 60

/**
 * A holiday whose timetable isn't entered, or a day whose timetable nobody has: one an `unknown` entry covers,
 * or one out of semester with no entry.
 */
export type NoTimetable = { kind: 'holiday'; name: string } | { kind: 'unavailable' }

export interface ServiceDay {
  /** The date the service day starts on, as YYYY-MM-DD. */
  date: string
  dayType: 'weekday' | 'weekend'
  /** Whether a semester of `semesters.json` covers it, whichever timetable it has. */
  inSemester: boolean
  /** Why the day has no timetable, or null on a day that has one. */
  noTimetable: NoTimetable | null
  /** In the order they depart. Empty on a day with no timetable. */
  departures: Departure[]
}

/** Each block's departures, in the order they depart. */
interface Timetable {
  weekdays: Departure[]
  weekends: Departure[]
}

/** From `start` to `end`, both counted. Dates are YYYY-MM-DD, so they compare as text. */
interface Range {
  name: string
  start: string
  end: string
}

type Temporary = Range & { runs: Timetable | 'default' | 'unknown' }

/** `runs` is null until the holiday's timetable is entered. */
type Holiday = Range & { runs: Timetable | null }

/**
 * Service days out of semester that no temporary entry covers, one after the other: from `from` to `to`, both
 * counted, each YYYY-MM-DD. A holiday inside it doesn't end it, and one at either end isn't in it. `to` is null
 * when no semester or temporary entry starts after it. With none before it, `from` is the day it was asked for.
 */
export interface UncoveredStretch {
  from: string
  to: string | null
}

/** What `schedule.json` and `semesters.json` say. */
export interface Schedule {
  /** Which timetable a service day has, given as the date it starts on, YYYY-MM-DD. */
  serviceDay(date: string): ServiceDay
  /**
   * The stretch with no timetable entered that a service day is in, when it is out of semester and no holiday or
   * temporary entry covers it, or null.
   */
  uncoveredStretch(date: string): UncoveredStretch | null
}

const covers = (range: Range, date: string) => range.start <= date && date <= range.end

/** Reads `schedule.json` and `semesters.json`. */
export function readSchedule(schedule: Value, semesters: Value, lines: Line[]): Schedule {
  const fail = (problem: string): never => {
    throw new DataError(schedule.file, problem)
  }

  /** One block's departures. `label` names the block when its windows overlap. */
  const readBlock = (block: Value, label: string): Departure[] => {
    const listed = block.fields()
    for (const [id, times] of Object.entries(listed)) {
      if (!lines.some((line) => line.id === id)) times.fail(`"${id}" isn't a line of lines.json`)
    }
    const departures = lines
      .flatMap((line) => {
        if (!Object.hasOwn(listed, line.id)) return []
        const times = listed[line.id].list().map(readTime)
        const seconds = times.map((time) => time.seconds)
        const twice = times.find((time, i) => seconds.indexOf(time.seconds) !== i)
        if (twice) listed[line.id].fail(`${twice.toHuman()} is listed twice`)
        const after = staysOpen(times)
        return times.map((time) => {
          const window = { from: time.minus({ seconds: opensBefore }), to: time.plus({ seconds: after }) }
          return { line, time, window }
        })
      })
      .sort((a, b) => a.time.seconds - b.time.seconds)

    // A leave-event inside two lines' windows at one first stop couldn't be given a line.
    departures.forEach((later, i) => {
      const { firstStop } = later.line
      const earlier = departures
        .slice(0, i)
        .filter((other) => other.line !== later.line && other.line.firstStop === firstStop)
        .find((other) => other.window.to >= later.window.from)
      if (earlier) {
        const [first, second] = [earlier, later].map(({ line, time }) => `"${line.id}" ${time.toHuman()}`)
        fail(`${label}: ${first} and ${second} both start at "${firstStop}", and their windows overlap`)
      }
    })
    return departures
  }

  const readTimetable = (entry: Value, label: string): Timetable => ({
    weekdays: readBlock(entry.get('weekdays'), `${label}, weekdays`),
    weekends: readBlock(entry.get('weekends'), `${label}, weekends`),
  })

  /** Fails ranges that aren't sorted by start, or that overlap. `kind` is what they are called together. */
  const checkOrder = (ranges: Range[], kind: string) => {
    ranges.slice(1).forEach((entry, i) => {
      const before = ranges[i]
      if (entry.start < before.start) {
        const [late, early] = [`"${entry.name}" (${entry.start})`, `"${before.name}" (${before.start})`]
        fail(`${kind} aren't sorted by start: ${late} comes after ${early}`)
      }
      if (entry.start <= before.end) {
        const dated = (range: Range) => `"${range.name}" (${range.start} to ${range.end})`
        fail(`${kind} ${dated(before)} and ${dated(entry)} overlap`)
      }
    })
  }

  const defaultSchedule = readTimetable(schedule.get('default'), 'default schedule')

  const temporary: Temporary[] = schedule
    .get('temporary')
    .list()
    .map((entry) => {
      const range = readRange(entry, 'temporary entry')
      const label = `temporary entry "${range.name}"`
      const hasTimetable = entry.has('weekdays') || entry.has('weekends')
      const flags = (['unknown', 'default'] as const).filter((flag) => entry.has(flag))
      const oneKind = hasTimetable
        ? flags.length === 0
        : flags.length === 1 && entry.get(flags[0]).raw === true
      if (!oneKind) {
        const kinds = 'a timetable with weekdays and weekends, unknown: true, or default: true'
        fail(`${label} must be one of: ${kinds}`)
      }
      return { ...range, runs: hasTimetable ? readTimetable(entry, label) : flags[0] }
    })
  checkOrder(temporary, 'temporary entries')

  const holidays: Holiday[] = schedule
    .get('holidays')
    .list()
    .map((entry) => {
      const range = readRange(entry, 'holiday')
      if (!entry.has('departures')) return { ...range, runs: null }
      // A holiday's name comes back every year, so its start tells it apart.
      const departures = readBlock(entry.get('departures'), `holiday "${range.name}" (${range.start})`)
      return { ...range, runs: { weekdays: departures, weekends: departures } }
    })
  checkOrder(holidays, 'holidays')

  const semesterDates = semesters
    .get('dates')
    .list()
    .map((entry) => readRange(entry, 'semester', 'start_date', 'end_date'))
  const inSemester = (date: string) => semesterDates.some((semester) => covers(semester, date))

  /**
   * The day's timetable: its holiday first, then a temporary schedule, then the default schedule, which out
   * of semester doesn't apply by itself.
   */
  const timetableOf = (date: string): Timetable | NoTimetable => {
    const holiday = holidays.find((entry) => covers(entry, date))
    if (holiday) return holiday.runs ?? { kind: 'holiday', name: holiday.name }

    const entry = temporary.find((entry) => covers(entry, date))
    if (entry) {
      if (entry.runs === 'unknown') return { kind: 'unavailable' }
      return entry.runs === 'default' ? defaultSchedule : entry.runs
    }

    return inSemester(date) ? defaultSchedule : { kind: 'unavailable' }
  }

  const serviceDay = (date: string): ServiceDay => {
    const dayType = isWeekend(date) ? 'weekend' : 'weekday'
    const day = { date, dayType, inSemester: inSemester(date) } as const
    const timetable = timetableOf(date)
    if ('kind' in timetable) return { ...day, noTimetable: timetable, departures: [] }

    const departures = dayType === 'weekend' ? timetable.weekends : timetable.weekdays
    return { ...day, noTimetable: null, departures: [...departures] }
  }

  // A stretch runs from the day after a semester or temporary entry ends to the day before the next one starts,
  // less the holidays at either end.
  const entered = [...semesterDates, ...temporary]
  const isHoliday = (date: string) => holidays.some((range) => covers(range, date))
  const uncoveredStretch = (date: string): UncoveredStretch | null => {
    if (inSemester(date) || isHoliday(date) || temporary.some((range) => covers(range, date))) return null
    // Every semester and temporary entry is wholly before the day or wholly after it.
    const ended = entered.filter((range) => range.end < date).map((range) => range.end)
    const starts = entered.filter((range) => range.start > date).map((range) => range.start)
    let from = ended.length > 0 ? dayAfter(ended.reduce(later)) : date
    while (isHoliday(from)) from = dayAfter(from)
    let to = starts.length > 0 ? dayBefore(starts.reduce(earlier)) : null
    while (to !== null && isHoliday(to)) to = dayBefore(to)
    return { from, to }
  }

  return { serviceDay, uncoveredStretch }
}

const later = (a: string, b: string) => (a > b ? a : b)
const earlier = (a: string, b: string) => (a < b ? a : b)

/** `kind` is what the range is called when it is named: "temporary entry", "holiday" or "semester". */
function readRange(entry: Value, kind: string, startField = 'start', endField = 'end'): Range {
  const name = entry.get('name').text()
  const [start, end] = [readDate(entry.get(startField)), readDate(entry.get(endField))]
  if (end < start) {
    throw new DataError(entry.file, `${kind} "${name}" ends on ${end}, before it starts on ${start}`)
  }
  return { name, start, end }
}

/**
 * How long each window of one line stays open after its departure time, in seconds: half the shortest gap
 * between two of the line's departures, and 20 min at most. `times` is its departure times in one block.
 */
function staysOpen(times: ServiceTime[]): number {
  const seconds = times.map((time) => time.seconds).sort((a, b) => a - b)
  const gaps = seconds.slice(1).map((later, i) => later - seconds[i])
  // A line with one departure has no gap, and gets the 20 min.
  return Math.min(...gaps.map((gap) => gap / 2), longestAfter)
}

function readDate(value: Value): string {
  const text = value.text()
  return isServiceDay(text) ? text : value.fail(`expected a date as YYYY-MM-DD, found "${text}"`)
}

function readTime(value: Value): ServiceTime {
  const text = value.text()
  return ServiceTime.fromFormat(text, 'HH:mm') ?? value.fail(`expected a time as HH:MM, found "${text}"`)
}
