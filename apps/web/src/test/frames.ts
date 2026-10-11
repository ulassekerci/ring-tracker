// Animation frames for tests. framer-motion keeps the `requestAnimationFrame` it finds when it is loaded, which
// a test's fake timers can't replace afterwards. This one runs on `setTimeout`, so frames follow whichever
// timers the test has.
import { afterEach } from 'vitest'

/** A frame's length, in ms. */
const frameLength = 16

/** The frames that are waiting to run. */
const waiting = new Map<number, FrameRequestCallback>()
let last = 0

function run(frame: number) {
  const callback = waiting.get(frame)
  waiting.delete(frame)
  callback?.(performance.now())
}

globalThis.requestAnimationFrame = (callback) => {
  const frame = ++last
  waiting.set(frame, callback)
  setTimeout(() => run(frame), frameLength)
  return frame
}
globalThis.cancelAnimationFrame = (frame) => void waiting.delete(frame)

// A frame whose timer went with a test's fake timers runs here. Until its frame has run, framer-motion asks
// for no other, and nothing would move in the tests after.
afterEach(() => {
  for (const frame of [...waiting.keys()]) run(frame)
})
