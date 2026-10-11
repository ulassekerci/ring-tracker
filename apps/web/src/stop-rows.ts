import type {
  LiveDeparture,
  LiveLine,
  LiveResponse,
  LiveTime,
  LiveVehicleAt,
  RouteData,
  RouteLine,
  RouteSection,
} from '@ring/types'
import { DateTime } from 'luxon'
import { isPlacedGhost, probablyBetween } from './ghost.ts'
import { around, placeAt } from './place.ts'

/** A row of a stop sheet: one stop passage a rider can board, of one departure. */
export interface StopRow {
  departure: LiveDeparture
  line: RouteLine
  /** The stop passage, as its position in the line's stop order. */
  position: number
  /** The section the vehicle departs the stop on. */
  section: RouteSection
  /** The name of the stop the vehicle is heading to. Only at a stop its section passes twice. */
  headsign?: string
  /** The name of the line's first stop. */
  firstStop: string
  /** Whether the line's estimates don't show. */
  noEstimates: boolean
  /**
   * Where the waiting bus the row describes is, by the departure: that of the first expected vehicle the
   * response names. None when it names none, or when that vehicle is on a trip.
   */
  waitingAt?: LiveVehicleAt
  /** The likely time of the stop passage. None when the response gives the departure no stop times. */
  likelyTime?: DateTime
  /** The range of the stop passage, of a tracked departure or a ghost bus whose response gives it one there. */
  range?: { from: DateTime; to: DateTime }
  /** The names of the two stops a ghost bus that has its stop times is probably between. */
  between?: { from: string; to: string }
  /**
   * Where a tracked departure's bus is along the line's path, as a stop's place is: where its estimates put
   * it at the time the rows are of, and on its latest fix when it has none.
   */
  place?: number
}

/**
 * Whether a row goes under the sheet's "Not departed yet" heading: its departure hasn't departed, and it has
 * no waiting bus to describe.
 */
export const isNotDepartedYet = ({ departure, waitingAt }: StopRow) =>
  departure.state === 'notDeparted' && waitingAt === undefined

/** A line finished for today, with its next first departure when the response gives one. */
export interface FinishedLine {
  line: RouteLine
  nextFirstDeparture?: LiveLine['nextFirstDeparture']
}

/**
 * A line's stop passages a rider can board. A trip's end is none, so a line's first stop has only its
 * departures.
 */
const boardable = (line: RouteLine) => line.stops.slice(0, -1)

/** Whether a rider can board the line at a stop. */
const boards = (line: RouteLine, stop: string) => boardable(line).some((passed) => passed.stop === stop)

/** The range a departure's response gives it at a stop of its line's stop order, as its two ends' times. */
export function rangeAt(departure: LiveDeparture, position: number): { from: DateTime; to: DateTime } | undefined {
  const range = departure.ranges?.[position]
  if (!range) return undefined
  const departs = DateTime.fromISO(departure.time)
  return { from: departs.plus({ seconds: range[0] }), to: departs.plus({ seconds: range[1] }) }
}

/**
 * The likely time at each stop of its line's stop order, of a departure that has its stop times. A due
 * departure is counted as if the bus departed at `now`: its stop times are moved so that the first stop's is
 * now.
 */
function likelyTimes(departure: LiveDeparture, now: DateTime): DateTime[] | undefined {
  if (!departure.stopTimes) return undefined
  const { state, time, stopTimes } = departure
  const from = state === 'due' ? now.minus({ seconds: stopTimes[0] }) : DateTime.fromISO(time)
  return stopTimes.map((seconds) => from.plus({ seconds }))
}

/**
 * The rows of a stop's sheet at `now`, the backend's time in the live response's answer: for each departure of
 * the response, each stop passage of its trip at the stop that a rider can board. They are in the order of their
 * likely times, and a row with none is placed by its departure time.
 */
export function stopRows(stop: string, { stops, lines }: RouteData, live: LiveResponse, now: DateTime): StopRow[] {
  const rows = live.departures.flatMap((departure) => {
    const line = lines.find((line) => line.id === departure.line)
    if (!line) return []
    const firstStop = stops[line.stops[0].stop].name
    const noEstimates = live.lines[line.id]?.noEstimates === true
    const [expected] = (departure.state !== 'tracked' && departure.expected) || []
    const vehicle = live.vehicles.find(({ plate }) => plate === expected)
    const waitingAt = vehicle && 'lat' in vehicle ? vehicle.at : undefined
    const likely = likelyTimes(departure, now)
    const trackedAt = departure.state === 'tracked' ? placeAt(line, departure, now.toMillis()) : undefined
    const nameOf = (position: number) => stops[line.stops[position].stop].name
    const between = isPlacedGhost(departure) ? probablyBetween(line, departure, now.toMillis()) : undefined
    return boardable(line).flatMap(({ stop: passed, place, section, headsign }, position) => {
      if (passed !== stop) return []
      // A tracked bus has a row at a stop passage until it has departed that stop, by its latest fix: where its
      // estimates put it doesn't drop a row, which the next fix could bring back. Its start departed the first.
      if (departure.state === 'tracked' && (position === 0 || departure.fix.place > place + around)) return []
      const heading = headsign === undefined ? undefined : stops[headsign].name
      const range = rangeAt(departure, position)
      // A ghost bus has a row at a stop passage until the late end of its range there has passed. With no
      // range there, its row drops by its likely time. One with no stop times has neither to drop a row by.
      const ends = range?.to ?? likely?.[position]
      if (departure.state === 'ghostBus' && ends && ends <= now) return []
      return [
        {
          departure,
          line,
          position,
          section: line.sections[section],
          headsign: heading,
          firstStop,
          noEstimates,
          waitingAt,
          likelyTime: likely?.[position],
          ...(range && { range }),
          ...(between && { between: { from: nameOf(between[0]), to: nameOf(between[1]) } }),
          place: trackedAt,
        },
      ]
    })
  })
  const placedBy = ({ likelyTime, departure }: StopRow) =>
    (likelyTime ?? DateTime.fromISO(departure.time)).toMillis()
  return rows.sort((one, other) => placedBy(one) - placedBy(other))
}

/**
 * Whether a vehicle is at the stop of a stop passage whose row hasn't dropped: it has reached the stop.
 * `position` is the stop passage's, in the line's stop order, and `place` is where the vehicle is along the
 * line's path.
 */
export function isAtStop(line: RouteLine, position: number, place: number): boolean {
  return place >= line.stops[position].place - around
}

/**
 * How many stops away a vehicle is from a stop passage ahead of it: the stop passages it has still to reach,
 * up to that one and with it. `position` and `place` are as `isAtStop` takes them.
 */
export function stopsAway(line: RouteLine, position: number, place: number): number {
  return line.stops.slice(0, position + 1).filter((stop) => stop.place > place).length
}

/** The lines the live response says are finished for today, of those a rider can board at a stop. */
export function finishedLines(stop: string, { lines }: RouteData, live: LiveResponse): FinishedLine[] {
  return lines.flatMap((line) => {
    const said = live.lines[line.id]
    if (!said?.finished || !boards(line, stop)) return []
    return [{ line, nextFirstDeparture: said.nextFirstDeparture }]
  })
}

/**
 * Each line's first departure on the day the timetable is back, of the lines a rider can board at a stop, in
 * the order of the lines. `firstDepartures` is the response's: line id to that departure's time.
 */
export function firstDeparturesAt(
  stop: string,
  { lines }: RouteData,
  firstDepartures: Record<string, LiveTime>,
): { line: RouteLine; time: LiveTime }[] {
  return lines.flatMap((line) => {
    const time = firstDepartures[line.id]
    if (time === undefined || !boards(line, stop)) return []
    return [{ line, time }]
  })
}
