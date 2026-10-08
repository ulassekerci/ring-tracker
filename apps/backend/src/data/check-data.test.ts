import { execFile } from 'node:child_process'
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, test } from 'vitest'

const repoRoot = join(import.meta.dirname, '../../../..')

/** Runs `pnpm check-data` at the repo root, as the user does. */
function checkData(...args: string[]): Promise<{ code: number; stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    execFile('pnpm', ['--silent', 'check-data', ...args], { cwd: repoRoot }, (error, stdout, stderr) => {
      resolve({ code: error ? Number(error.code) : 0, stdout, stderr })
    })
  })
}

let dir: string | undefined

afterEach(() => {
  if (dir) rmSync(dir, { recursive: true })
  dir = undefined
})

test('pnpm check-data passes on the files as committed', async () => {
  const { code, stdout, stderr } = await checkData()

  expect(stderr).toBe('')
  expect(stdout).toBe('data/ loads: 6 lines, 36 stops and 12 vehicles.\n')
  expect(code).toBe(0)
})

test('on a file it rejects, it prints what is wrong and exits with 1', async () => {
  dir = mkdtempSync(join(tmpdir(), 'ring-data-'))
  cpSync(join(repoRoot, 'data'), dir, { recursive: true })
  const schedule = JSON.parse(readFileSync(join(dir, 'schedule.json'), 'utf8'))
  schedule.temporary[1].end = '2026-07-01'
  writeFileSync(join(dir, 'schedule.json'), JSON.stringify(schedule))

  const { code, stdout, stderr } = await checkData(dir)

  expect(stdout).toBe('')
  expect(stderr).toBe(
    'schedule.json: temporary entries "June 2026" (2026-06-20 to 2026-07-01) and "July 2026" (2026-07-01 to 2026-07-12) overlap\n',
  )
  expect(code).toBe(1)
})

test("it rejects a line whose stops can't be placed in order along its path", async () => {
  dir = mkdtempSync(join(tmpdir(), 'ring-data-'))
  cpSync(join(repoRoot, 'data'), dir, { recursive: true })
  const stops = JSON.parse(readFileSync(join(dir, 'stops.json'), 'utf8'))
  // Over 1 km north of every path.
  stops.ydyo.lat += 0.01
  writeFileSync(join(dir, 'stops.json'), JSON.stringify(stops))

  const { code, stdout, stderr } = await checkData(dir)

  expect(stdout).toBe('')
  expect(stderr).toBe(
    `lines.json: line "yellow-red": its stops can't be placed in order along its path, which doesn't pass "ydyo" after "mimarlik"\n`,
  )
  expect(code).toBe(1)
})
