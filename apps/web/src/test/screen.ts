// The screen's width for tests. jsdom has no `matchMedia`: this one answers `(min-width: …px)` from the width a
// test sets with `screenWidth`, which is a phone's until it does.
import { afterEach } from 'vitest'

let width = 375

/** The lists the page asked for, which a new width is told to. */
const lists = new Set<() => void>()

globalThis.matchMedia = (query) => {
  const least = Number(/min-width:\s*(\d+)px/.exec(query)?.[1])
  const listeners = new Set<EventListenerOrEventListenerObject>()
  const list = {
    media: query,
    get matches() {
      return width >= least
    },
    onchange: null,
    addEventListener: (_: string, listener: EventListenerOrEventListenerObject) => listeners.add(listener),
    removeEventListener: (_: string, listener: EventListenerOrEventListenerObject) => listeners.delete(listener),
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => true,
  }
  lists.add(() => {
    for (const listener of listeners)
      typeof listener === 'function' ? listener(new Event('change')) : listener.handleEvent(new Event('change'))
  })
  return list as MediaQueryList
}

/** Makes the screen this many px wide. */
export function screenWidth(px: number) {
  width = px
  for (const tell of lists) tell()
}

afterEach(() => {
  width = 375
  lists.clear()
})
