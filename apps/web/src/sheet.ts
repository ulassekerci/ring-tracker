import { useCallback, useEffect, useRef, useState } from 'react'

/**
 * What is open over the map: the stop finder's search, a stop's sheet, or a vehicle's. `id` is what
 * the page knows the vehicle by, and `from` is the stop whose sheet its pin was tapped from. That sheet is under
 * the vehicle's, in the entry before it. `trip` is the trip a tracked bus, or a ghost bus that lost its
 * tracking, was on as its pin was tapped, as the page knows it: the sheet is of the bus on that trip while the
 * vehicle isn't shown, as when a tracked bus has turned into a ghost bus.
 */
export type Sheet =
  | { kind: 'finder' }
  | { kind: 'stop'; stop: string }
  | { kind: 'vehicle'; id: string; trip?: string; from?: string }

/** The stop whose sheet is open, or is under the vehicle sheet that is open. */
export function stopOf(sheet: Sheet | null) {
  return sheet?.kind === 'stop' ? sheet.stop : sheet?.kind === 'vehicle' ? sheet.from : undefined
}

/** The sheet the tab's current history entry holds. An entry that holds none is the bare map. */
function entrySheet(): Sheet | null {
  const state = history.state as { sheet?: Sheet } | null
  return state?.sheet ?? null
}

/**
 * The open sheet, if any, with how to open one and how to close it. The sheet lives in the tab's history, so
 * that Back closes it: an entry is added without a URL, which leaves the address as it is. Nothing about it is
 * stored on the phone, so a new tab opens on the bare map, and a reload brings it back from the entry.
 */
export function useSheet() {
  const [sheet, setSheet] = useState(entrySheet)
  /** Whether the page has gone back in history and the tab hasn't got there yet. */
  const leaving = useRef(false)
  /** The sheet that takes over the entry the tab is going back to, if one does. */
  const takeover = useRef<Sheet>(undefined)

  useEffect(() => {
    const moved = () => {
      leaving.current = false
      if (takeover.current) history.replaceState({ sheet: takeover.current }, '')
      takeover.current = undefined
      setSheet(entrySheet())
    }
    addEventListener('popstate', moved)
    return () => removeEventListener('popstate', moved)
  }, [])

  /** Closes the open sheet, as Back does. Once is enough: the tab takes a while to get there. */
  const close = useCallback(() => {
    if (leaving.current) return
    leaving.current = true
    history.back()
  }, [])

  /**
   * Opens a sheet. From the bare map it gets a new entry, and otherwise it takes the open sheet's. A vehicle
   * sheet lies over a stop sheet, and what is opened from it takes the place of both.
   */
  const open = useCallback(
    (next: Sheet) => {
      const current = entrySheet()
      const show = (sheet: Sheet, entry: 'new' | 'same') => {
        if (entry === 'new') history.pushState({ sheet }, '')
        else history.replaceState({ sheet }, '')
        setSheet(sheet)
      }
      if (next.kind === 'vehicle') {
        // Over a stop sheet it gets an entry of its own, so that Back returns to the stop sheet.
        show({ ...next, from: stopOf(current) }, !current || current.kind === 'stop' ? 'new' : 'same')
      } else if (current?.kind === 'vehicle' && current.from !== undefined) {
        // The stop sheet under the vehicle's is the one to take over, once the tab is back at it.
        takeover.current = next
        close()
      } else show(next, current ? 'same' : 'new')
    },
    [close],
  )

  useEffect(() => {
    // A reloaded page whose entry holds a vehicle sheet goes back to what was under it.
    if (entrySheet()?.kind === 'vehicle') close()
  }, [close])

  return { sheet, open, close }
}
