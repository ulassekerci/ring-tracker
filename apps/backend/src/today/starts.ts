import type { Departure } from '../data/load.ts'
import type { TrackedTrip } from '../trips/trips.ts'

/**
 * How a started trip is on the map: tracked, or a ghost bus carried on from its last fix once it has lost its
 * tracking.
 */
export type OnTheMap = 'tracked' | 'ghostBus'

/** A start that stands: its trip, and how that is on the map. None once the trip is over. */
export interface Start {
  trip: TrackedTrip
  onTheMap?: OnTheMap
}

/** The starts that stand, by their departures. */
export type Starts = ReadonlyMap<Departure, Start>
