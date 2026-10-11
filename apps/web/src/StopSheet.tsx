import type { LiveTimetableBack, RouteData } from '@ring/types'
import { DateTime } from 'luxon'
import type { ReactNode } from 'react'
import { cn } from './cn.ts'
import { copy } from './copy.ts'
import type { Live } from './live.ts'
import { SheetFrame } from './SheetFrame.tsx'
import { Swatch } from './Swatch.tsx'
import { finishedLines, firstDeparturesAt, isAtStop, isNotDepartedYet, stopRows, stopsAway } from './stop-rows.ts'
import type { StopRow } from './stop-rows.ts'
import {
  dayAfter,
  formatDay,
  formatLikelyTime,
  formatNearestMinute,
  formatStart,
  formatTime,
  minutesTo,
  serviceDayOf,
} from './time.ts'
import { GhostMark } from './GhostMark.tsx'
import { TrackedMark } from './TrackedMark.tsx'
import { Wide } from './Wide.tsx'
import { WaitingMark } from './WaitingMark.tsx'

/**
 * A stop's sheet, under the map: the departures of the service day that serve the stop, and the lines that
 * are finished for today. On a day with no timetable it lists no departures, and says when the timetable is back.
 * `stop` is the stop's id. What the sheet says of the live response is grey while the response is stale, and
 * gone once the page holds none.
 */
export function StopSheet({
  stop,
  data,
  live: { response, updated, stale },
  onClose,
}: {
  stop: string
  data: RouteData
  live: Live
  onClose: () => void
}) {
  const rows = response && updated ? stopRows(stop, data, response, updated) : []
  const notDeparted = rows.filter(isNotDepartedYet)
  /** The rows above the heading: every other. */
  const others = rows.filter((row) => !isNotDepartedYet(row))
  // "Today" and "tomorrow" are service days, by the backend's time.
  const today = updated && serviceDayOf(updated)
  const finished =
    response && today
      ? finishedLines(stop, data, response).map(({ line, nextFirstDeparture: next }) => ({
          line,
          reads: copy.stop.finished(
            line.name,
            next && {
              time: formatTime(DateTime.fromISO(next.time)),
              day: next.serviceDay === dayAfter(today) ? undefined : formatDay(next.serviceDay),
            },
          ),
        }))
      : []
  /** When the timetable is back, on a day with no timetable that the response gives that for. */
  const back = response?.day?.today?.back
  /** Why tomorrow has no timetable, on the eve of a day that has none. */
  const noTimetableTomorrow = response?.day?.tomorrow
  const list = (rows: StopRow[]) => (
    <ul>
      {rows.map((row) => (
        <Row key={`${row.departure.line} ${row.departure.time} ${row.position}`} row={row} now={updated} />
      ))}
    </ul>
  )

  return (
    <SheetFrame title={data.stops[stop].name} onClose={onClose}>
      <div data-stale={stale} className="data-[stale=true]:opacity-50 data-[stale=true]:grayscale">
        {response && rows.length === 0 && (
          <p className="py-3.5 text-[13.5px] text-ink-2">
            {response.day?.today ? copy.noTimetable.stop : copy.stop.none}
          </p>
        )}
        {back && today && <TimetableBack stop={stop} data={data} back={back} today={today} />}
        {others.length > 0 && list(others)}
        {notDeparted.length > 0 && (
          <>
            <h3 className="mt-3.5 border-b border-line pb-1 text-[11px] font-semibold tracking-[0.06em] text-ink-3 uppercase">
              {copy.stop.notDeparted}
            </h3>
            {list(notDeparted)}
          </>
        )}
        {finished.length > 0 && (
          <div className="border-t border-line py-2.5 text-xs text-ink-3 tabular-nums">
            {finished.map(({ line, reads }) => (
              <p key={line.id}>{reads}</p>
            ))}
            {noTimetableTomorrow && (
              <p className="text-[13px] text-ink-2">{copy.noTimetable.tomorrow(noTimetableTomorrow)}</p>
            )}
          </div>
        )}
      </div>
    </SheetFrame>
  )
}

/**
 * When the timetable is back, and the first departure that day of each line a rider can board at the stop.
 * `today` is the service day it is.
 */
function TimetableBack({
  stop,
  data,
  back,
  today,
}: {
  stop: string
  data: RouteData
  back: LiveTimetableBack
  today: string
}) {
  const first = firstDeparturesAt(stop, data, back.firstDepartures)
  const backTomorrow = back.serviceDay === dayAfter(today)

  return (
    <div className="mt-2 text-xs leading-normal text-ink-3 tabular-nums">
      <p>{copy.noTimetable.back(formatDay(back.serviceDay), { tomorrow: backTomorrow, noLine: first.length === 0 })}</p>
      {first.map(({ line, time }) => (
        <p key={line.id}>{copy.noTimetable.first(line.name, formatTime(DateTime.fromISO(time)))}</p>
      ))}
    </div>
  )
}

/**
 * One row: a departure that hasn't departed, one whose bus is waiting, a due one, a ghost bus, or a tracked
 * bus. A row that has the likely time of its stop passage leads with it, as it reads at `now`: the backend's
 * time in the newest answer, so it stands still while no answer comes.
 */
function Row({ row, now }: { row: StopRow; now?: DateTime }) {
  const {
    departure,
    line,
    position,
    section,
    headsign,
    firstStop,
    noEstimates,
    waitingAt,
    continuing,
    likelyTime,
    range,
    place,
  } = row
  const [first] = line.sections
  /** A time as the row says it: one of a section that isn't the line's first names the departure by the first. */
  const said = (time: string) => copy.stop.departureTime(time, section === first ? undefined : first.name)
  const departs = DateTime.fromISO(departure.time)
  /** The departure time, as the row says it. */
  const time = said(formatTime(departs))
  const notDeparted = isNotDepartedYet(row)
  const tracked = departure.state === 'tracked'
  const ghost = departure.state === 'ghostBus'
  const due = departure.state === 'due'
  /** Whether the row is of a departure that hasn't departed and whose bus is waiting. */
  const waiting = departure.state === 'notDeparted' && waitingAt !== undefined
  /** When the departure departs, as its row says it next to its name or under what it leads with. */
  const when = due ? copy.stop.due(time) : copy.stop.departsAt(time)
  /** Whether the row is of a tracked bus that is at the stop. */
  const atStop = place !== undefined && isAtStop(line, position, place)
  /**
   * What the row leads with, when it has the likely time of its stop passage. A tracked bus at the stop reads
   * "now" whatever that time is.
   */
  const lead = atStop ? copy.stop.now : likelyTime && now && formatLikelyTime(now, likelyTime)
  /** The row's range, as the minutes to its two ends. */
  const minutes = range && now && minutesTo(now, range)
  /**
   * Whether the row's range still reads under what it leads with. A tracked row's "now" has none under it. A
   * ghost bus's has, until the late end is under half a minute away: its range stands as it was at its
   * departure time, so its likely time can pass long before the range ends.
   */
  const open = ghost ? minutes !== undefined && minutes.to > 0 : lead !== copy.stop.now
  /** A tracked or ghost row's range, as it reads under what the row leads with. */
  const usually =
    (tracked || ghost) && minutes && lead !== undefined && open
      ? { reads: copy.stop.usually(minutes.from, minutes.to), wide: minutes.wide }
      : undefined
  /** How many stops away a tracked bus is, until it is at the stop. */
  const away = place === undefined || atStop ? undefined : copy.stop.stopsAway(stopsAway(line, position, place))
  /**
   * When the row's continuing bus should be back, as the row says it: to the nearest minute, as a likely time
   * reads.
   */
  const backBy = continuing?.backBy && formatNearestMinute(continuing.backBy)
  /** What the row says of a continuing bus still on its trip, which it names by that trip's departure time. */
  const onItsTrip =
    continuing &&
    (due
      ? copy.stop.dueContinuingBus(formatTime(continuing.tripTime))
      : backBy && copy.stop.continuingBus(formatTime(continuing.tripTime), backBy))
  /**
   * What the row says under its name. A due departure with no bus to describe has nothing there, and neither
   * has a departure with no bus to describe whose row leads with a time.
   */
  const sentence = tracked
    ? copy.stop.departed(said(formatStart(departs, DateTime.fromISO(departure.startedAt))))
    : ghost
      ? copy.stop.noSignal(time)
      : (onItsTrip ??
        (due
          ? waitingAt && copy.stop.dueBus(waitingAt, firstStop)
          : waitingAt
            ? copy.stop.waitingBus(waitingAt, firstStop, time)
            : lead === undefined
              ? copy.stop.departs(firstStop, time)
              : undefined))

  return (
    <li
      className={cn(
        'grid grid-cols-[1fr_auto] items-center gap-x-3 gap-y-1 border-t border-line py-2.5 first:border-t-0',
        notDeparted && 'py-[7px]',
      )}
    >
      <p className={cn('flex items-center gap-2 font-semibold', notDeparted && 'font-medium text-ink-2')}>
        <Swatch color={section.color} />
        <span>
          {section.name}
          {headsign !== undefined && <span className="font-normal text-ink-2"> {copy.stop.to(headsign)}</span>}
        </span>
        {tracked && <TrackedMark color={section.color} className="size-[22px] border-2" />}
        {ghost && lead !== undefined && <GhostMark color={section.color} className="size-[22px] border-2" />}
        {(waiting || due) && <WaitingMark due={due} className="size-[22px] border-2" />}
      </p>
      {tracked && (
        // A row with no time to lead with leads with how many stops away the bus is.
        <Aside under={usually?.reads} wide={usually?.wide}>
          {lead ?? away}
        </Aside>
      )}
      {/* A row that says when its bus should be back says when it departs here, with a time to lead with or not. */}
      {(departure.state === 'notDeparted' || due) && (lead !== undefined || !notDeparted || onItsTrip) && (
        <Aside under={lead === undefined ? undefined : when} className={notDeparted ? 'text-sm' : undefined}>
          {lead ?? when}
        </Aside>
      )}
      {ghost &&
        (lead === undefined ? (
          <Aside under={copy.stop.positionUnknown}>{copy.stop.running}</Aside>
        ) : (
          <Aside under={usually?.reads} wide={usually?.wide}>
            {lead}
          </Aside>
        ))}
      {sentence !== undefined && <p className="col-span-full text-[12.5px] text-ink-2 tabular-nums">{sentence}</p>}
      {noEstimates && <p className="col-span-full text-xs text-ink-3">{copy.stop.noEstimates(line.name)}</p>}
    </li>
  )
}

/**
 * What a row says on its right: one thing, or that over `under`, which a screen reader reads as one phrase.
 * `wide` is whether `under` is a wide range, which gets its "!".
 */
function Aside({
  children,
  under,
  wide = false,
  className,
}: {
  children: ReactNode
  under?: string
  wide?: boolean
  className?: string
}) {
  return (
    <p className={cn('text-right text-[15px] leading-none font-semibold text-ink-3 tabular-nums', className)}>
      {children}
      {under !== undefined && (
        <>
          <span className="sr-only"> · </span>
          <small className="mt-[3px] block text-[11px] font-medium">
            {under}
            {wide && <Wide />}
          </small>
        </>
      )}
    </p>
  )
}
