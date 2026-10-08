import { useCallback, useEffect, useState } from 'react'

/** What is open over or under the map: the stop finder's search, or a stop's sheet. */
export type Sheet = { kind: 'finder' } | { kind: 'stop'; stop: string }

/** The sheet the tab's current history entry holds. An entry that holds none is the bare map. */
function entrySheet(): Sheet | null {
  const state = history.state as { sheet?: Sheet } | null
  return state?.sheet ?? null
}

/** Where the phone keeps the id of the stop whose sheet is open. */
const remembered = 'stop-sheet'

/**
 * Stores which stop sheet is open, on the phone only, and forgets it when none is. A browser can refuse to
 * store anything, and the page then doesn't come back as it was left.
 */
function remember(sheet: Sheet | null) {
  try {
    if (sheet?.kind === 'stop') localStorage.setItem(remembered, sheet.stop)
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

  useEffect(() => {
    const moved = () => {
      remember(entrySheet())
      setSheet(entrySheet())
    }
    addEventListener('popstate', moved)
    return () => removeEventListener('popstate', moved)
  }, [])

  /** Opens a sheet: as a new entry from the bare map, and in the open sheet's entry otherwise. */
  const open = useCallback((sheet: Sheet) => {
    if (entrySheet()) history.replaceState({ sheet }, '')
    else history.pushState({ sheet }, '')
    remember(sheet)
    setSheet(sheet)
  }, [])

  /** Closes the open sheet, as Back does. */
  const close = useCallback(() => history.back(), [])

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
