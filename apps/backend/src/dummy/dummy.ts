import type { LiveDeparture, LiveLine, LiveResponse, LiveVehicle } from '@ring/types'
import { DateTime } from 'luxon'
import { liveTime } from '../api/live.ts'
import { dayAfter, dayBefore } from '../data/load.ts'
import type { Data, Departure, Line } from '../data/load.ts'
import { around } from '../trips/passages.ts'

/** A dummy bus's speed between two stops, in metres a second. */
const speed = 6

/** How long a dummy bus waits at a stop it waits at, in seconds: every other stop of its line, from the second. */
const dwell = 20

/** How much longer than its profile a dummy bus that overstays a stop waits there, in seconds. */
const overstay = 60

/**
 * A bus that stands on a stop departs it no sooner than a pin that departs this long past the fix, in seconds,
 * as the backend has it where too few past trips waited longer.
 */
const holdsFor = 10

/** How often a dummy bus sends a fix, in ms. */
const fixEvery = 5_000

/** How long a vehicle stays on the map after its last fix, in ms: a trip lost for longer is a ghost bus. */
const lostAfter = 60_000

/**
 * When each stop of a line's stop order is reached and departed, 40 m before it and 40 m after it, in seconds
 * after its first stop is departed. The first stop's reached time is when it is departed, and the last's
 * departed time is when it is reached.
 */
interface Profile {
  reached: number[]
  departed: number[]
}

/** What befalls a departure in the dummy, made up once for the day. */
interface Trip {
  departure: Departure
  profile: Profile
  /** Its departure time, in ms. */
  departs: number
  /** When its window opens, in ms: a vehicle is expected for it from then. */
  opens: number
  /** Its vehicle's trip, when one starts it. */
  started?: {
    plate: string
    /** When it starts, in ms. */
    at: number
    /** How much longer than the profile its trip takes: 1.2 is a fifth longer. */
    pace: number
    /** Whether its vehicle waits for it at its first stop before it starts. */
    expected: boolean
    /** The position of the stop its vehicle waits `overstay` longer at than its profile, when it does. */
    overstays?: number
    /** Its last fix, in ms, when its tracking is lost. */
    lostAt?: number
    /** When its last stop is reached, in ms. */
    ends: number
  }
}

/** A part of the dummy's answer of one departure: what it says of the departure, and of its vehicle. */
interface Said {
  departure?: LiveDeparture
  vehicle?: LiveVehicle
}

/**
 * The latest service day on or before `from` that is a weekday with a timetable, or null when none is within a
 * year: the dummy's day when none is asked for.
 */
export function dummyDay(data: Data, from: string): string | null {
  let day = from
  for (let i = 0; i < 366; i++, day = dayBefore(day)) {
    const { dayType, departures } = data.serviceDay(day)
    if (dayType === 'weekday' && departures.length > 0) return day
  }
  return null
}

/**
 * A made-up live response for each time of service day `day`, from that day's timetable in `data`. Some
 * departures no vehicle starts, some vehicles wait at the first stop before they start, and some trips lose
 * their tracking. What befalls each departure is the same every time it is asked for.
 */
export function createDummy(data: Data, day: string): (time: DateTime) => LiveResponse {
  const { departures } = data.serviceDay(day)
  const profiles = new Map(data.lines.map((line) => [line, profileOf(line)]))
  const trips = startTrips(departures, profiles, data.vehicles.map(({ plate }) => plate), day)
  const garage = middleOf(data.garage.geometry.coordinates[0])
  const nextFirstDepartures = new Map(data.lines.map((line) => [line.id, nextFirstDeparture(data, day, line)]))
  const tomorrow = data.serviceDay(dayAfter(day)).noTimetable
  const listedAt = liveTime(DateTime.fromMillis(trips[0]?.opens ?? 0).minus({ minutes: 30 }))

  return (time) => {
    const now = time.toMillis()
    const said = trips.map((trip) => sayOf(trip, now, data, garage))
    const unfinished = said.flatMap(({ departure }) => (departure ? [departure] : []))
    // A plate no trip has, while it has none, is an unmatched vehicle parked in the garage, a little south of
    // where a waiting bus is.
    const busy = trips.filter(({ opens, started }) => started && opens <= now && now < started.ends + 2 * 60_000)
    const idle = data.vehicles
      .map(({ plate }) => plate)
      .filter((plate) => !busy.some(({ started }) => started?.plate === plate))
    const unmatched = idle.slice(0, 2).map(
      (plate, i): LiveVehicle => ({ plate, lat: garage[1] - (i + 1) * 0.0002, lng: garage[0], listedAt }),
    )
    const vehicles = [...said.flatMap(({ vehicle }) => (vehicle ? [vehicle] : [])), ...unmatched]

    const lines: Record<string, LiveLine> = {}
    for (const line of data.lines) {
      const runsToday = trips.some(({ departure }) => departure.line.id === line.id)
      if (!runsToday || unfinished.some((departure) => departure.line === line.id)) continue
      const next = nextFirstDepartures.get(line.id)
      lines[line.id] = { finished: true, ...(next && { nextFirstDeparture: next }) }
    }

    return {
      vehicles: vehicles.sort((one, other) => (one.plate < other.plate ? -1 : 1)),
      departures: unfinished,
      lines,
      ...(tomorrow && { day: { tomorrow } }),
    }
  }
}

/** A line's profile, at `speed` all the way and waiting `dwell` at every other stop, from the second. */
function profileOf({ places }: Line): Profile {
  const reached = [0]
  const departed = [0]
  const last = places.length - 1
  for (let i = 1; i <= last; i++) {
    reached.push(departed[i - 1] + Math.max(0, places[i] - places[i - 1] - 2 * around) / speed)
    departed.push(i === last ? reached[i] : reached[i] + (2 * around) / speed + (i % 2 === 1 ? dwell : 0))
  }
  return { reached, departed }
}

/**
 * Makes up what befalls each departure, in the order they depart. A trip takes the plate idle the longest of
 * those idle when its window opens, and no vehicle starts the departure when none is.
 */
function startTrips(departures: Departure[], profiles: Map<Line, Profile>, plates: string[], day: string): Trip[] {
  const idleFrom = new Map(plates.map((plate) => [plate, -Infinity]))
  return departures.map((departure) => {
    const random = seeded(`${departure.line.id} ${departure.time.seconds}`)
    const [unstarted, lag, pace, expected, lost, lostShare, overstaying] = Array.from({ length: 7 }, random)
    const profile = profiles.get(departure.line)!
    const departs = departure.time.toLuxon(day).toMillis()
    const opens = departure.window.from.toLuxon(day).toMillis()
    const trip: Trip = { departure, profile, departs, opens }
    if (unstarted < 0.2) return trip
    const [plate] = plates
      .filter((plate) => idleFrom.get(plate)! <= opens)
      .sort((one, other) => idleFrom.get(one)! - idleFrom.get(other)!)
    if (!plate) return trip
    // A due departure starts within 3 min, or it is a ghost bus.
    const at = departs + Math.round(20 + lag * 150) * 1000
    const slower = 0.9 + pace * 0.35
    // A bus that overstays does so at its line's 2nd stop, which its profile waits at.
    const overstays = overstaying < 0.3 ? 1 : undefined
    const ends = at + (Math.round(slower * profile.reached.at(-1)!) + (overstays ? overstay : 0)) * 1000
    idleFrom.set(plate, ends + 2 * 60_000)
    const lostAt = lost < 0.15 ? at + Math.round((0.3 + lostShare * 0.4) * (ends - at)) : undefined
    return { ...trip, started: { plate, at, pace: slower, expected: expected < 0.6, overstays, lostAt, ends } }
  })
}

/** What the dummy's answer at `now` says of a trip's departure and vehicle. Nothing, once it has finished. */
function sayOf(trip: Trip, now: number, data: Data, garage: [number, number]): Said {
  const { departure, profile, departs, opens, started } = trip
  const said = { line: departure.line.id, time: liveTime(DateTime.fromMillis(departs)) }
  const stopTimes = profile.reached.map(Math.round)
  const departedTimes = profile.departed.slice(1, -1).map(Math.round)
  const ranges = profile.reached.map((reached): [number, number] => [
    Math.round(reached * 0.9),
    Math.round(reached * 1.3 + 150),
  ])
  const ghostEnds = departs + ranges.at(-1)![1] * 1000
  const unstarted = (): Said => {
    if (now < departs) return { departure: { ...said, state: 'notDeparted', stopTimes, departedTimes } }
    if (now >= ghostEnds) return {}
    return { departure: { ...said, state: 'ghostBus', stopTimes, departedTimes, ranges } }
  }
  if (!started) return unstarted()

  const { plate, at, expected, lostAt, ends } = started
  if (now < at) {
    if (!expected || now < opens) return unstarted()
    const first = data.stops[departure.line.firstStop]
    const atFirstStop = now >= departs - 3 * 60_000
    const vehicle: LiveVehicle = {
      plate,
      lat: atFirstStop ? first.lat : garage[1],
      lng: atFirstStop ? first.lng : garage[0],
      listedAt: liveTime(DateTime.fromMillis(opens - 10 * 60_000)),
      at: atFirstStop ? 'firstStop' : 'garage',
    }
    const state = now < departs ? 'notDeparted' : 'due'
    return { departure: { ...said, state, expected: [plate], stopTimes, departedTimes }, vehicle }
  }
  if (now >= ends) return {}

  const fixedAt = Math.max(at, Math.min(now - (now % fixEvery), lostAt ?? Infinity))
  const place = placeOf(trip, fixedAt)
  const estimates = estimatesOf(trip, fixedAt, place)
  const fix = { place: Math.round(place), time: liveTime(DateTime.fromMillis(fixedAt)) }
  if (lostAt !== undefined && now >= lostAt + lostAfter) {
    const [, lastEnds] = estimates.ranges.at(-1) ?? [0, 0]
    if (now >= departs + lastEnds * 1000) return {}
    return { departure: { ...said, state: 'ghostBus', fix, ...estimates } }
  }
  const startedAt = liveTime(DateTime.fromMillis(at))
  return { departure: { ...said, state: 'tracked', vehicle: plate, startedAt, fix, ...estimates }, vehicle: { plate } }
}

/**
 * Where a started trip's vehicle is along its line's path at `time`, in metres, as a stop's place is: 40 m past
 * its first stop as it starts, and waiting at a stop it waits at on the stop itself.
 */
function placeOf(trip: Trip, time: number): number {
  const { departure, profile } = trip
  const { places } = departure.line
  const { reached, departed } = profile
  const last = places.length - 1
  const way = [{ along: 0, place: places[0] + around }]
  for (let i = 1; i <= last; i++) {
    way.push({ along: reached[i], place: places[i] - around })
    if (i === last) break
    const atStop = reached[i] + around / speed
    way.push({ along: atStop, place: places[i] }, { along: departed[i] - around / speed, place: places[i] })
    way.push({ along: departed[i], place: places[i] + around })
  }
  const along = alongAt(trip, time)
  const next = way.findIndex((knot) => knot.along > along)
  if (next === 0) return way[0].place
  if (next < 0) return way.at(-1)!.place
  const [from, to] = [way[next - 1], way[next]]
  return from.place + ((along - from.along) / (to.along - from.along)) * (to.place - from.place)
}

/**
 * How far into its profile a started trip's vehicle is at `time`, in the profile's seconds: at its pace, and held
 * where it departs the stop it overstays for as long as it overstays.
 */
function alongAt(trip: Trip, time: number): number {
  const { pace } = trip.started!
  const along = (time - trip.started!.at) / 1000 / pace
  const departs = departsOverstayed(trip)
  return along <= departs ? along : Math.max(departs, along - overstay / pace)
}

/** When a trip's vehicle departs the stop it overstays by its profile, in the profile's seconds. */
function departsOverstayed({ profile, started }: Trip): number {
  const { overstays } = started!
  return overstays === undefined ? Infinity : profile.departed[overstays] - around / speed
}

/** How long a trip's vehicle has overstayed its stop by `time`, in seconds. */
function heldFor(trip: Trip, time: number): number {
  const { at, pace } = trip.started!
  return Math.min(overstay, Math.max(0, (time - at) / 1000 - pace * departsOverstayed(trip)))
}

/**
 * A started trip's stop times, departed times and ranges at a fix: a stop it has reached has the fix's time and
 * no range, and one ahead is reached at the trip's own pace, in a range that widens with how far ahead it is. A
 * stop it has departed has the fix's departed time, and one it hasn't is departed at its pace. The stops after
 * the one it overstays are later by as long as it has overstayed so far.
 *
 * A fix on a stop is as one at 0 km/h there: the bus departs it no sooner than a pin that departs `holdsFor` past
 * the fix is 40 m past it, and every stop after moves by as much.
 */
function estimatesOf(trip: Trip, fixedAt: number, place: number) {
  const { departure, profile, departs, started } = trip
  const { places } = departure.line
  const { pace, overstays = Infinity } = started!
  const fixSeconds = (fixedAt - departs) / 1000
  const held = heldFor(trip, fixedAt)
  const at = (seconds: number, overstayed: boolean) =>
    (started!.at - departs) / 1000 + pace * seconds + (overstayed ? held : 0)
  const reached = (i: number) => places[i] - around <= place
  const stopTimes = places.map((_, i) => (reached(i) ? fixSeconds : at(profile.reached[i], i > overstays)))
  // Each stop's but the first's and the last's, by its position.
  const departedTimes = places.map((stop, i) =>
    stop + around <= place ? fixSeconds : at(profile.departed[i], i >= overstays),
  )
  const standsAt = places.findIndex((stop, i) => i > 0 && i < places.length - 1 && stop === place)
  if (standsAt > 0) {
    const by = Math.max(0, fixSeconds + holdsFor + (pace * around) / speed - departedTimes[standsAt])
    for (let i = standsAt; i < places.length; i++) {
      if (i > standsAt) stopTimes[i] += by
      departedTimes[i] += by
    }
  }
  const ranges = stopTimes.map((stopTime, i): [number, number] | null => {
    if (reached(i)) return null
    const ahead = stopTime - fixSeconds
    return [Math.round(stopTime - ahead * 0.1 - 10), Math.round(stopTime + ahead * 0.3 + 30)]
  })
  return { stopTimes: stopTimes.map(Math.round), departedTimes: departedTimes.slice(1, -1).map(Math.round), ranges }
}

/** A line's first departure on the next service day that has one, within 30 days. */
function nextFirstDeparture(data: Data, day: string, line: Line): LiveLine['nextFirstDeparture'] {
  let next = dayAfter(day)
  for (let i = 0; i < 30; i++, next = dayAfter(next)) {
    const first = data.serviceDay(next).departures.find((departure) => departure.line.id === line.id)
    if (first) return { serviceDay: next, time: liveTime(first.time.toLuxon(next)) }
  }
  return undefined
}

/** The middle of a polygon's ring, by the average of its points: longitude first. */
function middleOf(ring: [number, number][]): [number, number] {
  const points = ring.slice(0, -1)
  const sum = points.reduce(([lng, lat], point) => [lng + point[0], lat + point[1]], [0, 0])
  return [sum[0] / points.length, sum[1] / points.length]
}

/**
 * Numbers in [0, 1) that are the same each time for the same text: mulberry32, seeded by its FNV-1a hash. The
 * hash is mixed as MurmurHash3 finishes one, or two departures a few minutes apart would start alike.
 */
function seeded(text: string): () => number {
  let seed = 2166136261
  for (const char of text) seed = Math.imul(seed ^ char.codePointAt(0)!, 16777619)
  seed = Math.imul(seed ^ (seed >>> 16), 0x85ebca6b)
  seed = Math.imul(seed ^ (seed >>> 13), 0xc2b2ae35)
  seed ^= seed >>> 16
  return () => {
    seed = (seed + 0x6d2b79f5) | 0
    let mixed = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296
  }
}
