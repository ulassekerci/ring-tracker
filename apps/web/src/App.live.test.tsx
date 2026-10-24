import type { LiveResponse } from '@ring/types'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { Settings } from 'luxon'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { App } from './App.tsx'
import { liveAnswer, liveWith, pathOf, vehicle } from './test/backend.ts'
import { routeData } from './test/route-data.ts'

vi.mock('react-map-gl/maplibre', () => import('./test/map-stand-in.tsx'))

/** The backend's clock when a test starts: 16:52:00 on campus. */
const backendStartsAt = Date.parse('2026-10-09T13:52:00Z')

/** The phone's clock when the test started. It is what the backend's clock is counted on from. */
let phoneStartedAt: number

const backendTime = () => new Date(backendStartsAt + Date.now() - phoneStartedAt)

/** What the backend holds as the live response. */
let live: LiveResponse

/**
 * What the backend answers an ask for the live response. One that throws is a backend the page can't reach.
 * `abandoned` is the page's word that it no longer waits, as it gives it to `fetch`.
 */
let answerLive: (abandoned?: AbortSignal | null) => Response | Promise<Response>

/** What the backend answers an ask for the route data. */
let answerRouteData: () => Response

const up = () => liveAnswer(live, backendTime())

const down = () => {
  throw new TypeError('Failed to fetch')
}

/** The headers of an answer that is no live response, with the backend's time as every answer has it. */
const dated = () => ({ Date: backendTime().toUTCString() })

beforeEach(() => {
  history.pushState(null, '')
  phoneStartedAt = Date.now()
  live = liveWith()
  answerLive = up
  answerRouteData = () => Response.json(routeData)
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: unknown, init?: RequestInit) =>
      pathOf(url) === '/live' ? answerLive(init?.signal) : answerRouteData(),
    ),
  )
})

/**
 * Puts the phone's clock in the test's hands. It starts hours off the backend's, as a phone's clock can be.
 */
function ownClock() {
  vi.useFakeTimers({ now: Date.parse('2026-10-09T03:07:41Z') })
  phoneStartedAt = Date.now()
}

/** Lets `ms` pass on the phone, and on the backend with it. */
const after = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))

/** The page's asks for the live response so far. */
const asks = () => vi.mocked(fetch).mock.calls.filter(([url]) => pathOf(url) === '/live')

/**
 * A backend whose answers take `ms` to arrive. An ask the page abandons before that gets none, as `fetch` has
 * it.
 */
const slow = (ms: number) => (abandoned?: AbortSignal | null) => {
  const answer = up()
  return new Promise<Response>((resolve, reject) => {
    const arriving = setTimeout(() => resolve(answer), ms)
    abandoned?.addEventListener('abort', () => {
      clearTimeout(arriving)
      reject(abandoned.reason)
    })
  })
}

/** Of each ask for the live response so far, whether the page has abandoned it. */
const abandoned = () => asks().map(([, init]) => (init as RequestInit | undefined)?.signal?.aborted ?? false)

/** Hides the page, as a locked phone or another tab does, or shows it again. */
function show(visible: boolean) {
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue(visible ? 'visible' : 'hidden')
  act(() => void document.dispatchEvent(new Event('visibilitychange')))
}

/** The language the machine the tests run on is set to. */
const ownLocale = Settings.defaultLocale

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  Settings.defaultLocale = ownLocale
  localStorage.clear()
})

/** The pins on the map. Until a vehicle is matched to a departure, every one is an unmatched vehicle's. */
const pins = () => screen.queryAllByRole('button', { name: /^Unknown Ring / })

/** Whether a pin shows grey, as what the page holds does once it has lost contact with the backend. */
const grey = (pin: HTMLElement) => pin.dataset.stale === 'true'

/** What the banners on the map read. */
const banners = () => screen.queryAllByRole('status').map((banner) => banner.textContent)

/** Where the map has a pin. */
const place = (pin: HTMLElement) => {
  const { lat, lng } = pin.parentElement!.dataset
  return { plate: pin.getAttribute('aria-label')!.replace('Unknown Ring ', ''), lat: Number(lat), lng: Number(lng) }
}

test('the page asks for the live response, and puts a pin on the latest fix of each vehicle in it', async () => {
  live = liveWith({ vehicles: [vehicle('06 DF 8063', 39.8912, 32.7841), vehicle('06 GE 5351', 39.9052, 32.7702)] })

  render(<App />)

  await screen.findByRole('button', { name: 'Unknown Ring 06 DF 8063' })
  expect(pins().map(place)).toEqual([
    { plate: '06 DF 8063', lat: 39.8912, lng: 32.7841 },
    { plate: '06 GE 5351', lat: 39.9052, lng: 32.7702 },
  ])
})

test("the page asks every 3 s, and a pin follows its vehicle's fixes", async () => {
  ownClock()
  live = liveWith({ vehicles: [vehicle('06 DF 8063', 39.8912, 32.7841)] })

  render(<App />)
  await after(0)
  expect(asks()).toHaveLength(1)
  expect(pins().map(place)).toEqual([{ plate: '06 DF 8063', lat: 39.8912, lng: 32.7841 }])

  live = liveWith({ vehicles: [vehicle('06 DF 8063', 39.892, 32.785)] })
  await after(2_900)
  expect(asks()).toHaveLength(1)
  await after(100)
  expect(asks()).toHaveLength(2)
  expect(pins().map(place)).toEqual([{ plate: '06 DF 8063', lat: 39.892, lng: 32.785 }])

  // A vehicle upstream no longer lists is in no answer, and its pin goes with it.
  live = liveWith()
  await after(3_000)
  expect(asks()).toHaveLength(3)
  expect(pins()).toEqual([])
})

test('the page keeps asking every 3 s through failures', async () => {
  ownClock()
  answerLive = down

  render(<App />)
  await after(0)
  await after(9_000)
  expect(asks()).toHaveLength(4)

  live = liveWith({ vehicles: [vehicle('06 DF 8063')] })
  answerLive = up
  await after(3_000)
  expect(asks()).toHaveLength(5)
  expect(pins()).toHaveLength(1)
})

test('the page stops asking while it is hidden, and asks at once when it comes back', async () => {
  ownClock()
  render(<App />)
  await after(0)
  expect(asks()).toHaveLength(1)

  show(false)
  await after(30_000)
  expect(asks()).toHaveLength(1)

  show(true)
  await after(0)
  expect(asks()).toHaveLength(2)
  await after(2_900)
  expect(asks()).toHaveLength(2)
  await after(100)
  expect(asks()).toHaveLength(3)
})

test("a page opened where it can't be seen asks once it shows", async () => {
  ownClock()
  show(false)

  render(<App />)
  await after(30_000)
  expect(asks()).toEqual([])

  show(true)
  await after(0)
  expect(asks()).toHaveLength(1)
})

test('an ask with no answer after 3 s is abandoned, and counts as no answer', async () => {
  ownClock()
  live = liveWith({ vehicles: [vehicle('06 DF 8063')] })
  answerLive = slow(4_000)

  render(<App />)
  await after(11_900)
  // So no ask is still waiting when the next one is made.
  expect(abandoned()).toEqual([true, true, true, false])
  expect(pins()).toEqual([])

  // An answer that takes just under 3 s is one.
  answerLive = slow(2_900)
  await after(100)
  expect(pins()).toEqual([])
  await after(2_900)
  expect(pins()).toHaveLength(1)
})

test('an ask still waiting when the page is hidden is abandoned', async () => {
  ownClock()
  live = liveWith({ vehicles: [vehicle('06 DF 8063')] })
  answerLive = slow(2_000)

  render(<App />)
  await after(1_000)
  show(false)
  await after(5_000)

  expect(abandoned()).toEqual([true])
  expect(pins()).toEqual([])
})

test('once the newest answer is 10 s old the pins turn grey, at 60 s they go, and the next answer brings them back', async () => {
  ownClock()
  live = liveWith({ vehicles: [vehicle('06 DF 8063')] })
  render(<App />)
  await after(0)
  expect(pins().map(grey)).toEqual([false])

  answerLive = down
  await after(9_900)
  expect(pins().map(grey)).toEqual([false])
  await after(100)
  expect(pins().map(grey)).toEqual([true])

  await after(49_900)
  expect(pins().map(grey)).toEqual([true])
  await after(100)
  expect(pins()).toEqual([])
  // The stop signs stay.
  expect(screen.getByRole('button', { name: 'İsa Demiray' })).toBeDefined()

  // The page asked at 60 s, and asks next at 63 s.
  answerLive = up
  await after(2_900)
  expect(pins()).toEqual([])
  await after(100)
  expect(pins().map(grey)).toEqual([false])
})

test("once the newest answer is 10 s old, a banner says so with the backend's time in that answer", async () => {
  ownClock()
  render(<App />)
  await after(3_000)
  expect(banners()).toEqual([])

  answerLive = down
  await after(9_900)
  expect(banners()).toEqual([])
  await after(100)
  // The phone's clock reads 06:07:54 in Turkey by now.
  expect(banners()).toEqual(['No connection · last updated 16:52:03'])

  answerLive = up
  await after(2_000)
  expect(banners()).toEqual([])
})

test('a page that comes back from hidden and gets an answer shows no banner', async () => {
  ownClock()
  live = liveWith({ vehicles: [vehicle('06 DF 8063')] })
  render(<App />)
  await after(0)

  show(false)
  await after(5 * 60_000)
  answerLive = slow(1_000)
  show(true)
  await after(0)
  expect(banners()).toEqual([])
  // What the page holds is 5 min old, and it shows none of it.
  expect(pins()).toEqual([])

  await after(1_000)
  expect(banners()).toEqual([])
  expect(pins().map(grey)).toEqual([false])
})

test('a page that comes back from hidden and gets no answer says so once it has been visible for 10 s', async () => {
  ownClock()
  live = liveWith({ vehicles: [vehicle('06 DF 8063')] })
  render(<App />)
  await after(0)

  show(false)
  await after(30_000)
  answerLive = down
  show(true)
  await after(0)
  expect(banners()).toEqual([])
  expect(pins().map(grey)).toEqual([true])

  await after(9_900)
  expect(banners()).toEqual([])
  await after(100)
  expect(banners()).toEqual(['No connection · last updated 16:52:00'])

  // A banner that showed doesn't outlast the page being hidden.
  show(false)
  show(true)
  await after(0)
  expect(banners()).toEqual([])
})

test('a page that has had no answer says "No connection" with no time', async () => {
  ownClock()
  answerLive = down
  render(<App />)
  await after(9_900)
  expect(banners()).toEqual([])

  await after(100)
  expect(banners()).toEqual(['No connection'])
})

test('a page that has the live response and not yet the route data says nothing of the connection', async () => {
  ownClock()
  live = liveWith({ vehicles: [vehicle('06 DF 8063')] })
  answerRouteData = down
  render(<App />)
  await after(0)
  expect(pins()).toHaveLength(1)
  expect(banners()).toEqual([])

  await after(12_000)
  expect(banners()).toEqual([])
})

test("an unchanged answer has no body: the page keeps what it holds, and takes the answer's time", async () => {
  ownClock()
  live = liveWith({ vehicles: [vehicle('06 DF 8063')] })
  render(<App />)
  await after(0)

  answerLive = () => new Response(null, { status: 304, headers: dated() })
  await after(12_000)
  expect(pins().map(grey)).toEqual([false])
  expect(banners()).toEqual([])

  answerLive = down
  await after(10_000)
  expect(banners()).toEqual(['No connection · last updated 16:52:12'])
})

test('the page sets no request header of its own', async () => {
  render(<App />)
  await screen.findByRole('button', { name: 'İsa Demiray' })

  // A header of the page's own would have the browser ask for permission before every ask.
  for (const [, init] of vi.mocked(fetch).mock.calls) expect(init?.headers).toBeUndefined()
  expect(asks()).toHaveLength(1)
})

test.each([
  ['"Not ready"', () => new Response('not ready', { status: 503, headers: dated() })],
  [
    "Cloudflare's error page",
    () =>
      new Response('<html><body>error code: 502</body></html>', {
        status: 502,
        headers: { 'Content-Type': 'text/html', ...dated() },
      }),
  ],
  ['an error that is JSON', () => Response.json({ error: 'Internal Server Error' }, { status: 500, headers: dated() })],
  [
    'a page that is no live response',
    () => new Response('<html><body>Checking your browser…</body></html>', { headers: dated() }),
  ],
])('%s counts as no answer', async (_, answer) => {
  ownClock()
  live = liveWith({ vehicles: [vehicle('06 DF 8063')] })
  render(<App />)
  await after(0)

  answerLive = answer
  await after(3_000)
  expect(pins().map(grey)).toEqual([false])

  await after(7_000)
  expect(pins().map(grey)).toEqual([true])
  expect(banners()).toEqual(['No connection · last updated 16:52:00'])
})

test("while the response says that upstream can't be reached, a banner says that live positions are unavailable", async () => {
  ownClock()
  live = liveWith({ vehicles: [vehicle('06 DF 8063')], upstreamUnreachable: true })
  render(<App />)
  await after(0)
  expect(banners()).toEqual(['Live positions unavailable right now. Showing estimates.'])

  live = liveWith({ vehicles: [vehicle('06 DF 8063')] })
  await after(3_000)
  expect(banners()).toEqual([])
})

test("a page that has lost contact with the backend says only that: it can't know what upstream does", async () => {
  ownClock()
  live = liveWith({ vehicles: [vehicle('06 DF 8063')], upstreamUnreachable: true })
  render(<App />)
  await after(0)

  answerLive = down
  await after(10_000)
  expect(banners()).toEqual(['No connection · last updated 16:52:00'])
})

const pin = (plate: string) => screen.getByRole('button', { name: `Unknown Ring ${plate}` })

/** The open vehicle sheet's title, if a vehicle sheet is open. */
const vehicleSheet = () => screen.queryByRole('heading', { name: 'Unknown Ring' })

/**
 * Whether the tab is back at the entry it had before the page added one. jsdom goes back in history a little
 * after it is told to, so the test's clock has to move on first.
 */
const atTheBareMap = async () => {
  await after(1)
  return history.state === null
}

test('a vehicle sheet closes when its vehicle is in the answer no longer, as × closes it', async () => {
  ownClock()
  live = liveWith({ vehicles: [vehicle('06 DF 8063'), vehicle('06 GE 5351', 39.9052, 32.7702)] })
  render(<App />)
  await after(0)
  fireEvent.click(pin('06 DF 8063'))
  expect(vehicleSheet()).not.toBeNull()

  live = liveWith({ vehicles: [vehicle('06 GE 5351', 39.9052, 32.7702)] })
  await after(3_000)
  expect(vehicleSheet()).toBeNull()
  expect(await atTheBareMap()).toBe(true)

  live = liveWith({ vehicles: [vehicle('06 DF 8063')] })
  await after(3_000)
  expect(pins()).toHaveLength(1)
  expect(vehicleSheet()).toBeNull()
})

test('a vehicle sheet closes with its pin, once the newest answer is 60 s old', async () => {
  ownClock()
  live = liveWith({ vehicles: [vehicle('06 DF 8063')] })
  render(<App />)
  await after(0)
  fireEvent.click(pin('06 DF 8063'))

  answerLive = down
  await after(59_900)
  expect(vehicleSheet()).not.toBeNull()
  await after(100)
  expect(vehicleSheet()).toBeNull()
  expect(await atTheBareMap()).toBe(true)

  // The next answer brings the pins back, and not the sheet.
  answerLive = up
  await after(3_000)
  expect(pins()).toHaveLength(1)
  expect(vehicleSheet()).toBeNull()
})

test('a vehicle sheet is still open when the page comes back from hidden, however long that was', async () => {
  ownClock()
  live = liveWith({ vehicles: [vehicle('06 DF 8063')] })
  render(<App />)
  await after(0)
  fireEvent.click(screen.getByRole('button', { name: 'İsa Demiray' }))
  fireEvent.click(pin('06 DF 8063'))

  show(false)
  await after(5 * 60_000)
  answerLive = slow(1_000)
  show(true)
  await after(0)
  // Until the answer arrives the page shows nothing of the vehicle, and the stop sheet under its sheet stays
  // under it.
  expect(vehicleSheet()).toBeNull()
  expect(screen.queryByRole('heading', { name: 'İsa Demiray' })).toBeNull()

  await after(1_000)
  expect(vehicleSheet()).not.toBeNull()
  expect(pin('06 DF 8063').getAttribute('aria-current')).toBe('true')
})

test('times show in 24-hour Turkey time, whatever the phone is set to', async () => {
  // A phone in New York, set to Persian, which has digits of its own.
  vi.stubEnv('TZ', 'America/New_York')
  Settings.defaultLocale = 'fa-IR'
  ownClock()
  expect(new Date().toLocaleTimeString('fa-IR')).toBe('۲۳:۰۷:۴۱')
  live = liveWith({ vehicles: [vehicle('06 DF 8063')] })
  render(<App />)
  await after(0)

  fireEvent.click(pin('06 DF 8063'))
  expect(screen.getByText('Listed at').nextElementSibling?.textContent).toBe('16:44')

  answerLive = down
  await after(10_000)
  expect(banners()).toEqual(['No connection · last updated 16:52:00'])
})
