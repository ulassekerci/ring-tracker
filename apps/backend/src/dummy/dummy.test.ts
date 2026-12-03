import type { LiveResponse } from '@ring/types'
import { expect, test } from 'vitest'
import { loadData, ServiceTime } from '../data/load.ts'
import { createDummy, dummyDay } from './dummy.ts'

// The files as committed.
const data = loadData()
const day = dummyDay(data, '2026-10-07')!
const dummy = createDummy(data, day)

/** The dummy's answer at each minute of its service day, from 06:00 to 05:59. */
const answers: LiveResponse[] = Array.from({ length: 24 * 60 }, (_, minute) =>
  dummy(new ServiceTime(minute * 60).toLuxon(day)),
)

test('a weekday in semester is the dummy day of itself', () => {
  expect(day).toBe('2026-10-07')
})

test('every vehicle is shown once, with each tracked departure’s and each expected one among them', () => {
  for (const { vehicles, departures } of answers) {
    const plates = vehicles.map(({ plate }) => plate)
    expect(new Set(plates).size).toBe(plates.length)
    for (const departure of departures) {
      if (departure.state === 'tracked') expect(plates).toContain(departure.vehicle)
      for (const plate of ('expected' in departure && departure.expected) || []) {
        expect(vehicles.find((vehicle) => vehicle.plate === plate)).toHaveProperty('at')
      }
    }
  }
})

test('departures are in the order they depart, and every line is finished at the end of the day', () => {
  for (const { departures } of answers) {
    const times = departures.map(({ time }) => Date.parse(time))
    expect(times).toEqual(times.toSorted((one, other) => one - other))
  }
  const ran = new Set(data.serviceDay(day).departures.map(({ line }) => line.id))
  const last = answers.at(-1)!
  expect(last.departures).toEqual([])
  for (const line of ran) expect(last.lines[line]).toMatchObject({ finished: true })
})

test('over the day there are tracked departures, waiting and due ones, ghost buses, and lost tracking', () => {
  const states = new Set(
    answers.flatMap(({ departures }) =>
      departures.map((departure) => {
        if (departure.state === 'ghostBus') return 'fix' in departure ? 'lost' : 'ghostBus'
        return 'expected' in departure ? `${departure.state} with a waiting bus` : departure.state
      }),
    ),
  )
  expect([...states].sort()).toEqual([
    'due with a waiting bus',
    'ghostBus',
    'lost',
    'notDeparted',
    'notDeparted with a waiting bus',
    'tracked',
  ])
})

test('a departure with stop times departs each stop but its first and last no sooner than it reaches it, and over the day its buses wait at some stops and drive through others', () => {
  const stops = { waitedAt: 0, drivenThrough: 0 }
  for (const { departures } of answers) {
    for (const departure of departures) {
      const { stopTimes, departedTimes } = departure
      if (!stopTimes) continue
      expect(departedTimes).toHaveLength(stopTimes.length - 2)
      if (departure.state !== 'notDeparted') continue
      const { places } = data.lines.find(({ id }) => id === departure.line)!
      for (let position = 1; position < places.length - 1; position++) {
        const [reached, departed] = [stopTimes[position], departedTimes![position - 1]]
        expect(departed).toBeGreaterThanOrEqual(reached)
        // The 80 m through the stop, at the speed of the stretch before it: from 40 m past the stop before to 40 m
        // before this one.
        const before = position === 1 ? stopTimes[0] : departedTimes![position - 2]
        const speed = (places[position] - places[position - 1] - 80) / (reached - before)
        const waited = departed - reached - 80 / speed
        if (waited > 2) stops.waitedAt++
        else if (Math.abs(waited) <= 2) stops.drivenThrough++
      }
    }
  }
  expect(stops.waitedAt).toBeGreaterThan(0)
  expect(stops.drivenThrough).toBeGreaterThan(0)
})
