import type { LiveTimetableBack, RouteData } from '@ring/types'
import { DateTime } from 'luxon'
import { cn } from './cn.ts'
import { copy } from './copy.ts'
import type { Live } from './live.ts'
import { SheetFrame } from './SheetFrame.tsx'
import { Swatch } from './Swatch.tsx'
import { finishedLines, firstDeparturesAt, isAtStop, isNotDepartedYet, stopRows, stopsAway } from './stop-rows.ts'
import type { StopRow } from './stop-rows.ts'
import { dayAfter, formatDay, formatStart, formatTime, serviceDayOf } from './time.ts'
import { TrackedMark } from './TrackedMark.tsx'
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
  const rows = response ? stopRows(stop, data, response) : []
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
        <Row key={`${row.departure.line} ${row.departure.time} ${row.position}`} row={row} />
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
 * bus. None has an estimate to show.
 */
function Row({ row }: { row: StopRow }) {
  const { departure, line, position, section, headsign, firstStop, noEstimates, waitingAt } = row
  const [first] = line.sections
  /** A time as the row says it: one of a section that isn't the line's first names the departure by the first. */
  const said = (time: string) => copy.stop.departureTime(time, section === first ? undefined : first.name)
  const departs = DateTime.fromISO(departure.time)
  /** The departure time, as the row says it. */
  const time = said(formatTime(departs))
  const notDeparted = isNotDepartedYet(row)
  const tracked = departure.state === 'tracked'
  const due = departure.state === 'due'
  /** Whether the row is of a departure that hasn't departed and whose bus is waiting. */
  const waiting = departure.state === 'notDeparted' && waitingAt !== undefined
  /** What the row says under its name. A due departure with no waiting bus to describe has nothing there. */
  const sentence = tracked
    ? copy.tracked.departed(said(formatStart(departs, DateTime.fromISO(departure.startedAt))))
    : departure.state === 'ghostBus'
      ? copy.stop.noSignal(time)
      : due
        ? waitingAt && copy.stop.dueBus(waitingAt, firstStop)
        : waitingAt
          ? copy.stop.waitingBus(waitingAt, firstStop, time)
          : copy.stop.departs(firstStop, time)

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
        {(waiting || due) && <WaitingMark due={due} className="size-[22px] border-2" />}
      </p>
      {(tracked || waiting || due) && (
        <p className="text-right text-[15px] leading-none font-semibold text-ink-3 tabular-nums">
          {tracked
            ? isAtStop(line, position, departure.fix.place)
              ? copy.stop.now
              : copy.stop.stopsAway(stopsAway(line, position, departure.fix.place))
            : due
              ? copy.stop.due(time)
              : copy.stop.departsAt(time)}
        </p>
      )}
      {departure.state === 'ghostBus' && (
        // The first over the second, which a screen reader reads as one phrase.
        <p className="text-right text-[15px] leading-none font-semibold text-ink-3">
          {copy.stop.running}
          <span className="sr-only"> · </span>
          <small className="mt-[3px] block text-[11px] font-medium">{copy.stop.positionUnknown}</small>
        </p>
      )}
      {sentence !== undefined && <p className="col-span-full text-[12.5px] text-ink-2 tabular-nums">{sentence}</p>}
      {noEstimates && <p className="col-span-full text-xs text-ink-3">{copy.stop.noEstimates(line.name)}</p>}
    </li>
  )
}
