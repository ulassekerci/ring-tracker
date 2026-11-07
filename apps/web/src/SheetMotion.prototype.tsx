// PROTOTYPE, throwaway: sheets that spring and fade as they open and close.
import { animate, type MotionValue, motion, useMotionValue, useReducedMotion, useTransform } from 'motion/react'
import { type ReactNode, type Ref, type RefObject, useEffect, useRef } from 'react'

/** Whether sheets move as they open and close. The tests have today's, which are gone as soon as they close. */
export const sheetsMove = import.meta.env.MODE !== 'test'

/** `?slow=4` plays every animation 4 times slower, to judge its feel. */
export const slow = Number(new URLSearchParams(location.search).get('slow')) || 1

/** The strong ease-out, for a wide screen's card and a phone's stop finder. */
const out = [0.23, 1, 0.32, 1] as const

/**
 * How a phone's sheet comes up and goes back down, while the map moves as MapLibre has it: in 500 ms, on its own
 * gentle curve. On Material 3's default spatial spring: stiffness 700, damping ratio 0.9, which goes past the end
 * by too little to see. `?slow` stretches its time by making it softer.
 */
const move = { type: 'spring' as const, stiffness: 700 / slow ** 2, damping: (2 * 0.9 * Math.sqrt(700)) / slow }
/** Material 3's default effects spring, for what fades: stiffness 1600, damping ratio 1. */
const effects = { type: 'spring' as const, stiffness: 1600 / slow ** 2, damping: (2 * Math.sqrt(1600)) / slow }

/**
 * Springs a sheet's edge from where it was to where it is when what it says has it change height, as when a stop
 * with many buses gives way to one with none. `offset` is how much taller the sheet is than it looks, and `show`
 * draws it. A resize is seen after layout and before paint, so `show` draws the old height before the new one
 * shows: Motion would draw it a frame later, after one paint of the new height.
 */
function useHeightSpring(box: RefObject<HTMLDivElement | null>, offset: MotionValue<number>, show: (by: number) => void) {
  const reduce = useReducedMotion()
  useEffect(() => {
    if (reduce || !box.current) return
    let was: number | undefined
    const watch = new ResizeObserver(([entry]) => {
      const height = entry!.borderBoxSize[0]!.blockSize
      if (was !== undefined && height !== was) {
        const by = offset.get() + height - was
        offset.jump(by)
        show(by)
        animate(offset, 0, move)
      }
      was = height
    })
    watch.observe(box.current)
    return () => watch.disconnect()
    // `show` only draws on the elements refs hold, so a new one each render needn't start the watch again.
  }, [reduce, box, offset])
}

/**
 * A phone's stop or vehicle sheet, over the bottom of the map: it comes up from the bottom edge and goes back down
 * there. The map isn't made shorter, so nothing is uncovered behind the sheet as it moves.
 *
 * When it changes height, its top edge springs. The sheet is moved, not resized: a growing one starts lowered,
 * with its foot off the screen, and a shrinking one starts raised, over a strip of its colour that goes on below.
 */
export function PhoneSheet({ ref, children }: { ref: Ref<HTMLDivElement>; children: ReactNode }) {
  const reduce = useReducedMotion()
  const box = useRef<HTMLDivElement>(null)
  const top = useMotionValue(0)
  useHeightSpring(box, top, (by) => {
    if (box.current) box.current.style.transform = `translateY(${by}px)`
  })
  const [shown, hidden] = reduce
    ? [{ opacity: 1 }, { opacity: 0 }]
    : [{ transform: 'translateY(0%)' }, { transform: 'translateY(100%)' }]
  return (
    <motion.div
      ref={ref}
      className="absolute inset-x-0 bottom-0 z-20 flex max-h-[58%] flex-col"
      initial={hidden}
      animate={{ ...shown, transition: reduce ? { duration: 0.2 * slow } : move }}
      exit={{ ...hidden, transition: reduce ? { duration: 0.2 * slow } : move }}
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
 * A phone's stop finder, which covers the screen and brings up the keyboard at once. It only fades: a search box
 * that moves as it takes focus has the phone scroll after it.
 */
export function PhoneFinder({ children }: { children: ReactNode }) {
  return (
    <motion.div
      className="absolute inset-0 z-20"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1, transition: { duration: 0.15 * slow, ease: out } }}
      exit={{ opacity: 0, transition: { duration: 0.15 * slow, ease: out } }}
    >
      {children}
    </motion.div>
  )
}

/** What shows of a wide screen's card when it looks `by` px shorter than it is: all of it but its foot. */
const clipped = (by: number) => `inset(0 0 ${Math.max(by, 0)}px 0 round 18px)`

/**
 * A wide screen's card, in the place of the search box it opens from: it grows a little from its top as it fades
 * in, and shrinks back as it fades out, over the search box that comes back. It grows on the phone's sheet's
 * spring, and fades on Material 3's quicker one for fades, so it never looks washed out as it settles.
 *
 * When it changes height, its foot springs, as its top is held under the banners. What it says is clipped to
 * the height it looks, and its colour, corners and shadow are drawn by a box behind it, of that height: a growing
 * card has its foot hidden and a shrinking one has that box go on below it.
 */
export function WideCard({ ref, children }: { ref?: Ref<HTMLDivElement>; children: ReactNode }) {
  const reduce = useReducedMotion()
  const box = useRef<HTMLDivElement>(null)
  const back = useRef<HTMLDivElement>(null)
  const foot = useMotionValue(0)
  const clip = useTransform(foot, clipped)
  useHeightSpring(box, foot, (by) => {
    if (box.current) box.current.style.clipPath = clipped(by)
    if (back.current) back.current.style.bottom = `${by}px`
  })
  const [shown, hidden] = reduce
    ? [{ opacity: 1 }, { opacity: 0 }]
    : [
        { opacity: 1, scale: 1 },
        { opacity: 0, scale: 0.97 },
      ]
  const transition = reduce ? effects : { default: move, opacity: effects }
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
