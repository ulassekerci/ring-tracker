import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { App } from './App.tsx'
import { liveAnswer, liveWith, pathOf } from './test/backend.ts'
import { routeData } from './test/route-data.ts'

vi.mock('react-map-gl/maplibre', () => import('./test/map-stand-in.tsx'))

/** What the backend answers the page at a path. One that throws is a backend the page can't reach. */
let answer: (path: string) => Response

/** A backend with the route data, and no vehicle to show. */
const up = (data = routeData) => (path: string) =>
  path === '/live' ? liveAnswer(liveWith(), new Date()) : Response.json(data)

const down = () => {
  throw new TypeError('Failed to fetch')
}

beforeEach(() => {
  // A new entry at the end of the tab's history, so that a test can count the entries the page adds.
  history.pushState(null, '')
  answer = up()
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: unknown) => answer(pathOf(url))),
  )
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  localStorage.clear()
})

/** The asks for the route data so far. */
const asked = () => vi.mocked(fetch).mock.calls.filter(([url]) => pathOf(url) === '/network')

/** The stop finder's pill, if it is on the map. */
const pill = () => screen.queryByRole('button', { name: 'Which stop are you at?' })

/** The pill, once the page offers it. */
const offered = () => screen.findByRole('button', { name: 'Which stop are you at?' })

/** The stop signs on the map. */
const signs = () => within(screen.getByTestId('map')).queryAllByRole('button')

test('the page asks the backend for the route data once, and then offers the stop finder', async () => {
  render(<App />)

  await offered()
  expect(asked()).toHaveLength(1)
})

/** The page, loaded, with its stop finder opened. */
async function finder() {
  const user = userEvent.setup()
  render(<App />)
  await user.click(await offered())
  return { user, search: screen.getByRole('searchbox', { name: 'Stop name' }) }
}

const found = () => screen.queryAllByRole('listitem').map((result) => result.textContent)

test('the stop finder lists every stop by name, and typing narrows the list whatever the Turkish letters', async () => {
  const { user, search } = await finder()

  expect(document.activeElement).toBe(search)
  expect(found()).toEqual(['A2 Metro Çıkışı', 'Doğu Yurtlar', 'İsa Demiray', 'İsa Demiray Karşısı'])

  await user.type(search, 'isa')
  expect(found()).toEqual(['İsa Demiray', 'İsa Demiray Karşısı'])

  await user.clear(search)
  await user.type(search, 'dogu')
  expect(found()).toEqual(['Doğu Yurtlar'])

  // A rider with a Turkish keyboard, typing in capitals or with a space after.
  await user.clear(search)
  await user.type(search, 'ÇIKIŞ ')
  expect(found()).toEqual(['A2 Metro Çıkışı'])

  await user.clear(search)
  await user.type(search, 'KARSISI')
  expect(found()).toEqual(['İsa Demiray Karşısı'])
})

test('the stop finder says so when no stop matches', async () => {
  const { user, search } = await finder()

  await user.type(search, 'kizilay')

  expect(found()).toEqual([])
  expect(screen.getByText('No stop matches.')).toBeDefined()
})

test("a stop finder result opens that stop's sheet, which has the stop's name", async () => {
  const { user } = await finder()

  await user.click(screen.getByRole('button', { name: 'Doğu Yurtlar' }))

  expect(screen.getByRole('heading', { name: 'Doğu Yurtlar' })).toBeDefined()
  expect(screen.queryByRole('searchbox')).toBeNull()
  // The stop finder is only offered while no sheet is open.
  expect(pill()).toBeNull()
})

/** The page, loaded. */
async function page() {
  const user = userEvent.setup()
  render(<App />)
  await offered()
  return { user }
}

const sign = (name: string) => within(screen.getByTestId('map')).getByRole('button', { name })

test('the map has a sign for every stop', async () => {
  await page()

  const names = signs().map((each) => each.getAttribute('aria-label'))
  expect(names.sort()).toEqual([
    'A2 Metro Çıkışı',
    'Doğu Yurtlar',
    'İsa Demiray',
    'İsa Demiray Karşısı',
  ])
})

test("a stop's sign opens that stop's sheet, and marks the stop as the selected one", async () => {
  const { user } = await page()

  await user.click(sign('İsa Demiray'))

  expect(screen.getByRole('heading', { name: 'İsa Demiray' })).toBeDefined()
  expect(pill()).toBeNull()
  expect(sign('İsa Demiray').getAttribute('aria-current')).toBe('true')
  expect(sign('İsa Demiray Karşısı').getAttribute('aria-current')).toBeNull()
})

const heading = (name: string) => screen.queryByRole('heading', { name })

const closed = () => waitFor(() => expect(pill()).not.toBeNull())

test('× closes a stop sheet, and so does Back', async () => {
  const { user } = await page()

  await user.click(sign('İsa Demiray'))
  await user.click(screen.getByRole('button', { name: 'Close' }))
  await closed()
  expect(heading('İsa Demiray')).toBeNull()
  expect(sign('İsa Demiray').getAttribute('aria-current')).toBeNull()

  await user.click(sign('Doğu Yurtlar'))
  history.back()
  await closed()
  expect(heading('Doğu Yurtlar')).toBeNull()
})

test("× closes the stop finder's search, and so does Back", async () => {
  const { user } = await page()

  await user.click(pill()!)
  await user.click(screen.getByRole('button', { name: 'Close' }))
  await closed()
  // The search fades out over the pill.
  await waitFor(() => expect(screen.queryByRole('searchbox')).toBeNull())

  await user.click(pill()!)
  history.back()
  await closed()
  await waitFor(() => expect(screen.queryByRole('searchbox')).toBeNull())
})

test('a sheet opened from the bare map adds one history entry, and going on to another stop adds none', async () => {
  const { user } = await page()
  const bare = history.length

  await user.click(sign('İsa Demiray'))
  expect(history.length).toBe(bare + 1)

  await user.click(sign('Doğu Yurtlar'))
  expect(heading('Doğu Yurtlar')).not.toBeNull()
  expect(heading('İsa Demiray')).toBeNull()
  expect(history.length).toBe(bare + 1)

  // So one Back from the second stop is the bare map.
  history.back()
  await closed()
  expect(heading('İsa Demiray')).toBeNull()
})

test("the stop finder's search adds the one history entry, and the stop picked in it takes that entry over", async () => {
  const { user } = await page()
  const bare = history.length

  await user.click(pill()!)
  expect(history.length).toBe(bare + 1)

  await user.click(screen.getByRole('button', { name: 'Doğu Yurtlar' }))
  expect(history.length).toBe(bare + 1)

  history.back()
  await closed()
  expect(screen.queryByRole('searchbox')).toBeNull()
})

test('× goes back in history, so Forward opens the sheet again', async () => {
  const { user } = await page()
  const bare = history.length

  await user.click(sign('İsa Demiray'))
  await user.click(screen.getByRole('button', { name: 'Close' }))
  await closed()
  expect(history.length).toBe(bare + 1)

  history.forward()
  await waitFor(() => expect(heading('İsa Demiray')).not.toBeNull())
})

test('the page adds no history entry by loading, so Back from the bare map goes out of the site', async () => {
  const before = history.length

  await page()

  expect(history.length).toBe(before)
})

test('nothing about the open sheet is in the URL', async () => {
  const { user } = await page()
  const url = location.href

  await user.click(sign('İsa Demiray'))
  expect(location.href).toBe(url)

  await user.click(screen.getByRole('button', { name: 'Close' }))
  await closed()
  await user.click(pill()!)
  expect(location.href).toBe(url)
})

/** The site opened again later, in a tab with nothing of the page in its history. */
function openAgain() {
  cleanup()
  history.pushState(null, '')
  render(<App />)
}

test('the page comes back with the stop sheet it was left with, which closes on Back', async () => {
  const { user } = await page()
  await user.click(sign('İsa Demiray'))

  openAgain()
  const bare = history.length

  expect(await screen.findByRole('heading', { name: 'İsa Demiray' })).toBeDefined()
  expect(sign('İsa Demiray').getAttribute('aria-current')).toBe('true')
  expect(history.length).toBe(bare + 1)

  history.back()
  await closed()
  expect(heading('İsa Demiray')).toBeNull()
})

test('a closed stop sheet is forgotten', async () => {
  const { user } = await page()
  await user.click(sign('İsa Demiray'))
  await user.click(screen.getByRole('button', { name: 'Close' }))
  await closed()

  openAgain()

  await closed()
  expect(heading('İsa Demiray')).toBeNull()
  // A stop sheet closed with Back too, here one that came back.
  await user.click(sign('Doğu Yurtlar'))
  openAgain()
  await screen.findByRole('heading', { name: 'Doğu Yurtlar' })
  history.back()
  await closed()

  openAgain()

  await closed()
  expect(heading('Doğu Yurtlar')).toBeNull()
})

test("the stop finder's search doesn't come back", async () => {
  const { user } = await page()
  await user.click(pill()!)

  openAgain()

  await closed()
  expect(screen.queryByRole('searchbox')).toBeNull()
})

test('a stop sheet whose stop is gone from the route data stays closed, and adds no history entry', async () => {
  const { user } = await page()
  await user.click(sign('İsa Demiray'))
  const { isaOutbound: _, ...stops } = routeData.stops
  answer = up({ ...routeData, stops })

  openAgain()
  const bare = history.length

  await closed()
  expect(heading('İsa Demiray')).toBeNull()
  expect(history.length).toBe(bare)
})

test('reloaded with a stop sheet open, the page still has it open and adds no history entry', async () => {
  const { user } = await page()
  await user.click(sign('İsa Demiray'))
  const entries = history.length

  // A reload keeps the tab's history, and what its entries hold.
  cleanup()
  render(<App />)

  expect(await screen.findByRole('heading', { name: 'İsa Demiray' })).toBeDefined()
  expect(history.length).toBe(entries)
  history.back()
  await closed()
})

test('opened while the backend is down, the page says "No connection" on a map with no stop signs', async () => {
  answer = down

  render(<App />)

  // No time comes with it: there is no last answer to give the time of.
  expect(await screen.findByText('No connection')).toBeDefined()
  expect(signs()).toEqual([])
  expect(pill()).toBeNull()
})

test("an error page in the backend's place is no connection too", async () => {
  answer = () => new Response('<html><body>502 Bad Gateway</body></html>', { status: 502 })

  render(<App />)

  expect(await screen.findByText('No connection')).toBeDefined()
  expect(signs()).toEqual([])
})

test('the page asks again every 3 s until the backend answers, and then has its stops and no banner', async () => {
  vi.useFakeTimers()
  const after = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))
  answer = down

  render(<App />)
  await after(0)
  expect(screen.queryByText('No connection')).not.toBeNull()
  expect(asked()).toHaveLength(1)

  await after(2_900)
  expect(asked()).toHaveLength(1)
  await after(100)
  expect(asked()).toHaveLength(2)
  expect(screen.queryByText('No connection')).not.toBeNull()

  answer = up()
  await after(3_000)
  expect(asked()).toHaveLength(3)
  expect(screen.queryByText('No connection')).toBeNull()
  expect(signs()).toHaveLength(4)
  expect(pill()).not.toBeNull()

  // The route data is fetched once per load.
  await after(60_000)
  expect(asked()).toHaveLength(3)
})

test('a stop sheet the page was left with comes back once the backend answers', async () => {
  const { user } = await page()
  await user.click(sign('İsa Demiray'))
  vi.useFakeTimers()
  answer = down

  openAgain()
  await act(() => vi.advanceTimersByTimeAsync(0))
  expect(heading('İsa Demiray')).toBeNull()

  answer = up()
  await act(() => vi.advanceTimersByTimeAsync(3_000))
  expect(heading('İsa Demiray')).not.toBeNull()
})
