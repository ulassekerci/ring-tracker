import type {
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
import { pointAt } from './path.ts'
import { placeAt } from './place.ts'

/** A vehicle the page shows. */
export type ShownVehicle = UnmatchedVehicle | WaitingVehicle | TrackedVehicle

/** A vehicle no departure names, on its latest fix. */
export interface UnmatchedVehicle {
  kind: 'unmatched'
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
 * The vehicles the page shows, in the live response's order. A tracked departure's vehicle is placed along its
 * line's path, and a waiting bus is named by its departure's line. The route data has both: until that has
 * arrived, neither is shown. `time` is the backend's time in the answer that held the response, in ms.
 */
export function shownVehicles(live: LiveResponse, time: number, data?: RouteData): ShownVehicle[] {
  const lineOf = (id: string) => data?.lines.find((line) => line.id === id)
  const firstStopOf = (line: RouteLine) => data!.stops[line.stops[0].stop].name
  return live.vehicles.flatMap((vehicle): ShownVehicle[] => {
    const { plate } = vehicle
    if (!('lat' in vehicle)) {
      const departure = live.departures.find(
        (departure): departure is LiveTrackedDeparture => departure.state === 'tracked' && departure.vehicle === plate,
      )
      const line = departure && lineOf(departure.line)
      if (!line) return []
      const place = placeAt(line, departure, time)
      const point = pointAt(line, place)
      return point ? [{ kind: 'tracked', plate, place, ...point, line, departure }] : []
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
      return [{ kind: 'waiting', plate, lat, lng, listedAt, at, departure: expectedFor, line, section, firstStop }]
    }
    const lost = 'lost' in vehicle ? vehicle.lost : undefined
    const lostLine = lost && lineOf(lost.line)
    return [
      {
        kind: 'unmatched',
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
}
