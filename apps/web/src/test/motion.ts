// Motion for tests. The sheets' animations are off, so a sheet that opens or closes is there or gone a frame
// later. The pins' glides, which the tests follow frame by frame, still play.
import { createElement } from 'react'
import type { ComponentProps } from 'react'
import { vi } from 'vitest'

vi.mock('motion/react', async (original) => {
  const motion = await original<typeof import('motion/react')>()
  return {
    ...motion,
    AnimatePresence: (props: ComponentProps<typeof motion.AnimatePresence>) =>
      createElement(motion.MotionConfig, { skipAnimations: true }, createElement(motion.AnimatePresence, props)),
  }
})

// jsdom lays nothing out, so no sheet changes height.
globalThis.ResizeObserver = class {
  observe() {}
  unobserve() {}
  disconnect() {}
}
