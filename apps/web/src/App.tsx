import { Search } from 'lucide-react'
import { AnimatePresence } from 'motion/react'
import { useEffect, useMemo, useRef } from 'react'
import { CampusMap } from './CampusMap.tsx'
import { copy } from './copy.ts'
import { useLive } from './live.ts'
import { useRouteData } from './route-data.ts'
import { PhoneFinder, PhoneSheet, sheetsMove, WideCard } from './SheetMotion.prototype.tsx'
import { stopOf, useSheet } from './sheet.ts'
import { StopFinder } from './StopFinder.tsx'
import { StopSheet } from './StopSheet.tsx'
import { formatTime } from './time.ts'
import { shownVehicles, tripOf } from './vehicles.ts'
import { VehicleSheet } from './VehicleSheet.tsx'
import { useWideScreen } from './wide-screen.ts'

/** How much of a wide screen's map the card at its left covers, from the left edge, in px. */
const coveredLeft = 390

/**
 * The page: the map, and under or over it the one sheet that is open. On a wide screen the map takes all of it,
 * and the banners and the sheet are in a column at its left.
 */
export function App() {
  const { data, noAnswer } = useRouteData()
  const live = useLive()
  const { sheet, open, close } = useSheet(data?.stops)
  // The stop sheet under a vehicle's is the one × returns to, and its stop stays the selected one.
  const selected = stopOf(sheet)
  // A stop sheet waits for the route data, which has the stop's name.
  const stop = sheet?.kind === 'stop' && data?.stops[sheet.stop] ? sheet.stop : undefined
  const finding = sheet?.kind === 'finder' && data !== undefined
  const openStop = (stop: string) => open({ kind: 'stop', stop })
  /** PROTOTYPE: whether the stop selected last was tapped on the map, rather than picked in the stop finder. */
  const pickedOnMap = useRef(false)
  const tapStop = (stop: string) => {
    pickedOnMap.current = true
    openStop(stop)
  }
  const pickStop = (stop: string) => {
    pickedOnMap.current = false
    openStop(stop)
  }
  const updated = live.updated?.toMillis()
  const vehicles = useMemo(
    () => (live.response && updated !== undefined ? shownVehicles(live.response, updated, data) : undefined),
    [live.response, updated, data],
  )
  // A vehicle sheet is of a vehicle the page shows: the one its pin was, or else the bus on the trip that was
  // on. A tracked bus that loses its tracking goes on as a ghost bus, which names no vehicle, and back.
  const vehicle =
    sheet?.kind === 'vehicle'
      ? (vehicles?.find(({ id }) => id === sheet.id) ??
        vehicles?.find((shown) => sheet.trip !== undefined && tripOf(shown) === sheet.trip))
      : undefined
  const openVehicle = (id: string) => {
    const tapped = vehicles?.find((shown) => shown.id === id)
    const trip = tapped && tripOf(tapped)
    open({ kind: 'vehicle', id, ...(trip && { trip }) })
  }
  // A vehicle sheet closes when its vehicle isn't shown any more. One that isn't shown only because the page
  // was hidden for long stays: the answer the page asks for as it comes back has the vehicle again. Until
  // then nothing shows in the sheet's place.
  const gone = sheet?.kind === 'vehicle' && (live.response ? !vehicle : live.noConnection)
  useEffect(() => {
    if (gone) close()
  }, [gone, close])
  /** Why today has no timetable, on a day that has none. */
  const noTimetable = live.response?.day?.today
  // No answer for the route data is no lost connection while the live response has answers. A page that has
  // lost contact with the backend can't know what upstream does, so it says the one thing.
  const banner =
    live.noConnection || (noAnswer && live.stale)
      ? copy.noConnection(live.updated && formatTime(live.updated, { seconds: true }))
      : live.response?.upstreamUnreachable && !live.stale
        ? copy.upstreamUnreachable(!noTimetable)
        : undefined

  const wideScreen = useWideScreen()
  const moving = sheetsMove
  /** A phone's sheet, over the map when sheets move: the map keeps its stop clear of it. */
  const phoneSheet = useRef<HTMLDivElement>(null)
  // The stop finder's search covers a phone's map. A wide screen's is still there to tap.
  const covering = finding && !wideScreen
  const nothingOpen = data && stop === undefined && sheet?.kind !== 'vehicle' && !finding
  const banners = (noTimetable || banner !== undefined) && (
    <div
      className={
        wideScreen
          ? 'pointer-events-auto flex flex-col items-start gap-2'
          : // The banners stop short of the map's buttons, at the top right, and are over the pins.
            'absolute top-2.5 left-2.5 z-10 flex max-w-[calc(100%-62px)] flex-col items-start gap-2'
      }
    >
      {noTimetable && <NoTimetableBanner {...copy.noTimetable.banner(noTimetable)} />}
      {banner !== undefined && (
        <p
          role="status"
          className="rounded-xl border border-line bg-surface px-3 py-2 text-[13px] font-semibold tabular-nums shadow-sheet"
        >
          {banner}
        </p>
      )}
    </div>
  )
  const opened =
    data && stop !== undefined ? (
      <StopSheet stop={stop} data={data} live={live} onClose={close} />
    ) : vehicle ? (
      <VehicleSheet
        vehicle={vehicle}
        known={vehicle.kind === 'ghost' ? undefined : data?.vehicles[vehicle.plate]}
        noTimetable={noTimetable}
        onClose={close}
      />
    ) : finding ? (
      <StopFinder stops={data.stops} onPick={pickStop} onClose={close} />
    ) : undefined

  return (
    <div className="fixed inset-0 flex flex-col overflow-hidden">
      {/* The stop finder's search covers a phone's map, which then isn't there to a keyboard or a screen reader. */}
      <div className="relative min-h-0 flex-1" inert={covering} aria-hidden={covering}>
        <CampusMap
          stops={data?.stops}
          selected={selected}
          onStop={tapStop}
          vehicles={vehicles}
          selectedVehicle={vehicle?.id}
          onVehicle={openVehicle}
          stale={live.stale}
          ahead={live.ahead}
          coveredLeft={wideScreen ? coveredLeft : 0}
          coveredBottom={moving && !wideScreen ? phoneSheet : undefined}
          pickedOnMap={moving ? pickedOnMap : undefined}
        />
        {!wideScreen && banners}
        {!wideScreen && nothingOpen && (
          <button
            type="button"
            onClick={() => open({ kind: 'finder' })}
            className="absolute bottom-[max(1rem,env(safe-area-inset-bottom))] left-1/2 -translate-x-1/2 rounded-full border border-line bg-surface px-4 py-2.5 text-sm font-semibold whitespace-nowrap shadow-sheet"
          >
            {copy.finder.open}
          </button>
        )}
      </div>
      {!wideScreen && !moving && opened}
      {!wideScreen && moving && (
        <AnimatePresence>
          {opened &&
            (finding ? (
              <PhoneFinder key="finder">{opened}</PhoneFinder>
            ) : (
              <PhoneSheet key="sheet" ref={phoneSheet}>
                {opened}
              </PhoneSheet>
            ))}
        </AnimatePresence>
      )}
      {/* A wide screen's column, over the map: the banners, and under them the search or the card of the sheet. */}
      {wideScreen && (
        <div className="pointer-events-none absolute top-2.5 bottom-2.5 left-2.5 z-10 flex w-[380px] flex-col gap-2">
          {banners}
          {nothingOpen && (
            <button
              type="button"
              onClick={() => open({ kind: 'finder' })}
              className="pointer-events-auto flex items-center gap-2.5 rounded-[14px] border border-line bg-surface px-3.5 py-3 text-left text-[15px] text-ink-2 shadow-sheet"
            >
              <Search size={17} aria-hidden className="text-ink-3" />
              {copy.finder.open}
            </button>
          )}
          {moving ? (
            <AnimatePresence mode="popLayout">{opened && <WideCard key="card">{opened}</WideCard>}</AnimatePresence>
          ) : (
            opened && <div className="pointer-events-auto flex min-h-0 flex-col">{opened}</div>
          )}
        </div>
      )}
    </div>
  )
}

/** The banner of a day with no timetable. It stays for the whole day, so it is quieter than one of lost contact. */
function NoTimetableBanner({ lead, rest }: { lead: string; rest: string }) {
  return (
    <p
      role="status"
      className="rounded-xl border border-l-4 border-line border-l-warn bg-surface px-3 py-[9px] text-[12.5px] text-pretty text-ink-2 shadow-sheet"
    >
      <strong className="font-semibold text-ink">{lead}</strong>
      {rest}
    </p>
  )
}
