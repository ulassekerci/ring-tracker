import { Search } from 'lucide-react'
import { AnimatePresence } from 'motion/react'
import { useEffect, useMemo, useRef } from 'react'
import { CampusMap } from './map/CampusMap.tsx'
import { cn } from './lib/cn.ts'
import { copy } from './lib/copy.ts'
import { useLive } from './live/live.ts'
import { useRouteData } from './live/route-data.ts'
import { stopOf, useSheet } from './sheets/sheet.ts'
import { PhoneFinder, PhoneSheet, WideCard } from './sheets/SheetMotion.tsx'
import { StopFinder } from './sheets/StopFinder.tsx'
import { StopSheet } from './sheets/StopSheet.tsx'
import { formatTime } from './live/time.ts'
import { shownVehicles, tripOf } from './live/vehicles.ts'
import { VehicleSheet } from './sheets/VehicleSheet.tsx'
import { useWideScreen } from './lib/wide-screen.ts'
import { useWelcome } from './welcome/welcome.ts'
import { WelcomeCard } from './welcome/WelcomeCard.tsx'

/** How much of a wide screen's map the column at its left covers, from the left edge, in px, however short its card. */
const coveredLeft = 390

/**
 * The page: the map, and over it the one sheet that is open. On a phone the sheet lies over the bottom of the map,
 * and on a wide screen the banners and the sheet are in a column at its left.
 */
export function App() {
  const { data, noAnswer } = useRouteData()
  const live = useLive()
  const { sheet, open, close } = useSheet()
  // The stop sheet under a vehicle's is the one × returns to, and its stop stays the selected one.
  const selected = stopOf(sheet)
  // A stop sheet waits for the route data, which has the stop's name.
  const stop = sheet?.kind === 'stop' && data?.stops[sheet.stop] ? sheet.stop : undefined
  const finding = sheet?.kind === 'finder' && data !== undefined
  const openStop = (stop: string) => open({ kind: 'stop', stop })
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
  const welcome = useWelcome()
  /** Mor Ring's colour, which the welcome card's pins are in. */
  const morColor = data?.lines.find(({ id }) => id === 'purple')?.sections[0]?.color
  /** A phone's stop or vehicle sheet, whose height the map keeps a tapped stop clear of. */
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
      <StopFinder stops={data.stops} onPick={openStop} onClose={close} />
    ) : undefined

  return (
    // Under the welcome card, the page is there to see and not to use.
    <div className="fixed inset-0 flex flex-col overflow-hidden" inert={welcome.page !== undefined}>
      {/* The stop finder's search covers a phone's map, which then isn't there to a keyboard or a screen reader. */}
      <div className="relative min-h-0 flex-1" inert={covering} aria-hidden={covering}>
        <CampusMap
          stops={data?.stops}
          selected={selected}
          onStop={openStop}
          vehicles={vehicles}
          selectedVehicle={vehicle?.id}
          onVehicle={openVehicle}
          stale={live.stale}
          ahead={live.ahead}
          coveredLeft={wideScreen ? coveredLeft : 0}
          coveredBottom={wideScreen ? undefined : phoneSheet}
          onHelp={welcome.open}
        />
        {!wideScreen && banners}
        {!wideScreen && nothingOpen && (
          <SearchBox
            onClick={() => open({ kind: 'finder' })}
            className="absolute bottom-[max(1rem,env(safe-area-inset-bottom))] left-1/2 w-[240px] -translate-x-1/2"
          />
        )}
      </div>
      {/* A stop or vehicle sheet stays up from one to the next, and only what it says changes. */}
      {!wideScreen && (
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
          {nothingOpen && <SearchBox onClick={() => open({ kind: 'finder' })} className="pointer-events-auto" />}
          {/* A card going out leaves the column's flow, so the search box is back under it at once. */}
          <AnimatePresence mode="popLayout">{opened && <WideCard key="card">{opened}</WideCard>}</AnimatePresence>
        </div>
      )}
      {welcome.page !== undefined && (
        <WelcomeCard
          page={welcome.page}
          about={welcome.about}
          onPage={welcome.go}
          onDone={welcome.done}
          color={morColor}
        />
      )}
    </div>
  )
}

/**
 * What opens the stop finder: a button that looks like the search's field, so that it reads as one. `className`
 * places it. z-10 keeps it above bus and ghost pins.
 */
function SearchBox({ onClick, className }: { onClick: () => void; className: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'flex items-center justify-between w-full gap-2.5 rounded-full border border-line bg-surface/95 px-3.5 py-3 text-left text-[15px] text-ink-2 shadow-sheet z-10',
        className,
      )}
    >
      {copy.finder.search}
      <Search size={17} aria-hidden className="text-ink-3" />
    </button>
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
