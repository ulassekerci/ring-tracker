import { useCallback, useState } from 'react'

/**
 * What the phone keeps once its rider has pressed Got it: one flag, with no version, so a changed card doesn't
 * open by itself again.
 */
export const welcomedKey = 'welcomed'

/** Whether the phone says its rider has had the card. One that can't say has a rider who hasn't. */
function welcomed() {
  try {
    return localStorage.getItem(welcomedKey) !== null
  } catch {
    return false
  }
}

/** Remembers that the rider has had the card, where the phone lets the page store it. */
function remember() {
  try {
    localStorage.setItem(welcomedKey, 'yes')
  } catch {
    // The card opens again on the next visit.
  }
}

/**
 * The welcome card: the page it is open at, counted from 0, or nothing while it is closed, and whether it shows
 * the about page. A first visit opens it at its first page without the about page, so the rider gets to the
 * map sooner. `open` opens it there again with the about page, `go` moves it to another page, and `done` closes
 * it and remembers that it was seen.
 */
export function useWelcome() {
  const [page, setPage] = useState(() => (welcomed() ? undefined : 0))
  const [about, setAbout] = useState(false)
  const open = useCallback(() => {
    setAbout(true)
    setPage(0)
  }, [])
  const done = useCallback(() => {
    remember()
    setPage(undefined)
  }, [])
  return { page, about, open, go: setPage, done }
}
