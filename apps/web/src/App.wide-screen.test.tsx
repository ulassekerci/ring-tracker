import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { App } from './App.tsx'
import { liveAnswer, liveWith, pathOf } from './test/backend.ts'
import { routeData } from './test/route-data.ts'
import { screenWidth } from './test/screen.ts'

vi.mock('react-map-gl/maplibre', () => import('./test/map-stand-in.tsx'))

beforeEach(() => {
  // A new entry at the end of the tab's history, so that a test can count the entries the page adds.
  history.pushState(null, '')
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: unknown) =>
      pathOf(url) === '/live' ? liveAnswer(liveWith(), new Date()) : Response.json(routeData),
    ),
  )
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  localStorage.clear()
})

/** The page, loaded, with its stop finder's search opened. */
async function finder() {
  const user = userEvent.setup()
  render(<App />)
  await user.click(await screen.findByRole('button', { name: 'Which stop are you at?' }))
  return { user }
}

/** The sign of the stop with this name, as long as the map is there to tap. */
const sign = (name: string) => within(screen.getByTestId('map')).queryByRole('button', { name })

test("on a wide screen the stop finder's search leaves the map there to tap, and a sign opens its stop's sheet", async () => {
  screenWidth(1440)
  const { user } = await finder()
  expect(screen.getByRole('searchbox', { name: 'Stop name' })).toBeDefined()

  const dogu = sign('Doğu Yurtlar')
  expect(dogu).not.toBeNull()
  await user.click(dogu!)

  expect(screen.getByRole('heading', { name: 'Doğu Yurtlar' })).toBeDefined()
  expect(screen.queryByRole('searchbox')).toBeNull()
})

test("on a phone the stop finder's search covers the map", async () => {
  await finder()

  expect(sign('Doğu Yurtlar')).toBeNull()
})
