import { CampusMap } from './CampusMap.tsx'
import { copy } from './copy.ts'
import { useRouteData } from './route-data.ts'
import { useSheet } from './sheet.ts'
import { StopFinder } from './StopFinder.tsx'
import { StopSheet } from './StopSheet.tsx'

/** The page: the map, and under or over it the one sheet that is open. */
export function App() {
  const { data, noAnswer } = useRouteData()
  const { sheet, open, close } = useSheet(data?.stops)
  const selected = sheet?.kind === 'stop' ? sheet.stop : undefined
  // A stop sheet waits for the route data, which has the stop's name.
  const stop = selected === undefined ? undefined : data?.stops[selected]
  const finding = sheet?.kind === 'finder' && data !== undefined
  const openStop = (stop: string) => open({ kind: 'stop', stop })

  return (
    <div className="fixed inset-0 flex flex-col overflow-hidden">
      {/* The stop finder's search covers the map, which then isn't there to a keyboard or a screen reader. */}
      <div className="relative min-h-0 flex-1" inert={finding} aria-hidden={finding}>
        <CampusMap stops={data?.stops} selected={selected} onStop={openStop} />
        {noAnswer && (
          <p
            role="status"
            className="absolute top-2.5 left-2.5 rounded-xl border border-line bg-surface px-3 py-2 text-[13px] font-semibold shadow-sheet"
          >
            {copy.noConnection}
          </p>
        )}
        {data && !stop && !finding && (
          <button
            type="button"
            onClick={() => open({ kind: 'finder' })}
            className="absolute bottom-[max(1rem,env(safe-area-inset-bottom))] left-1/2 -translate-x-1/2 rounded-full border border-line bg-surface px-4 py-2.5 text-sm font-semibold whitespace-nowrap shadow-sheet"
          >
            {copy.finder.open}
          </button>
        )}
      </div>
      {stop && <StopSheet stop={stop} onClose={close} />}
      {finding && <StopFinder stops={data.stops} onPick={openStop} onClose={close} />}
    </div>
  )
}
