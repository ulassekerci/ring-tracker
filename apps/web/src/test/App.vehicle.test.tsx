import type { LiveResponse } from '@ring/types'
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { App } from '../App.tsx'
import { liveAnswer, liveWith, pathOf, vehicle } from './support/backend.ts'
import { routeData } from './support/route-data.ts'

vi.mock('react-map-gl/maplibre', () => import('./support/map-stand-in.tsx'))

/** What the backend holds as the live response. */
let live: LiveResponse

beforeEach(() => {
  // A new entry at the end of the tab's history, so that a test can count the entries the page adds.
  history.pushState(null, '')
  // The route data has the first vehicle and not the second.
  live = liveWith({ vehicles: [vehicle('06 DF 8063'), vehicle('06 GE 5351', 39.9052, 32.7702)] })
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: unknown) => (pathOf(url) === '/live' ? liveAnswer(live, new Date()) : Response.json(routeData))),
  )
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const pin = (plate: string) => screen.getByRole('button', { name: `Unknown Ring ${plate}` })

/** The page, loaded, with its stops and its pins. */
async function page() {
  const user = userEvent.setup()
  render(<App />)
  await screen.findByRole('button', { name: 'Which stop are you at?' })
  await screen.findByRole('button', { name: 'Unknown Ring 06 DF 8063' })
  return { user }
}

/** What the rows of the open vehicle sheet read, top to bottom. */
const rows = () => {
  const values = screen.queryAllByRole('definition')
  return screen.queryAllByRole('term').map((term, row) => [term.textContent, values[row]?.textContent])
}

test("a pin opens the vehicle sheet, which says what is known of an unmatched vehicle, and the pin gets a ring", async () => {
  const { user } = await page()

  await user.click(pin('06 DF 8063'))

  expect(screen.getByRole('heading', { name: 'Unknown Ring' })).toBeDefined()
  expect(rows()).toEqual([
    ['Departure', 'Unknown'],
    ['Plate', '06 DF 8063'],
    ['Bus', 'Otokar Kent'],
    ['Doors', '3'],
    ['Listed at', '16:44'],
  ])
  expect(screen.getByText('No arrival estimate.')).toBeDefined()
  expect(pin('06 DF 8063').getAttribute('aria-current')).toBe('true')
  expect(pin('06 GE 5351').getAttribute('aria-current')).toBeNull()
  // The stop finder is only offered while no sheet is open.
  expect(screen.queryByRole('button', { name: 'Which stop are you at?' })).toBeNull()
})

test("a vehicle `vehicles.json` doesn't have gets a pin, and a sheet without the Bus and Doors rows", async () => {
  const { user } = await page()

  await user.click(pin('06 GE 5351'))

  expect(rows()).toEqual([
    ['Departure', 'Unknown'],
    ['Plate', '06 GE 5351'],
    ['Listed at', '16:44'],
  ])
})

const heading = (name: string) => screen.queryByRole('heading', { name })

const pill = () => screen.queryByRole('button', { name: 'Which stop are you at?' })

/**
 * The bare map, once the page is back at it. The pill is back at once, and the sheet that closed is gone a
 * frame later: this waits for both.
 */
const bareMap = () =>
  waitFor(() => {
    expect(pill()).not.toBeNull()
    expect(screen.queryByRole('button', { name: 'Close' })).toBeNull()
  })

const sign = (name: string) => within(screen.getByTestId('map')).getByRole('button', { name })

const close = () => screen.getByRole('button', { name: 'Close' })

test('a vehicle sheet opened from the bare map adds one history entry, and × returns to the bare map, as Back does', async () => {
  const { user } = await page()
  const bare = history.length

  await user.click(pin('06 DF 8063'))
  expect(history.length).toBe(bare + 1)

  await user.click(close())
  await bareMap()
  expect(heading('Unknown Ring')).toBeNull()
  expect(pin('06 DF 8063').getAttribute('aria-current')).toBeNull()

  await user.click(pin('06 DF 8063'))
  history.back()
  await bareMap()
  expect(heading('Unknown Ring')).toBeNull()
  // The next Back goes out of the site: the entry is the one the tab had before the page.
  expect(history.state).toBeNull()
})

test('a pin tapped from a stop sheet opens the vehicle sheet over it: × returns to the stop sheet, and Back goes on to the bare map', async () => {
  const { user } = await page()
  const bare = history.length
  await user.click(sign('İsa Demiray'))

  await user.click(pin('06 DF 8063'))
  expect(history.length).toBe(bare + 2)
  expect(heading('Unknown Ring')).not.toBeNull()
  expect(heading('İsa Demiray')).toBeNull()
  // The stop is still the selected one: its sheet is what × returns to.
  expect(sign('İsa Demiray').getAttribute('aria-current')).toBe('true')

  await user.click(close())
  await waitFor(() => expect(heading('İsa Demiray')).not.toBeNull())
  expect(heading('Unknown Ring')).toBeNull()

  history.back()
  await bareMap()
  expect(history.state).toBeNull()
})

test('going from one pin to another adds no history entry, and × still returns to the stop sheet', async () => {
  const { user } = await page()
  await user.click(sign('İsa Demiray'))
  await user.click(pin('06 DF 8063'))
  const entries = history.length

  await user.click(pin('06 GE 5351'))
  expect(history.length).toBe(entries)
  expect(rows()).toContainEqual(['Plate', '06 GE 5351'])
  expect(pin('06 DF 8063').getAttribute('aria-current')).toBeNull()

  await user.click(close())
  await waitFor(() => expect(heading('İsa Demiray')).not.toBeNull())
})

test("a stop sign tapped from a vehicle sheet opens that stop's sheet in its place, and Back from it is the bare map", async () => {
  const { user } = await page()
  const bare = history.length
  await user.click(pin('06 DF 8063'))

  await user.click(sign('Doğu Yurtlar'))
  expect(heading('Doğu Yurtlar')).not.toBeNull()
  expect(heading('Unknown Ring')).toBeNull()
  expect(history.length).toBe(bare + 1)

  history.back()
  await bareMap()
})

test('a stop sign tapped from a vehicle sheet over a stop sheet takes that stop sheet over, and Back from it is the bare map', async () => {
  const { user } = await page()
  await user.click(sign('İsa Demiray'))
  await user.click(pin('06 DF 8063'))

  await user.click(sign('Doğu Yurtlar'))
  await waitFor(() => expect(heading('Doğu Yurtlar')).not.toBeNull())
  expect(heading('Unknown Ring')).toBeNull()
  expect(sign('Doğu Yurtlar').getAttribute('aria-current')).toBe('true')

  history.back()
  await bareMap()
  expect(heading('İsa Demiray')).toBeNull()
  expect(history.state).toBeNull()
})

/** The page reloaded: a reload keeps the tab's history, and what its entries hold. */
async function reload() {
  cleanup()
  render(<App />)
  await screen.findByRole('button', { name: 'Unknown Ring 06 DF 8063' })
}

test('reloaded with a vehicle sheet open, the page comes back at the bare map', async () => {
  const { user } = await page()
  await user.click(pin('06 DF 8063'))

  await reload()

  await bareMap()
  expect(heading('Unknown Ring')).toBeNull()
  expect(history.state).toBeNull()
})

test('reloaded with a vehicle sheet open over a stop sheet, the page comes back with the stop sheet', async () => {
  const { user } = await page()
  await user.click(sign('İsa Demiray'))
  await user.click(pin('06 DF 8063'))

  await reload()

  await waitFor(() => expect(heading('İsa Demiray')).not.toBeNull())
  expect(heading('Unknown Ring')).toBeNull()
  history.back()
  await bareMap()
})

/** The site opened again later, in a tab with nothing of the page in its history. */
async function openAgain() {
  cleanup()
  history.pushState(null, '')
  render(<App />)
  await screen.findByRole('button', { name: 'Unknown Ring 06 DF 8063' })
}

test('opened again, the page has no sheet, though a vehicle sheet was left open over a stop sheet', async () => {
  const { user } = await page()
  await user.click(sign('İsa Demiray'))
  await user.click(pin('06 DF 8063'))

  await openAgain()

  await bareMap()
  expect(heading('İsa Demiray')).toBeNull()
  expect(heading('Unknown Ring')).toBeNull()
})
