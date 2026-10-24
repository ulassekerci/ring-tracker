import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { App } from './App.tsx'
import { liveAnswer, liveWith, pathOf } from './test/backend.ts'
import { shown, zoomTo } from './test/map-stand-in.tsx'
import type { Asked } from './test/map-stand-in.tsx'
import { routeData } from './test/route-data.ts'

vi.mock('react-map-gl/maplibre', () => import('./test/map-stand-in.tsx'))

/** The route data the backend answers with. */
let data = routeData

beforeEach(() => {
  // A new entry at the end of the tab's history, so that a test can count the entries the page adds.
  history.pushState(null, '')
  data = routeData
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: unknown) =>
      pathOf(url) === '/live' ? liveAnswer(liveWith(), new Date()) : Response.json(data),
    ),
  )
  zoomTo(14)
  shown.asked = []
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  localStorage.clear()
})

/** The page, loaded. */
async function page() {
  const user = userEvent.setup()
  render(<App />)
  await screen.findByRole('button', { name: 'Which stop are you at?' })
  return { user }
}

/** The sign of the stop with this name. */
const sign = (name: string) => within(screen.getByTestId('map')).getByRole('button', { name })

/** The moves the map was asked for. */
const moves = () => shown.asked.filter((asked): asked is Exclude<Asked, 'resize'> => asked !== 'resize')

// İsa Demiray and İsa Demiray Karşısı, across the road from each other, are 34 m apart: 48 px at zoom 16.4.

test('a stop whose closest stop is under 48 px away is zoomed in on until it is 48 px away', async () => {
  const { user } = await page()

  await user.click(sign('İsa Demiray'))

  expect(moves()).toHaveLength(1)
  expect(moves()[0]!.center).toEqual([32.7777, 39.8875])
  expect(moves()[0]!.zoom).toBeCloseTo(16.4, 1)
})

test('a stop whose closest stop is 48 px or more away is only centred', async () => {
  const { user } = await page()

  await user.click(sign('Doğu Yurtlar'))

  expect(moves()).toHaveLength(1)
  expect(moves()[0]!.center).toEqual([32.7906, 39.8893])
  expect(moves()[0]!.zoom).toBeUndefined()
})

test('a map zoomed in further than that is only centred, and is never zoomed out', async () => {
  const { user } = await page()
  zoomTo(17)

  await user.click(sign('İsa Demiray'))

  expect(moves()).toHaveLength(1)
  expect(moves()[0]!.zoom).toBeUndefined()
})

test('the map zooms in no further than its own most, 18, however close the closest stop is', async () => {
  // İsa Demiray Karşısı 8 m from İsa Demiray, as Gıda Mühendisliği's two stops are.
  const isaInbound = { name: 'İsa Demiray Karşısı', lat: 39.8875, lng: 32.77779 }
  data = { ...routeData, stops: { ...routeData.stops, isaInbound } }
  const { user } = await page()

  await user.click(sign('İsa Demiray'))

  expect(moves()[0]!.zoom).toBe(18)
})

test('a stop picked in the stop finder is zoomed in on too', async () => {
  const { user } = await page()

  await user.click(screen.getByRole('button', { name: 'Which stop are you at?' }))
  await user.click(screen.getByRole('button', { name: 'İsa Demiray' }))

  expect(moves()).toHaveLength(1)
  expect(moves()[0]!.zoom).toBeCloseTo(16.4, 1)
})

test('the stop sheet the page reopens is zoomed in on too', async () => {
  const { user } = await page()
  await user.click(sign('İsa Demiray'))
  cleanup()
  history.pushState(null, '')
  zoomTo(14)
  shown.asked = []

  render(<App />)

  await screen.findByRole('heading', { name: 'İsa Demiray' })
  expect(moves()).toHaveLength(1)
  expect(moves()[0]!.zoom).toBeCloseTo(16.4, 1)
})

test('closing the sheet leaves the map where it is', async () => {
  const { user } = await page()
  await user.click(sign('İsa Demiray'))
  shown.asked = []

  await user.click(screen.getByRole('button', { name: 'Close' }))

  await waitFor(() => expect(screen.queryByRole('heading', { name: 'İsa Demiray' })).toBeNull())
  expect(shown.asked).toEqual([])
})

test("the map learns its size again before it moves, so a phone's stop is centred clear of the sheet that just opened", async () => {
  const { user } = await page()

  await user.click(sign('Doğu Yurtlar'))

  expect(shown.asked.map((asked) => (asked === 'resize' ? asked : 'move'))).toEqual(['resize', 'move'])
})
