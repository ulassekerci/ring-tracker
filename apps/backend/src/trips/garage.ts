import { booleanPointInPolygon } from '@turf/boolean-point-in-polygon'
import type { DateTime } from 'luxon'
import type { Polygon } from '../data/load.ts'
import type { Fix } from '../projection/projection.ts'

/** A vehicle is in the garage from the first fix of a stay of at least this long, in minutes. */
const stayOf = 2

/**
 * Which vehicles are in the garage. A stay is a run of a vehicle's fixes inside the garage polygon, one after
 * another: it starts at the first of them and ends at the vehicle's next fix outside. A listing that closes
 * doesn't end it.
 */
export class Garage {
  private readonly polygon: Polygon
  /** The time of the first fix of each vehicle's stay, by plate. A vehicle outside has none. */
  private readonly staying = new Map<string, DateTime>()

  constructor(polygon: Polygon) {
    this.polygon = polygon
  }

  /** Takes a vehicle's next fix. A vehicle's fixes come in time order. */
  add(plate: string, fix: Fix): void {
    if (!booleanPointInPolygon([fix.lng, fix.lat], this.polygon)) this.staying.delete(plate)
    else if (!this.staying.has(plate)) this.staying.set(plate, fix.time)
  }

  /** Forgets every stay. */
  clear(): void {
    this.staying.clear()
  }

  /**
   * Whether a vehicle is in the garage at `time`: its stay has lasted long enough by then. Until it has, the
   * vehicle counts as outside.
   */
  holds(plate: string, time: DateTime): boolean {
    return this.since(plate, time) !== undefined
  }

  /** Since when a vehicle that is in the garage at `time` has been: the first fix of its stay. */
  since(plate: string, time: DateTime): DateTime | undefined {
    const since = this.staying.get(plate)
    return since !== undefined && time.diff(since).as('minutes') >= stayOf ? since : undefined
  }
}
