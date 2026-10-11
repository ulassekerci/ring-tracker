import type { LiveNoTimetable, RouteVehicle } from '@ring/types'
import { DateTime } from 'luxon'
import type { ReactNode } from 'react'
import { copy } from './copy.ts'
import { GhostMark } from './GhostMark.tsx'
import { SheetFrame } from './SheetFrame.tsx'
import { Swatch } from './Swatch.tsx'
import { formatStart, formatTime } from './time.ts'
import { TrackedMark } from './TrackedMark.tsx'
import { UnmatchedMark } from './UnmatchedMark.tsx'
import type { GhostVehicle, ShownVehicle, TrackedVehicle, UnmatchedVehicle, WaitingVehicle } from './vehicles.ts'
import { WaitingMark } from './WaitingMark.tsx'
import { Wide } from './Wide.tsx'

/**
 * A vehicle's sheet, under the map: a tracked bus's, a ghost bus's, a waiting bus's, or an unmatched vehicle's.
 * `known` is what the route data has of the vehicle: nothing, for one `vehicles.json` doesn't have, and for a
 * ghost bus. `noTimetable` is why today has no timetable, on a day that has none: an unmatched vehicle's sheet
 * then says that in the place of a departure, as the day has none to be unknown.
 */
export function VehicleSheet({
  vehicle,
  known,
  noTimetable,
  onClose,
}: {
  vehicle: ShownVehicle
  known?: RouteVehicle
  noTimetable?: LiveNoTimetable
  onClose: () => void
}) {
  return vehicle.kind === 'tracked' ? (
    <TrackedSheet vehicle={vehicle} known={known} onClose={onClose} />
  ) : vehicle.kind === 'ghost' ? (
    <GhostSheet vehicle={vehicle} onClose={onClose} />
  ) : vehicle.kind === 'waiting' ? (
    <WaitingSheet vehicle={vehicle} known={known} onClose={onClose} />
  ) : (
    <UnmatchedSheet vehicle={vehicle} known={known} noTimetable={noTimetable} onClose={onClose} />
  )
}

/** A tracked bus's sheet: the section it is on, when it departed, and what is known of it. */
function TrackedSheet({
  vehicle: { plate, section, departure },
  known,
  onClose,
}: {
  vehicle: TrackedVehicle
  known?: RouteVehicle
  onClose: () => void
}) {
  const due = DateTime.fromISO(departure.time)
  const started = DateTime.fromISO(departure.startedAt)

  return (
    <SheetFrame
      title={
        <>
          <Swatch color={section.color} />
          {section.name}
          <TrackedMark color={section.color} className="size-[22px] border-2" />
        </>
      }
      status={copy.tracked.status(copy.tracked.departed(formatStart(due, started)))}
      onClose={onClose}
    >
      <Rows>
        <Row term={copy.vehicle.departure}>
          <span className="tabular-nums">{formatTime(due)}</span>
        </Row>
        <Known plate={plate} known={known} />
      </Rows>
    </SheetFrame>
  )
}

/**
 * A ghost bus's sheet: the section it is on, its departure, the stops it is probably between, and its
 * Confidence when it has a range at its next stop. Which vehicle it is isn't known, so it has no plate.
 */
function GhostSheet({
  vehicle: { section, departure, between, confidence },
  onClose,
}: {
  vehicle: GhostVehicle
  onClose: () => void
}) {
  const where = copy.ghost.where(between)

  return (
    <SheetFrame
      title={
        <>
          <Swatch color={section.color} />
          {section.name}
          <GhostMark color={section.color} className="size-[22px] border-2" />
        </>
      }
      status={copy.ghost.status}
      onClose={onClose}
    >
      <Rows>
        <Row term={copy.vehicle.departure}>
          <span className="tabular-nums">{formatTime(DateTime.fromISO(departure.time))}</span>
        </Row>
        <Row term={where.term}>{where.stops}</Row>
        {confidence && (
          <Row term={copy.vehicle.confidence}>
            <span className="tabular-nums">{copy.ghost.confidence((confidence.seconds / 60).toFixed(1))}</span>
            {confidence.wide && <Wide />}
          </Row>
        )}
      </Rows>
    </SheetFrame>
  )
}

/**
 * A waiting bus's sheet: the first section of the departure it is expected for, where the bus is and when it
 * departs, and what is known of it.
 */
function WaitingSheet({
  vehicle: { plate, section, departure, at, firstStop, listedAt },
  known,
  onClose,
}: {
  vehicle: WaitingVehicle
  known?: RouteVehicle
  onClose: () => void
}) {
  const time = formatTime(DateTime.fromISO(departure.time))

  return (
    <SheetFrame
      title={
        <>
          <Swatch color={section.color} />
          {section.name}
          <WaitingMark className="size-[22px] border-2" />
        </>
      }
      status={
        departure.state === 'due'
          ? copy.waiting.dueStatus(at, firstStop, time)
          : copy.waiting.status(at, firstStop, time)
      }
      onClose={onClose}
    >
      <Rows>
        <Row term={copy.vehicle.departure}>
          <span className="tabular-nums">{time}</span>
        </Row>
        <Known plate={plate} known={known} />
        <Row term={copy.vehicle.listedAt}>
          <span className="tabular-nums">{formatTime(DateTime.fromISO(listedAt))}</span>
        </Row>
      </Rows>
    </SheetFrame>
  )
}

/**
 * An unmatched vehicle's sheet: what is known of it, and that it has no arrival estimate. One that lost a
 * departure says which it was due to drive.
 */
function UnmatchedSheet({
  vehicle: { plate, listedAt, lost },
  known,
  noTimetable,
  onClose,
}: {
  vehicle: UnmatchedVehicle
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
      status={
        noTimetable
          ? copy.noTimetable.vehicle(noTimetable)
          : lost && copy.unmatched.lostStatus(lost.at, lost.firstStop)
      }
      onClose={onClose}
    >
      <Rows>
        {!noTimetable && <Row term={copy.vehicle.departure}>{copy.unmatched.departure}</Row>}
        <Known plate={plate} known={known} />
        <Row term={copy.vehicle.listedAt}>
          <span className="tabular-nums">{formatTime(DateTime.fromISO(listedAt))}</span>
        </Row>
      </Rows>
      <p className="mt-3 text-xs text-ink-3 tabular-nums">
        {noTimetable
          ? copy.noTimetable.vehicleNote
          : lost
            ? copy.unmatched.lostNote(formatTime(DateTime.fromISO(lost.time)), lost.section)
            : copy.unmatched.note}
      </p>
    </SheetFrame>
  )
}

function Rows({ children }: { children: ReactNode }) {
  return <dl className="mt-3 grid grid-cols-[max-content_1fr] gap-x-3.5 gap-y-2 text-sm">{children}</dl>
}

/** The rows of the vehicle itself: its plate, and its make and doors when the route data has them. */
function Known({ plate, known }: { plate: string; known?: RouteVehicle }) {
  return (
    <>
      <Row term={copy.vehicle.plate}>
        <span className="rounded-sm border border-line bg-surface-2 px-1.5 py-px text-xs font-semibold tracking-[0.02em] whitespace-nowrap tabular-nums">
          {plate}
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
    </>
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
