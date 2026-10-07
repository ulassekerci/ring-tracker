import { DateTime } from 'luxon'

/** A moment placed on its service day, in minutes counted from 06:00: 09:00 is 180 and 00:30 is 1110. */
export type ServiceTime = number

/** The hour a service day starts and ends at, in Europe/Istanbul. */
const startHour = 6

/** The service day a moment belongs to, as the date it starts on. */
export function serviceDayOf(moment: Date): string {
  return DateTime.fromJSDate(moment, { zone: 'Europe/Istanbul' }).minus({ hours: startHour }).toISODate()!
}

/** The service time of an HH:MM, as files write it. */
export function serviceTime(text: string): ServiceTime {
  const [hours, minutes] = text.split(':').map(Number)
  return ((hours - startHour + 24) % 24) * 60 + minutes
}

/** A service time as HH:MM, as files and people write it. */
export function hhmm(time: ServiceTime): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${pad((Math.floor(time / 60) + startHour) % 24)}:${pad(time % 60)}`
}
