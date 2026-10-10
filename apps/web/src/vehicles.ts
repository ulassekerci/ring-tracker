import type {
  LiveResponse,
  LiveTrackedDeparture,
  LiveUnmatchedVehicle,
  RouteData,
  RouteLine,
  RouteSection,
} from '@ring/types'
import { pointAt } from './path.ts'

/** A vehicle the page shows. */
export type ShownVehicle = UnmatchedVehicle | TrackedVehicle

/** A vehicle no departure names, on its latest fix. */
export interface UnmatchedVehicle extends LiveUnmatchedVehicle {
  kind: 'unmatched'
}

/** A tracked departure's vehicle, where its line's path puts its latest fix. */
export interface TrackedVehicle {
  kind: 'tracked'
  plate: string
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
 * line's path, which the route data has: until that has arrived, it isn't shown.
 */
export function shownVehicles(live: LiveResponse, data?: RouteData): ShownVehicle[] {
  return live.vehicles.flatMap((vehicle): ShownVehicle[] => {
    if ('lat' in vehicle) return [{ kind: 'unmatched', ...vehicle }]
    const { plate } = vehicle
    const departure = live.departures.find(
      (departure): departure is LiveTrackedDeparture => departure.state === 'tracked' && departure.vehicle === plate,
    )
    const line = departure && data?.lines.find(({ id }) => id === departure.line)
    const at = line && pointAt(line, departure.fix.place)
    return at ? [{ kind: 'tracked', plate, ...at, line, departure }] : []
  })
}
