// The two responses' types, used by apps/backend and apps/web.

/** A point as GeoJSON writes it: longitude first. */
export type Position = [lng: number, lat: number]

/**
 * The route data: what the page knows about the lines, their stops and the vehicles. The page fetches it once
 * per load, and it has no version.
 */
export interface RouteData {
  /** Stop id to stop. */
  stops: Record<string, RouteStop>
  lines: RouteLine[]
  /** Plate to vehicle. A vehicle `vehicles.json` doesn't have isn't here. */
  vehicles: Record<string, RouteVehicle>
}

export interface RouteStop {
  name: string
  lat: number
  lng: number
}

export interface RouteLine {
  id: string
  name: string
  /**
   * The colored parts of the line, in the order they are driven. The line's path is their paths joined in
   * that order.
   */
  sections: RouteSection[]
  /** The line's stop order. A stop it passes twice is here twice, and one where two sections meet once. */
  stops: RouteLineStop[]
}

export interface RouteSection {
  name: string
  /** As `#RRGGBB`. */
  color: string
  /** In the direction the section is driven. */
  path: Position[]
}

/** One position of a line's stop order. */
export interface RouteLineStop {
  /** The stop's id. */
  stop: string
  /**
   * Where the stop sits along the line's path, in metres from its start. A metre is measured as turf does:
   * the great-circle distance between two points of the path, on a sphere of radius 6,371,008.8 m.
   */
  place: number
  /**
   * The section a vehicle departs the stop on, as its position in the line's `sections`. Where two sections
   * meet that is the later one. The line's last stop has the section it is reached on.
   */
  section: number
  /**
   * Where a vehicle is heading from the stop, as a stop id. Only at a stop its section passes twice.
   */
  headsign?: string
}

/** A vehicle's make and doors. */
export interface RouteVehicle {
  brand: string
  model: string
  doors: number
}

/**
 * The live response: what the map shows now. The page asks for it every 3 s, and every phone gets the same
 * bytes. It holds times, never values that depend on the clock.
 */
export interface LiveResponse {
  /** The vehicles shown, in the order of their plates. */
  vehicles: LiveVehicle[]
  /** Each departure of the service day that hasn't finished, in the order they depart. */
  departures: LiveDeparture[]
  /** Line id to what there is to say of the line. A line with nothing to say isn't here. */
  lines: Record<string, LiveLine>
  /** What there is to say of the day. Sent only when today or tomorrow has no timetable. */
  day?: LiveDay
  /** That upstream can't be reached. Sent only while that is so. */
  upstreamUnreachable?: true
}

/** A time, to the whole second, as ISO 8601 with Turkey's offset from UTC: `2026-10-08T09:00:00+03:00`. */
export type LiveTime = string

/**
 * A vehicle shown. What it is isn't sent: a tracked departure's vehicle is tracked, a vehicle on no trip that
 * a departure names as expected is waiting, and a vehicle no departure names is an unmatched vehicle.
 */
export type LiveVehicle = LiveTrackedVehicle | LiveWaitingVehicle | LiveUnmatchedVehicle

/** A tracked departure's vehicle. Its departure says where it is. */
export interface LiveTrackedVehicle {
  plate: string
}

/**
 * Where a vehicle's latest fix is, by the departure it is expected for or lost: inside the garage polygon,
 * within 150 m of that departure's first stop, or anywhere else. One fix inside the polygon is enough, with
 * no stay of 2 min.
 */
export type LiveVehicleAt = 'garage' | 'firstStop' | 'elsewhere'

/** A waiting bus: a vehicle on no trip that a departure names as expected for it. */
export interface LiveWaitingVehicle {
  plate: string
  /** Where its latest fix is. */
  lat: number
  lng: number
  /** When its listing opened. */
  listedAt: LiveTime
  /** Where that fix is, by the departure it is expected for. */
  at: LiveVehicleAt
}

/** A vehicle no departure names. */
export interface LiveUnmatchedVehicle {
  plate: string
  /** Where its latest fix is. */
  lat: number
  lng: number
  /** When its listing opened. */
  listedAt: LiveTime
  /** The departure it lost. Sent only while that departure's window is open. */
  lost?: {
    /** Its line's id. */
    line: string
    /** Its departure time. */
    time: LiveTime
  }
  /** Where its latest fix is, by the departure it lost. Sent only with that departure. */
  at?: LiveVehicleAt
}

/** A departure of the service day that hasn't finished. */
export type LiveDeparture = LiveUnstartedDeparture | LiveLostDeparture | LiveTrackedDeparture

/** A departure no vehicle has started. */
export interface LiveUnstartedDeparture {
  /** Its line's id. */
  line: string
  /** Its departure time. */
  time: LiveTime
  /**
   * Not departed until its departure time. From then it is due while a vehicle is expected for it, for 3 min
   * at most, and a ghost bus otherwise.
   */
  state: 'notDeparted' | 'due' | 'ghostBus'
  /**
   * The plates of the listed vehicles expected for it, the one whose latest fix is nearest its first stop
   * first. Sent only while there is one.
   */
  expected?: string[]
  /**
   * The likely time at each stop of its line's stop order, the last one too, in whole seconds after its
   * departure time: the profile's median time to the stop. Sent only on a line whose estimates show, and only
   * when the departure has a profile.
   */
  stopTimes?: number[]
  /**
   * The likely time it departs each stop of its line's stop order but the first and the last, on the same clock
   * as its stop times: the profile's median time to where the stop is departed. They have no range. Sent with
   * `stopTimes`.
   */
  departedTimes?: number[]
  /**
   * A ghost bus's range at each of those stops, on the same clock: the stretch of time it will most likely
   * reach the stop in, as it is at its departure time. It doesn't change while the ghost bus runs: one whose
   * end has passed has ended, and one that starts before now starts now. None where too few past trips have a
   * time. Sent only for a ghost bus that has `stopTimes`.
   */
  ranges?: ([from: number, to: number] | null)[]
}

/**
 * A ghost bus that lost its tracking: a departure a vehicle started, while its latest fix is over 60 s old,
 * after its listing closed, or while upstream can't be reached. It keeps its last fix and the estimates made
 * at it, and its vehicle isn't named.
 */
export interface LiveLostDeparture {
  /** Its line's id. */
  line: string
  /** Its departure time. */
  time: LiveTime
  state: 'ghostBus'
  /** Its vehicle's last fix: the point its stop times count from. */
  fix: LiveFix
  /**
   * The stop times its tracked departure had at the fix, on that departure's clock. Sent only on a line whose
   * estimates show, and only when the departure has a profile.
   */
  stopTimes?: number[]
  /** The departed times its tracked departure had at the fix, on the same clock. Sent with `stopTimes`. */
  departedTimes?: number[]
  /**
   * The ranges its tracked departure had at the fix, on the same clock. They don't change while the ghost bus
   * runs: one whose end has passed has ended, and one that starts before now starts now. Sent with
   * `stopTimes`.
   */
  ranges?: ([from: number, to: number] | null)[]
}

/** A departure a vehicle started, while that vehicle's trip is on the map. */
export interface LiveTrackedDeparture {
  /** Its line's id. */
  line: string
  /** Its departure time. */
  time: LiveTime
  state: 'tracked'
  /** Its vehicle's plate. */
  vehicle: string
  /** When it started: its leave-event. */
  startedAt: LiveTime
  /** Its vehicle's latest fix: the point its stop times count from. */
  fix: LiveFix
  /**
   * The likely time at each stop of its line's stop order, the last one too, in whole seconds after its
   * departure time, counted from the fix at its vehicle's pace. A stop the trip is past has the fix's time.
   * Sent only on a line whose estimates show, and only when the departure has a profile.
   */
  stopTimes?: number[]
  /**
   * The likely time it departs each stop of its line's stop order but the first and the last, on the same clock,
   * counted from the fix at its vehicle's pace as its stop times are. A stop the trip is past has the fix's time.
   * A fix that shows the bus waiting at a stop sets that stop's from past trips instead, and moves the stop and
   * departed times after it, their ranges too, by as much. They have no range. Sent with `stopTimes`.
   */
  departedTimes?: number[]
  /**
   * The range at each of those stops, on the same clock: the stretch of time the vehicle will most likely reach
   * the stop in, as it is at the fix. None at a stop that isn't ahead of the trip's latest known stop passage,
   * and none where too few past trips have a time. Sent with `stopTimes`.
   */
  ranges?: ([from: number, to: number] | null)[]
}

/** A fix of a started trip, as the point its stop times count from. */
export interface LiveFix {
  /** Where the fix is along the line's path, in whole metres from its start, as a stop's `place` is. */
  place: number
  /** When the fix is of, to the nearest second as the stop times are. */
  time: LiveTime
}

/** What there is to say of a line. */
export interface LiveLine {
  /** That its estimates don't show. Sent only while that is so. */
  noEstimates?: true
  /** That it has no departure left today, of a line that had one. Sent only while that is so. */
  finished?: true
  /** Its next first departure and the service day that is on, once it is finished and a timetable has one. */
  nextFirstDeparture?: {
    /** The date the service day starts on, as YYYY-MM-DD. */
    serviceDay: string
    time: LiveTime
  }
}

/** Why a service day has no timetable: it is a holiday, by its name, or its timetable is unavailable. */
export type LiveNoTimetable = { kind: 'holiday'; name: string } | { kind: 'unavailable' }

/** What there is to say of the day. Today and tomorrow are service days. */
export interface LiveDay {
  /** Why today has no timetable. Sent only when it has none. */
  today?: LiveNoTimetable & {
    /** When the timetable is back. Left out when no later day with a timetable is entered. */
    back?: LiveTimetableBack
  }
  /** Why tomorrow has no timetable. Sent only when it has none. */
  tomorrow?: LiveNoTimetable
}

/** When the timetable is back after a day with no timetable. */
export interface LiveTimetableBack {
  /** The next service day with a timetable, as the date it starts on: YYYY-MM-DD. */
  serviceDay: string
  /** Line id to the line's first departure that day. A line that doesn't run then isn't here. */
  firstDepartures: Record<string, LiveTime>
}
