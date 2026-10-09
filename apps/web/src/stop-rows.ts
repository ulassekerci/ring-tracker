import type { LiveDeparture, LiveLine, LiveResponse, RouteData, RouteLine, RouteSection } from '@ring/types'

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
}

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
    return boardable(line).flatMap(({ stop: passed, section, headsign }, position) => {
      if (passed !== stop) return []
      const heading = headsign === undefined ? undefined : stops[headsign].name
      return [{ departure, line, position, section: line.sections[section], headsign: heading, firstStop, noEstimates }]
    })
  })
}

/** The lines the live response says are finished for today, of those a rider can board at a stop. */
export function finishedLines(stop: string, { lines }: RouteData, live: LiveResponse): FinishedLine[] {
  return lines.flatMap((line) => {
    const said = live.lines[line.id]
    if (!said?.finished || !boardable(line).some((passed) => passed.stop === stop)) return []
    return [{ line, nextFirstDeparture: said.nextFirstDeparture }]
  })
}
