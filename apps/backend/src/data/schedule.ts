import { DataError } from './files.ts'
import type { Value } from './files.ts'
import type { Line } from './lines.ts'
import { ServiceTime } from './service-time.ts'

export interface Departure {
  line: Line
  /** Its departure time, on the service day it is a departure of. */
  time: ServiceTime
  /** The stretch a start can be matched to the departure in. */
  window: { from: ServiceTime; to: ServiceTime }
}

/**
 * A holiday, or a day whose timetable nobody has: one an `unknown` entry covers, or one out of semester with
 * no entry.
 */
export type NoTimetable = { kind: 'holiday'; name: string } | { kind: 'unavailable' }

export interface ServiceDay {
  /** The date the service day starts on, as YYYY-MM-DD. */
  date: string
  dayType: 'weekday' | 'weekend'
  /** Why the day has no timetable, or null on a day that has one. */
  noTimetable: NoTimetable | null
  /** In the order they depart. Empty on a day with no timetable. */
  departures: Departure[]
}

/** A departure of a timetable, which runs on every service day the timetable has. */
interface Entry {
  line: Line
  /** Minutes counted from 06:00. */
  minutes: number
  /** As the file writes it. */
  hhmm: string
}

/** Each block's entries, in the order they depart. */
interface Timetable {
  weekdays: Entry[]
  weekends: Entry[]
}

/** From `start` to `end`, both counted. Dates are YYYY-MM-DD, so they compare as text. */
interface Range {
  name: string
  start: string
  end: string
}

type Temporary = Range & { runs: Timetable | 'default' | 'unknown' }

const covers = (range: Range, date: string) => range.start <= date && date <= range.end

/** Reads `schedule.json` and `semesters.json`, and answers which timetable a service day has. */
export function readSchedule(schedule: Value, semesters: Value, lines: Line[]): (date: string) => ServiceDay {
  const fail = (problem: string): never => {
    throw new DataError(schedule.file, problem)
  }

  /** One block's entries. `label` names the block when its windows overlap. */
  const readBlock = (block: Value, label: string): Entry[] => {
    const listed = block.fields()
    for (const [id, times] of Object.entries(listed)) {
      if (!lines.some((line) => line.id === id)) times.fail(`"${id}" isn't a line of lines.json`)
    }
    const entries = lines
      .flatMap((line) => {
        if (!Object.hasOwn(listed, line.id)) return []
        const times = listed[line.id].list().map(readTime)
        const minutes = times.map((time) => time.minutes)
        const twice = times.find((time, i) => minutes.indexOf(time.minutes) !== i)
        if (twice) listed[line.id].fail(`${twice.hhmm} is listed twice`)
        return times.map((time) => ({ line, ...time }))
      })
      .sort((a, b) => a.minutes - b.minutes)

    // A leave-event inside two lines' windows at one first stop couldn't be given a line.
    entries.forEach((later, i) => {
      const { firstStop } = later.line
      const earlier = entries
        .slice(0, i)
        .filter((other) => other.line !== later.line && other.line.firstStop === firstStop)
        .find((other) => other.minutes + other.line.window.after >= later.minutes - later.line.window.before)
      if (earlier) {
        const both = `"${earlier.line.id}" ${earlier.hhmm} and "${later.line.id}" ${later.hhmm}`
        fail(`${label}: ${both} both start at "${firstStop}", and their windows overlap`)
      }
    })
    return entries
  }

  const readTimetable = (entry: Value, label: string): Timetable => ({
    weekdays: readBlock(entry.get('weekdays'), `${label}, weekdays`),
    weekends: readBlock(entry.get('weekends'), `${label}, weekends`),
  })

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
  temporary.slice(1).forEach((entry, i) => {
    const before = temporary[i]
    if (entry.start < before.start) {
      const [late, early] = [`"${entry.name}" (${entry.start})`, `"${before.name}" (${before.start})`]
      fail(`temporary entries aren't sorted by start: ${late} comes after ${early}`)
    }
    if (entry.start <= before.end) {
      const dated = (range: Range) => `"${range.name}" (${range.start} to ${range.end})`
      fail(`temporary entries ${dated(before)} and ${dated(entry)} overlap`)
    }
  })

  const holidays = schedule
    .get('holidays')
    .list()
    .map((entry) => readRange(entry, 'holiday'))

  const semesterDates = semesters
    .get('dates')
    .list()
    .map((entry) => readRange(entry, 'semester', 'start_date', 'end_date'))

  /**
   * The day's timetable: its holiday first, then a temporary schedule, then the default schedule, which out
   * of semester doesn't apply by itself.
   */
  const timetableOf = (date: string): Timetable | NoTimetable => {
    const holiday = holidays.find((entry) => covers(entry, date))
    if (holiday) return { kind: 'holiday', name: holiday.name }

    const entry = temporary.find((entry) => covers(entry, date))
    if (entry) {
      if (entry.runs === 'unknown') return { kind: 'unavailable' }
      return entry.runs === 'default' ? defaultSchedule : entry.runs
    }

    const inSemester = semesterDates.some((semester) => covers(semester, date))
    return inSemester ? defaultSchedule : { kind: 'unavailable' }
  }

  return (date) => {
    const dayType = ServiceTime.on(date, 0).isWeekend ? 'weekend' : 'weekday'
    const timetable = timetableOf(date)
    if ('kind' in timetable) return { date, dayType, noTimetable: timetable, departures: [] }

    const entries = dayType === 'weekend' ? timetable.weekends : timetable.weekdays
    const departures = entries.map(({ line, minutes }) => {
      const time = ServiceTime.on(date, minutes)
      const { before, after } = line.window
      return { line, time, window: { from: time.plus(-before), to: time.plus(after) } }
    })
    return { date, dayType, noTimetable: null, departures }
  }
}

/** `kind` is what the range is called when it is named: "temporary entry", "holiday" or "semester". */
function readRange(entry: Value, kind: string, startField = 'start', endField = 'end'): Range {
  const name = entry.get('name').text()
  const [start, end] = [readDate(entry.get(startField)), readDate(entry.get(endField))]
  if (end < start) {
    throw new DataError(entry.file, `${kind} "${name}" ends on ${end}, before it starts on ${start}`)
  }
  return { name, start, end }
}

function readDate(value: Value): string {
  const text = value.text()
  return ServiceTime.isDay(text) ? text : value.fail(`expected a date as YYYY-MM-DD, found "${text}"`)
}

function readTime(value: Value): { minutes: number; hhmm: string } {
  const hhmm = value.text()
  const minutes = ServiceTime.minutesOf(hhmm) ?? value.fail(`expected a time as HH:MM, found "${hhmm}"`)
  return { minutes, hhmm }
}
