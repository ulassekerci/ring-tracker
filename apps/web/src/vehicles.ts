import type {
  LiveDeparture,
  LiveResponse,
  LiveTime,
  LiveTrackedDeparture,
  LiveUnstartedDeparture,
  LiveVehicleAt,
  LiveWaitingVehicle,
  RouteData,
  RouteLine,
  RouteSection,
} from '@ring/types'
import { DateTime } from 'luxon'
import { isPlacedGhost, nextStopOf } from './ghost.ts'
import type { GhostDeparture } from './ghost.ts'
import { pointAt } from './path.ts'
import { placeAt } from './place.ts'
import { rangeAt } from './stop-rows.ts'
import { minutesTo } from './time.ts'

/** A vehicle the page shows. `id` is what the page knows it by: its plate, and a ghost bus's departure. */
export type ShownVehicle = UnmatchedVehicle | WaitingVehicle | TrackedVehicle | GhostVehicle

/** A vehicle no departure names, on its latest fix. */
export interface UnmatchedVehicle {
  kind: 'unmatched'
  id: string
  plate: string
  lat: number
  lng: number
  /** When its listing opened. */
  listedAt: LiveTime
  /**
   * The departure it lost, while the response names that. Its names are the route data's: until that has
   * arrived, the vehicle has none here.
   */
  lost?: LostDeparture
}

/** A departure a vehicle lost, as that vehicle's sheet says it. */
export interface LostDeparture {
  /** Its departure time. */
  time: LiveTime
  /** The name of its line's first section, which the departure is named by. */
  section: string
  /** The name of its line's first stop. */
  firstStop: string
  /** Where the vehicle's latest fix is, by it. */
  at: LiveVehicleAt
}

/** A waiting bus, on its latest fix: a vehicle on no trip that a departure names as expected for it. */
export interface WaitingVehicle extends LiveWaitingVehicle {
  kind: 'waiting'
  id: string
  /** The departure it is expected for. */
  departure: LiveUnstartedDeparture
  line: RouteLine
  /** That line's first section, which the departure is named by. */
  section: RouteSection
  /** The name of that line's first stop. */
  firstStop: string
}

/**
 * A tracked departure's vehicle, where its line's path puts it: where its estimates put the bus at the newest
 * answer's time, and on its latest fix on a line whose estimates don't show.
 */
export interface TrackedVehicle {
  kind: 'tracked'
  id: string
  plate: string
  /** Where it is along its line's path, in metres from the path's start. */
  place: number
  lat: number
  lng: number
  /** Which way the path runs there, in degrees clockwise from north. */
  heading: number
  /** The section it is on. */
  section: RouteSection
  line: RouteLine
  departure: LiveTrackedDeparture
}

/**
 * A ghost bus that has its stop times, where its line's path puts it: where those put the bus at the newest
 * answer's time, counted from its departure time. Which vehicle it is isn't known, so it has no plate.
 */
export interface GhostVehicle {
  kind: 'ghost'
  id: string
  /** Where it is along its line's path, in metres from the path's start. */
  place: number
  lat: number
  lng: number
  /** The section it is on. */
  section: RouteSection
  line: RouteLine
  departure: GhostDeparture
  /**
   * Its Confidence: half the time between the two ends of its range at its next stop, in seconds, as the
   * response holds them, and whether that range is wide as that stop's row reads it. None when it has no range
   * there.
   */
  confidence?: { seconds: number; wide: boolean }
}

/** What the page knows a departure by: its line's id and its departure time. */
const keyOf = (departure: LiveDeparture) => `${departure.line} ${departure.time}`

/**
 * The trip a tracked bus is on, or a ghost bus that lost its tracking, as the page knows it: by its departure.
 * None for any other vehicle, and none for a ghost bus that never started, which is no trip.
 */
export const tripOf = (vehicle: ShownVehicle) =>
  vehicle.kind === 'tracked' || (vehicle.kind === 'ghost' && vehicle.departure.fix !== undefined)
    ? keyOf(vehicle.departure)
    : undefined

/**
 * The vehicles the page shows: the live response's in its order, and then its ghost buses that have their stop
 * times. A tracked departure's vehicle and a ghost bus are placed along their line's path, and a waiting bus is
 * named by its departure's line. The route data has those: until that has arrived, none of the three is shown.
 * `time` is the backend's time in the answer that held the response, in ms.
 */
export function shownVehicles(live: LiveResponse, time: number, data?: RouteData): ShownVehicle[] {
  const lineOf = (id: string) => data?.lines.find((line) => line.id === id)
  const firstStopOf = (line: RouteLine) => data!.stops[line.stops[0].stop].name
  const ghostBuses = live.departures.flatMap((departure): GhostVehicle[] => {
    const line = isPlacedGhost(departure) && lineOf(departure.line)
    if (!line) return []
    const place = placeAt(line, departure, time)
    const point = pointAt(line, place)
    if (!point) return []
    const { lat, lng, section } = point
    const range = rangeAt(departure, nextStopOf(line, departure, time))
    return [
      {
        kind: 'ghost',
        id: keyOf(departure),
        place,
        lat,
        lng,
        section,
        line,
        departure,
        ...(range && {
          confidence: {
            seconds: range.to.diff(range.from).as('seconds') / 2,
            wide: minutesTo(DateTime.fromMillis(time), range).wide,
          },
        }),
      },
    ]
  })
  const listed = live.vehicles.flatMap((vehicle): ShownVehicle[] => {
    const { plate } = vehicle
    if (!('lat' in vehicle)) {
      const departure = live.departures.find(
        (departure): departure is LiveTrackedDeparture => departure.state === 'tracked' && departure.vehicle === plate,
      )
      const line = departure && lineOf(departure.line)
      if (!line) return []
      const place = placeAt(line, departure, time)
      const point = pointAt(line, place)
      return point ? [{ kind: 'tracked', id: plate, plate, place, ...point, line, departure }] : []
    }
    const { lat, lng, listedAt, at } = vehicle
    const expectedFor = live.departures.find(
      (departure): departure is LiveUnstartedDeparture =>
        departure.state !== 'tracked' && departure.expected?.includes(plate) === true,
    )
    if (expectedFor && at !== undefined) {
      const line = lineOf(expectedFor.line)
      if (!line) return []
      const [section] = line.sections
      const firstStop = firstStopOf(line)
      const waiting = { kind: 'waiting' as const, id: plate, plate, lat, lng, listedAt, at }
      return [{ ...waiting, departure: expectedFor, line, section, firstStop }]
    }
    const lost = 'lost' in vehicle ? vehicle.lost : undefined
    const lostLine = lost && lineOf(lost.line)
    return [
      {
        kind: 'unmatched',
        id: plate,
        plate,
        lat,
        lng,
        listedAt,
        ...(lost &&
          lostLine &&
          at !== undefined && {
            lost: { time: lost.time, section: lostLine.sections[0].name, firstStop: firstStopOf(lostLine), at },
          }),
      },
    ]
  })
  return [...listed, ...ghostBuses]
}
