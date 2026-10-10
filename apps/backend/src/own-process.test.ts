import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, test } from 'vitest'
import { inOwnProcess } from './own-process.ts'

let dir: string

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'ring-own-process-'))
})

afterEach(() => {
  rmSync(dir, { recursive: true })
})

/** A script in the test's folder, by what it does. */
function script(does: string): string {
  const file = join(dir, 'script.mjs')
  writeFileSync(file, does)
  return file
}

test('it runs a command as its own process, with the environment of the one that starts it, and says nothing went wrong', async () => {
  const noted = join(dir, 'noted.json')
  const notes = script(`
    import { writeFileSync } from 'node:fs'
    const [file, ...rest] = process.argv.slice(2)
    writeFileSync(file, JSON.stringify({ pid: process.pid, rest, given: process.env.RING_TEST_GIVEN }))`)
  process.env.RING_TEST_GIVEN = 'as the backend has it'

  try {
    expect(await inOwnProcess(process.execPath, [notes, noted, '2026-03-10'])).toBeNull()
  } finally {
    delete process.env.RING_TEST_GIVEN
  }

  const { pid, rest, given } = JSON.parse(readFileSync(noted, 'utf8'))
  expect(pid).not.toBe(process.pid)
  expect(rest).toEqual(['2026-03-10'])
  expect(given).toBe('as the backend has it')
})

test('a process that crashes doesn’t reach the one that started it, which is told how it ended', async () => {
  expect(await inOwnProcess(process.execPath, [script('process.exit(3)')])).toBe('it exited with code 3')
  expect(await inOwnProcess(process.execPath, [script("process.kill(process.pid, 'SIGKILL')")])).toBe(
    'it was ended by SIGKILL',
  )
})

test('a command that can’t be started doesn’t reach the one that asked either', async () => {
  expect(await inOwnProcess(join(dir, 'no-such-command'), [])).toMatch(/^it couldn't be started: .*ENOENT/)
  // Node refuses this one before it starts anything.
  expect(await inOwnProcess(process.execPath, ['\0'])).toMatch(/^it couldn't be started: .*null bytes/)
})
