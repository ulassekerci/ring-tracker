import type { LiveResponse, LiveUnmatchedVehicle } from '@ring/types'

/** The live response as the backend answers with it at `time`, which travels in `Date`. */
export const liveAnswer = (live: LiveResponse, time: Date) =>
  new Response(JSON.stringify(live), { headers: { 'Content-Type': 'application/json', Date: time.toUTCString() } })

/** A live response with these parts, and otherwise empty: no vehicle, and no departure of any line today. */
export const liveWith = (parts: Partial<LiveResponse> = {}): LiveResponse => ({
  vehicles: [],
  departures: [],
  lines: {},
  ...parts,
})

/** The path of the backend that `fetch` was asked for. */
export const pathOf = (url: unknown) => new URL(String(url)).pathname

/** A vehicle the live response holds, listed at 16:44:10 on campus. */
export const vehicle = (plate: string, lat = 39.8912, lng = 32.7841): LiveUnmatchedVehicle => ({
  plate,
  lat,
  lng,
  listedAt: '2026-10-09T16:44:10+03:00',
})
