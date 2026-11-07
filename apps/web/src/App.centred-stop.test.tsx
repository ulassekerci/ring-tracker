import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { App } from './App.tsx'
import { liveAnswer, liveWith, pathOf } from './test/backend.ts'
import { shown, zoomTo } from './test/map-stand-in.tsx'
import type { Asked } from './test/map-stand-in.tsx'
import { routeData } from './test/route-data.ts'
import { screenWidth } from './test/screen.ts'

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
  shown.drawn = undefined
  shown.width = 375
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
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

/** A move that centres the map on a stop at the zoom it is at, clear of nothing over it. */
const centredOn = (center: [lng: number, lat: number]) => ({ center, padding: { top: 0, right: 0, bottom: 0, left: 0 } })

/** The moves to a centre the map was asked for. */
const moves = () => shown.asked.filter((asked): asked is Extract<Asked, { center: unknown }> => 'center' in asked)

// İsa Demiray and İsa Demiray Karşısı, across the road from each other, are 34 m apart: 48 px at zoom 16.4.

test('a tapped stop whose closest stop is under 48 px away is centred and zoomed in on until it is 48 px away', async () => {
  const { user } = await page()

  await user.click(sign('İsa Demiray'))

  expect(moves()).toHaveLength(1)
  expect(moves()[0]!.center).toEqual([32.7777, 39.8875])
  expect(moves()[0]!.zoom).toBeCloseTo(16.4, 1)
})

test("a tapped stop already 48 px clear of the sheet and the map's edge doesn't move the map", async () => {
  const { user } = await page()

  await user.click(sign('Doğu Yurtlar'))

  expect(shown.asked).toEqual([])
})

test("a map zoomed in further than that isn't zoomed out, and the stop is only kept clear", async () => {
  const { user } = await page()
  zoomTo(17)

  await user.click(sign('İsa Demiray'))

  expect(shown.asked).toEqual([])
})

test('the map zooms in no further than its own most, 18, however close the closest stop is', async () => {
  // İsa Demiray Karşısı 8 m from İsa Demiray, as Gıda Mühendisliği's two stops are.
  const isaInbound = { name: 'İsa Demiray Karşısı', lat: 39.8875, lng: 32.77779 }
  data = { ...routeData, stops: { ...routeData.stops, isaInbound } }
  const { user } = await page()

  await user.click(sign('İsa Demiray'))

  expect(moves()[0]!.zoom).toBe(18)
})

test("a tapped stop under 48 px from the map's edge moves the map until it is 48 px clear", async () => {
  const { user } = await page()
  shown.drawn = { x: 360, y: 20 }

  await user.click(sign('Doğu Yurtlar'))

  expect(shown.asked).toEqual([{ by: [33, -28] }])
})

test("a phone's tapped stop under 48 px from the sheet moves the map until it is 48 px clear of it", async () => {
  // The sheet that opens is 400 px tall, of the map's 812.
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(400)
  const { user } = await page()
  shown.drawn = { x: 180, y: 600 }

  await user.click(sign('Doğu Yurtlar'))

  expect(shown.asked).toEqual([{ by: [0, 236] }])
})

test("a wide screen's tapped stop under 48 px from the column moves the map until it is 48 px clear of all of it", async () => {
  screenWidth(1440)
  shown.width = 1440
  const { user } = await page()
  // Under the column, however short its card is: the column takes 390 px from the left edge.
  shown.drawn = { x: 300, y: 700 }

  await user.click(sign('Doğu Yurtlar'))

  expect(shown.asked).toEqual([{ by: [-138, 0] }])
})

test("a stop chosen from the stop finder is centred at the map's zoom, also with a stop under 48 px away", async () => {
  const { user } = await page()

  await user.click(screen.getByRole('button', { name: 'Which stop are you at?' }))
  await user.click(screen.getByRole('button', { name: 'İsa Demiray' }))

  expect(shown.asked).toEqual([centredOn([32.7777, 39.8875])])
})

test("a phone's stop chosen from the stop finder is centred in what the sheet leaves of the map", async () => {
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(400)
  const { user } = await page()

  await user.click(screen.getByRole('button', { name: 'Which stop are you at?' }))
  await user.click(screen.getByRole('button', { name: 'Doğu Yurtlar' }))

  expect(moves()[0]!.padding).toEqual({ top: 0, right: 0, bottom: 400, left: 0 })
})

test("a stop sheet brought back by a reload is centred at the map's zoom, though its stop was tapped", async () => {
  const { user } = await page()
  await user.click(sign('İsa Demiray'))
  cleanup()
  shown.asked = []

  // The tab's history entry still holds the sheet.
  render(<App />)

  await screen.findByRole('heading', { name: 'İsa Demiray' })
  expect(shown.asked).toEqual([centredOn([32.7777, 39.8875])])
})

test('closing the sheet leaves the map where it is', async () => {
  const { user } = await page()
  await user.click(sign('İsa Demiray'))
  shown.asked = []

  await user.click(screen.getByRole('button', { name: 'Close' }))

  await waitFor(() => expect(screen.queryByRole('heading', { name: 'İsa Demiray' })).toBeNull())
  expect(shown.asked).toEqual([])
})

test('a stop tapped, closed and then chosen from the stop finder is centred, not treated as tapped', async () => {
  const { user } = await page()
  await user.click(sign('İsa Demiray'))
  await user.click(screen.getByRole('button', { name: 'Close' }))
  await screen.findByRole('button', { name: 'Which stop are you at?' })
  zoomTo(14)
  shown.asked = []

  await user.click(screen.getByRole('button', { name: 'Which stop are you at?' }))
  await user.click(screen.getByRole('button', { name: 'İsa Demiray' }))

  expect(shown.asked).toEqual([centredOn([32.7777, 39.8875])])
})

test("tapping the selected stop's sign again leaves no tap behind for the map's next move", async () => {
  const { user } = await page()
  await user.click(sign('Doğu Yurtlar'))
  await user.click(sign('Doğu Yurtlar'))
  shown.drawn = { x: 300, y: 700 }
  shown.width = 1440

  // The column now covers the stop, and the map moves again for it.
  act(() => screenWidth(1440))

  expect(shown.asked).toEqual([{ center: [32.7906, 39.8893], padding: { top: 0, right: 0, bottom: 0, left: 390 } }])
})
