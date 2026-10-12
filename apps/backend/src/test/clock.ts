import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { onTestFinished } from 'vitest'

/**
 * The environment of a process whose clock shows this time on campus when it starts, `YYYY-MM-DD HH:MM:SS`, as
 * does the clock of a process it starts.
 */
export function clockAt(clock: string): NodeJS.ProcessEnv {
  const dir = mkdtempSync(join(tmpdir(), 'ring-clock-'))
  onTestFinished(() => rmSync(dir, { recursive: true }))
  const setsTheClock = join(dir, 'clock.mjs')
  writeFileSync(
    setsTheClock,
    `const Real = Date
     const ahead = Real.parse(process.env.RING_TEST_CLOCK) - Real.now()
     globalThis.Date = class extends Real {
       constructor(...given) {
         if (given.length === 0) super(Real.now() + ahead)
         else super(...given)
       }
       static now() {
         return Real.now() + ahead
       }
     }`,
  )
  return {
    NODE_OPTIONS: `--import=${pathToFileURL(setsTheClock)}`,
    RING_TEST_CLOCK: `${clock.replace(' ', 'T')}+03:00`,
  }
}
