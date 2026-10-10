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
 * A vehicle is at a stop from this far before it along its line's path to this far after, in metres: where a
 * stop passage has the stop reached and departed.
 */
const around = 40

/**
 * A line's stop passages a rider can board. A trip's end is none, so a line's first stop has only its
 * departures.
 */
const boardable = (line: RouteLine) => line.stops.slice(0, -1)

/** Whether a rider can board the line at a stop. */
const boards = (line: RouteLine, stop: string) => boardable(line).some((passed) => passed.stop === stop)

/**
 * The rows of a stop's sheet: for each departure of the live response in turn, each stop passage of its trip
 * at the stop that a rider can board.
 */
export function stopRows(stop: string, { stops, lines }: RouteData, live: LiveResponse): StopRow[] {
  return live.departures.flatMap((departure) => {
    const line = lines.find((line) => line.id === departure.line)
    if (!line) return []
    const firstStop = stops[line.stops[0].stop].name
    const noEstimates = live.lines[line.id]?.noEstimates === true
    const [expected] = (departure.state !== 'tracked' && departure.expected) || []
    const vehicle = live.vehicles.find(({ plate }) => plate === expected)
    const waitingAt = vehicle && 'lat' in vehicle ? vehicle.at : undefined
    return boardable(line).flatMap(({ stop: passed, place, section, headsign }, position) => {
      if (passed !== stop) return []
      // A tracked bus has a row at a stop passage until it has departed that stop. Its start departed the first.
      if (departure.state === 'tracked' && (position === 0 || departure.fix.place > place + around)) return []
      const heading = headsign === undefined ? undefined : stops[headsign].name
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
        },
      ]
    })
  })
}

/**
 * Whether a vehicle is at the stop of a stop passage it hasn't departed. `position` is the stop passage's, in
 * the line's stop order, and `place` is where the vehicle is along the line's path.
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
