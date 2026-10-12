import { useCallback, useEffect, useRef, useState } from 'react'

/**
 * What is open over or under the map: the stop finder's search, a stop's sheet, or a vehicle's. `id` is what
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

/** Where the phone keeps the id of the stop whose sheet is open. */
const remembered = 'stop-sheet'

/**
 * Stores which stop sheet is open, on the phone only, and forgets it when none is. A vehicle sheet is never
 * stored, and the stop sheet under one still is. A browser can refuse to store anything, and the page then
 * doesn't come back as it was left.
 */
function remember(sheet: Sheet | null) {
  const stop = stopOf(sheet)
  try {
    if (stop !== undefined) localStorage.setItem(remembered, stop)
    else localStorage.removeItem(remembered)
  } catch {}
}

function recall(): string | null {
  try {
    return localStorage.getItem(remembered)
  } catch {
    return null
  }
}

/**
 * The open sheet, if any, with how to open one and how to close it. The sheet lives in the tab's history, so
 * that Back closes it: an entry is added without a URL, which leaves the address as it is.
 *
 * `stops` is the route data's, once it has arrived. A page opened anew then comes back with the stop sheet it
 * was left with, if that stop is still one of them.
 */
export function useSheet(stops: Record<string, unknown> | undefined) {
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
      remember(entrySheet())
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
        remember(sheet)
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
    // A vehicle sheet is never remembered: a reloaded page whose entry holds one goes back to what was under it.
    if (entrySheet()?.kind === 'vehicle') close()
  }, [close])

  useEffect(() => {
    // An entry that holds a sheet is a reloaded page's, which is as it was left already.
    if (!stops || entrySheet()) return
    const stop = recall()
    if (stop === null) return
    // The sheet gets its own entry, so that it closes on Back.
    if (stop in stops) open({ kind: 'stop', stop })
    else remember(null)
  }, [stops, open])

  return { sheet, open, close }
}
