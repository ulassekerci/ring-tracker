import { distance } from '@turf/distance'
import type { DateTime } from 'luxon'
import type { Line, Stop } from '../data/load.ts'
import type { Fix } from '../projection/projection.ts'

/**
 * A stop is reached this far before it along its line's path, and departed this far after, in metres. A
 * first stop is departed this far from its point, straight-line. The files keep two stops in a row twice
 * this apart: `apartAtLeast` in `data/lines.ts`.
 */
export const around = 40

/** A time is taken between two fixes at most this far apart, in seconds. */
const fixesWithin = 60

/** When a trip reached and departed one stop of its line. */
export interface StopPassage {
  /** Where the stop is in the line's stop order, counted from 0. */
  position: number
  reachedAt?: DateTime
  departedAt?: DateTime
}

/** A place along a line's path where one time of a stop passage is taken. */
interface Mark {
  position: number
  /** Which of the stop passage's two times is taken there. */
  gives: 'reachedAt' | 'departedAt'
  /** How far along the path it is, in metres. */
  s: number
}

/**
 * One trip's stop passages, as its fixes time them. It takes the fixes the trip's projection kept, one at a
 * time, and never looks ahead: a time it has given stays as it is, unless the trip turns out to have been
 * lost before it.
 */
export class StopPassages {
  /** The trip's stop passages so far, in its line's stop order. */
  readonly timed: StopPassage[] = []
  /** Where a time is taken, in the order the trip passes them. */
  private readonly marks: Mark[]
  /** How many of them the trip has passed. */
  private passed = 0
  /** The position of the line's last stop. */
  private readonly lastStop: number
  /** The last fix the projection kept, with the trip's progress there. */
  private previous?: { time: DateTime; s: number }

  /** `departedAt` is when the trip departed its first stop, where its vehicle's wait there says. */
  constructor(line: Line, departedAt?: DateTime) {
    if (departedAt) this.timed.push({ position: 0, departedAt })
    this.lastStop = line.places.length - 1
    const between = line.places.slice(1, -1)
    this.marks = between
      .flatMap((place, i): Mark[] => [
        { position: i + 1, gives: 'reachedAt', s: place - around },
        { position: i + 1, gives: 'departedAt', s: place + around },
      ])
      .sort((a, b) => a.s - b.s)
  }

  /**
   * Takes a fix the trip's projection kept, with the trip's progress `s` along its line's path there. Each
   * mark the trip has passed since the kept fix before is timed between the two, as far into their time as it
   * is into their way. Two fixes too far apart time nothing.
   */
  add(time: DateTime, s: number): void {
    const { previous } = this
    this.previous = { time, s }
    for (; this.passed < this.marks.length && this.marks[this.passed].s <= s; this.passed++) {
      // A mark the trip's first kept fix is past has no fix before it.
      if (!previous) continue
      const mark = this.marks[this.passed]
      const at = timeBetween(previous.time, time, (mark.s - previous.s) / (s - previous.s))
      if (at) this.passage(mark.position)[mark.gives] = at
    }
  }

  /** The trip arrives at `time`: that is when it reached its last stop. */
  arrive(time: DateTime): void {
    this.timed.push({ position: this.lastStop, reachedAt: time })
  }

  /**
   * The trip turns out to have been lost at `time`: a time it was given after that goes, and so does a
   * passage left with neither.
   */
  lostAt(time: DateTime): void {
    for (const passage of this.timed) {
      if (passage.reachedAt && passage.reachedAt > time) passage.reachedAt = undefined
      if (passage.departedAt && passage.departedAt > time) passage.departedAt = undefined
    }
    const left = this.timed.filter(({ reachedAt, departedAt }) => reachedAt || departedAt)
    this.timed.splice(0, this.timed.length, ...left)
  }

  /** The passage of the stop at a position, opened in its place in the stop order when the trip has none. */
  private passage(position: number): StopPassage {
    let passage = this.timed.find((passage) => passage.position === position)
    if (!passage) {
      passage = { position }
      const after = this.timed.findIndex((later) => later.position > position)
      this.timed.splice(after < 0 ? this.timed.length : after, 0, passage)
    }
    return passage
  }
}

/**
 * A vehicle's wait by a first stop: its fixes within 150 m of it, one after another, and the fix that ends
 * them, which is a leave-event. It times the first stop's passage of the trip that starts there.
 */
export class FirstStopWait {
  /** The stop's id. */
  readonly stop: string
  private readonly point: Stop
  /** The vehicle's last fix within 40 m of the stop's point, with how far from it that is, in metres. */
  private last?: { time: DateTime; metres: number }
  /** The fix after it. */
  private next?: { time: DateTime; metres: number }

  constructor(stop: string, point: Stop) {
    this.stop = stop
    this.point = point
  }

  /** Takes the vehicle's next fix. */
  add(fix: Fix): void {
    const metres = distance([this.point.lng, this.point.lat], [fix.lng, fix.lat], { units: 'meters' })
    if (metres <= around) {
      this.last = { time: fix.time, metres }
      this.next = undefined
    } else if (this.last) this.next ??= { time: fix.time, metres }
  }

  /**
   * When the vehicle got 40 m from the stop's point: between its last fix within 40 m and the fix after it,
   * as far into their time as 40 m is into their way from the point. None with no fix within 40 m, and none
   * when the two are too far apart.
   */
  get departedAt(): DateTime | undefined {
    const { last, next } = this
    if (!last || !next) return undefined
    return timeBetween(last.time, next.time, (around - last.metres) / (next.metres - last.metres))
  }
}

/** The time `part` of the way from one fix's time to the next's. None when the two are too far apart. */
function timeBetween(from: DateTime, to: DateTime, part: number): DateTime | undefined {
  const apart = to.diff(from).toMillis()
  return apart > fixesWithin * 1000 ? undefined : from.plus(Math.round(apart * part))
}
