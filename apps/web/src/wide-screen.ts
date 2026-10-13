import { useSyncExternalStore } from 'react'

/**
 * A screen the page is laid out for as a wide one, from a tablet's up: the map takes all of it, and the stop
 * finder's search and the sheets are a card at its left.
 */
const wide = '(min-width: 768px)'

/** Whether the screen is a wide one, and the page laid out for it. */
export function useWideScreen() {
  return useSyncExternalStore(
    (changed) => {
      const list = matchMedia(wide)
      list.addEventListener('change', changed)
      return () => list.removeEventListener('change', changed)
    },
    () => matchMedia(wide).matches,
  )
}
