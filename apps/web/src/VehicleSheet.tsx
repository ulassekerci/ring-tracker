import type { LiveNoTimetable, LiveVehicle, RouteVehicle } from '@ring/types'
import { DateTime } from 'luxon'
import type { ReactNode } from 'react'
import { copy } from './copy.ts'
import { SheetFrame } from './SheetFrame.tsx'
import { formatTime } from './time.ts'
import { UnmatchedMark } from './UnmatchedMark.tsx'

/**
 * A vehicle's sheet, under the map. Until a vehicle is matched to a departure, every vehicle is an unmatched
 * one. `known` is what the route data has of the vehicle: nothing, for one `vehicles.json` doesn't have.
 * `noTimetable` is why today has no timetable, on a day that has none: the sheet then says that in the place
 * of a departure, as the day has none to be unknown.
 */
export function VehicleSheet({
  vehicle,
  known,
  noTimetable,
  onClose,
}: {
  vehicle: LiveVehicle
  known?: RouteVehicle
  noTimetable?: LiveNoTimetable
  onClose: () => void
}) {
  return (
    <SheetFrame
      title={
        <>
          <UnmatchedMark className="size-[22px] border-2 text-xs" />
          {copy.unmatched.title}
        </>
      }
      status={noTimetable && copy.noTimetable.vehicle(noTimetable)}
      onClose={onClose}
    >
      <dl className="mt-3 grid grid-cols-[max-content_1fr] gap-x-3.5 gap-y-2 text-sm">
        {!noTimetable && <Row term={copy.vehicle.departure}>{copy.unmatched.departure}</Row>}
        <Row term={copy.vehicle.plate}>
          <span className="rounded-sm border border-line bg-surface-2 px-1.5 py-px text-xs font-semibold tracking-[0.02em] whitespace-nowrap tabular-nums">
            {vehicle.plate}
          </span>
        </Row>
        {known && (
          <>
            <Row term={copy.vehicle.makeAndModel}>
              {known.brand} {known.model}
            </Row>
            <Row term={copy.vehicle.doors}>{known.doors}</Row>
          </>
        )}
        <Row term={copy.vehicle.listedAt}>
          <span className="tabular-nums">{formatTime(DateTime.fromISO(vehicle.listedAt))}</span>
        </Row>
      </dl>
      <p className="mt-3 text-xs text-ink-3">{noTimetable ? copy.noTimetable.vehicleNote : copy.unmatched.note}</p>
    </SheetFrame>
  )
}

function Row({ term, children }: { term: string; children: ReactNode }) {
  return (
    <>
      <dt className="text-ink-3">{term}</dt>
      <dd className="font-medium">{children}</dd>
    </>
  )
}
