// PROTOTYPE, throwaway: sheets that spring and fade as they open and close.
import { animate, motion, useMotionValue, useReducedMotion } from 'motion/react'
import { type ReactNode, type Ref, useEffect, useRef } from 'react'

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

/**
 * A phone's stop or vehicle sheet, over the bottom of the map: it comes up from the bottom edge and goes back down
 * there. The map isn't made shorter, so nothing is uncovered behind the sheet as it moves.
 *
 * When what it says has it change height, as when a stop with many buses gives way to one with none, its top edge
 * springs from where it was to where it is, on the same spring. The sheet is moved, not resized: a growing one
 * starts lowered, with its foot off the screen, and a shrinking one starts raised, over a strip of its colour that
 * goes on below it.
 */
export function PhoneSheet({ ref, children }: { ref: Ref<HTMLDivElement>; children: ReactNode }) {
  const reduce = useReducedMotion()
  const box = useRef<HTMLDivElement>(null)
  const top = useMotionValue(0)
  useEffect(() => {
    if (reduce || !box.current) return
    let was: number | undefined
    // A resize is seen after layout and before paint, so the sheet is moved back before its new height shows. It
    // is moved here and now: Motion would move it a frame later, after one paint of the new height.
    const watch = new ResizeObserver(([entry]) => {
      const height = entry!.borderBoxSize[0]!.blockSize
      if (was !== undefined && height !== was && box.current) {
        const y = top.get() + height - was
        top.jump(y)
        box.current.style.transform = `translateY(${y}px)`
        animate(top, 0, move)
      }
      was = height
    })
    watch.observe(box.current)
    return () => watch.disconnect()
  }, [reduce, top])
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

/**
 * A wide screen's card, in the place of the search box it opens from: it grows a little from its top as it fades
 * in, and shrinks back as it fades out, over the search box that comes back.
 */
export function WideCard({ ref, children }: { ref?: Ref<HTMLDivElement>; children: ReactNode }) {
  const reduce = useReducedMotion()
  const [shown, hidden] = reduce
    ? [{ opacity: 1 }, { opacity: 0 }]
    : [
        { opacity: 1, transform: 'scale(1)' },
        { opacity: 0, transform: 'scale(0.97)' },
      ]
  return (
    <motion.div
      ref={ref}
      className="pointer-events-auto flex min-h-0 origin-top flex-col"
      initial={hidden}
      animate={{ ...shown, transition: { duration: 0.2 * slow, ease: out } }}
      exit={{ ...hidden, transition: { duration: 0.2 * slow, ease: out } }}
    >
      {children}
    </motion.div>
  )
}
