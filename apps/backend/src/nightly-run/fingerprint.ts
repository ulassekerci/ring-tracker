import type { ServiceDay } from '../data/load.ts'

/**
 * A service day's fingerprint: what the files give the day to be derived with. `holiday`, `unknown`, or the
 * day's departure list, as each line's id with its departure times: `blue 18:00 18:30; yellow-red 09:00`.
 * The lines come in the order of their ids and the times in the order they depart, so the files' own order
 * changes nothing. A timetable with no departure that day gives `no departures`.
 *
 * A departure's window isn't in it: the departure list gives every window.
 */
export function fingerprintOf({ noTimetable, departures }: ServiceDay): string {
  if (noTimetable) return noTimetable.kind === 'holiday' ? 'holiday' : 'unknown'
  if (departures.length === 0) return 'no departures'
  const times = new Map<string, string[]>()
  for (const { line, time } of departures.toSorted((a, b) => a.time.seconds - b.time.seconds)) {
    times.set(line.id, [...(times.get(line.id) ?? []), time.toHuman()])
  }
  return [...times]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([id, clocks]) => `${id} ${clocks.join(' ')}`)
    .join('; ')
}
