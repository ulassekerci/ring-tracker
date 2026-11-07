import { animate, motion, useMotionValue, useReducedMotion, useTransform } from 'motion/react'
import type { MotionValue } from 'motion/react'
import { useCallback, useEffect, useRef } from 'react'
import type { ReactNode, Ref, RefObject } from 'react'

/** One of Material 3's springs, by its stiffness and damping ratio, on a mass of 1. */
const spring = (stiffness: number, ratio: number) =>
  ({ type: 'spring', stiffness, damping: 2 * ratio * Math.sqrt(stiffness) }) as const

/**
 * Material 3's default spatial spring, for what moves or grows. It goes past its end by too little to see. The
 * map moves as MapLibre has it, on its own curve.
 */
const spatial = spring(700, 0.9)

/** Material 3's default effects spring, for every fade. */
const effects = spring(1600, 1)

/**
 * Springs a sheet's edge from where it was to where it is when what it says has it change height, as when a stop
 * with many departures gives way to one with none. `offset` is how much taller the sheet is than it looks, and `draw`
 * draws it. A resize is seen after layout and before paint, so `draw` puts the old height on the screen before
 * the new one shows: Motion would draw it a frame later, after one paint of the new height. With reduced motion
 * asked for, a change of height jumps.
 */
function useHeightSpring(
  box: RefObject<HTMLDivElement | null>,
  offset: MotionValue<number>,
  draw: (by: number) => void,
) {
  const reduce = useReducedMotion()
  useEffect(() => {
    const element = box.current
    if (reduce || !element) return
    // The height as laid out, which the sheet's own moves and growing don't change.
    let was = element.offsetHeight
    const watch = new ResizeObserver(() => {
      const height = element.offsetHeight
      if (height === was) return
      const by = offset.get() + height - was
      was = height
      offset.jump(by)
      draw(by)
      animate(offset, 0, spatial)
    })
    watch.observe(element)
    return () => watch.disconnect()
  }, [reduce, box, offset, draw])
}

/**
 * A phone's stop or vehicle sheet, over the bottom of the map: it comes up from the bottom edge and goes back down
 * there. The map keeps its height, so nothing is uncovered behind the sheet as it moves. From one sheet to the
 * next it stays up, and its top edge springs to its new height.
 *
 * It is moved, not resized, as it changes height: a growing one starts lowered, with its foot off the screen,
 * and a shrinking one starts raised, over a strip of its colour that goes on below it. `ref` is given the sheet,
 * whose height the map keeps a stop clear of.
 */
export function PhoneSheet({ ref, children }: { ref?: Ref<HTMLDivElement>; children: ReactNode }) {
  const reduce = useReducedMotion()
  const box = useRef<HTMLDivElement>(null)
  const top = useMotionValue(0)
  const draw = useCallback((by: number) => {
    if (box.current) box.current.style.transform = `translateY(${by}px)`
  }, [])
  useHeightSpring(box, top, draw)
  const [shown, hidden, transition] = reduce
    ? [{ opacity: 1 }, { opacity: 0 }, effects]
    : [{ transform: 'translateY(0%)' }, { transform: 'translateY(100%)' }, spatial]
  return (
    <motion.div
      ref={ref}
      className="absolute inset-x-0 bottom-0 z-20 flex max-h-[58%] flex-col"
      initial={hidden}
      animate={{ ...shown, transition }}
      exit={{ ...hidden, transition }}
    >
      <motion.div
        ref={box}
        style={{ y: top }}
        className="relative flex min-h-0 flex-col after:absolute after:inset-x-0 after:top-full after:h-screen after:bg-surface"
      >
        {children}
      </motion.div>
    </motion.div>
  )
}

/**
 * A phone's stop finder, which covers the page and brings up the keyboard at once. It only fades: a search box
 * that moves as it takes focus has the phone scroll after it.
 */
export function PhoneFinder({ children }: { children: ReactNode }) {
  return (
    <motion.div
      className="absolute inset-0 z-20"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1, transition: effects }}
      exit={{ opacity: 0, transition: effects }}
    >
      {children}
    </motion.div>
  )
}

/** What shows of a wide screen's card when it looks `by` px shorter than it is: all of it but its foot. */
const clipped = (by: number) => `inset(0 0 ${Math.max(by, 0)}px 0 round 18px)`

/**
 * A wide screen's card, the stop finder's search or a sheet, in the place of the search box it opens from. It
 * grows a little from its top as it fades in, and shrinks back as it fades out, over the search box, which is
 * back at once. From one card to the next only its height springs. With reduced motion asked for, it only fades.
 *
 * When it changes height, its foot springs, as its top is held under the banners. What it says is clipped to the
 * height it looks, and its colour, corners and shadow are drawn by a box behind it of that height: a growing card
 * has its foot hidden, and a shrinking one has that box go on below it. `ref` is for `AnimatePresence`, which
 * takes a card that goes out of the column's flow.
 */
export function WideCard({ ref, children }: { ref?: Ref<HTMLDivElement>; children: ReactNode }) {
  const reduce = useReducedMotion()
  const box = useRef<HTMLDivElement>(null)
  const back = useRef<HTMLDivElement>(null)
  const foot = useMotionValue(0)
  const clip = useTransform(foot, clipped)
  const draw = useCallback((by: number) => {
    if (box.current) box.current.style.clipPath = clipped(by)
    if (back.current) back.current.style.bottom = `${by}px`
  }, [])
  useHeightSpring(box, foot, draw)
  const [shown, hidden, transition] = reduce
    ? [{ opacity: 1 }, { opacity: 0 }, effects]
    : [{ opacity: 1, scale: 1 }, { opacity: 0, scale: 0.97 }, { default: spatial, opacity: effects }]
  return (
    <motion.div
      ref={ref}
      className="pointer-events-auto relative flex min-h-0 origin-top flex-col"
      initial={hidden}
      animate={{ ...shown, transition }}
      exit={{ ...hidden, transition }}
    >
      <motion.div
        ref={back}
        aria-hidden
        style={{ bottom: foot }}
        className="absolute inset-x-0 top-0 rounded-[18px] bg-surface shadow-sheet"
      />
      <motion.div ref={box} style={{ clipPath: clip }} className="relative flex min-h-0 flex-col">
        {children}
      </motion.div>
    </motion.div>
  )
}
