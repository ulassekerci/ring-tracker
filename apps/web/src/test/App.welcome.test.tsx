import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { App } from '../App.tsx'
import { liveAnswer, liveWith, pathOf } from './support/backend.ts'
import { routeData } from './support/route-data.ts'

vi.mock('react-map-gl/maplibre', () => import('./support/map-stand-in.tsx'))

beforeEach(() => {
  // A rider who has never opened the page on this phone.
  localStorage.clear()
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
  vi.restoreAllMocks()
})

/** The welcome card, if it is open. */
const card = () => screen.queryByRole('dialog')

/** The title of the page the open card shows. */
const title = () => within(card()!).getByRole('heading').textContent

/** What the page the card shows says. The others are in the card too, unseen, to keep it their height. */
const says = () => within(card()!).getByRole('heading').parentElement!.textContent

test('a first visit opens the welcome card at Reading the map, over the map', async () => {
  render(<App />)

  expect(title()).toBe('Reading the map')
  expect(says()).toContain('A bus icon is a bus with live positions.')
  expect(says()).toContain('A ghost icon is a guess.')
  expect(says()).toContain('Teal signs are bus stops.')
  expect(screen.getByTestId('map')).toBeDefined()
})

/** The card's button with this name. */
const button = (name: string) => within(card()!).getByRole('button', { name })

test('a first visit has two pages, Next, Back and the dots move between them, and Got it is on the second', async () => {
  const user = userEvent.setup()
  render(<App />)
  expect(within(card()!).queryByRole('button', { name: 'Back' })).toBeNull()

  await user.click(button('Next'))
  expect(title()).toBe('Not on the map')
  expect(says()).toContain('Turuncu and Turkuaz Ring.')
  expect(says()).toContain('Kahverengi Ring before 18:20.')
  expect(within(card()!).queryByRole('button', { name: 'Next' })).toBeNull()
  expect(button('Got it')).toBeDefined()

  await user.click(button('Back'))
  expect(title()).toBe('Reading the map')
  await user.click(button('Page 2'))
  expect(title()).toBe('Not on the map')
  await user.click(button('Page 1'))
  expect(title()).toBe('Reading the map')
})

test('a first visit never shows the about page, not even unseen', async () => {
  render(<App />)

  expect(within(card()!).queryByRole('button', { name: 'Page 3' })).toBeNull()
  expect(card()!.textContent).not.toContain('About RingNerede')
  expect(card()!.textContent).not.toContain('An unofficial project.')
})

/** The page opened again: a reload, or a new tab. */
function openAgain() {
  cleanup()
  history.pushState(null, '')
  render(<App />)
}

test('neither Escape nor a tap outside closes the card, and Got it closes it for good', async () => {
  const user = userEvent.setup()
  render(<App />)

  await user.keyboard('{Escape}')
  await user.click(card()!.parentElement!)
  expect(card()).not.toBeNull()
  openAgain()
  expect(title()).toBe('Reading the map')

  await user.click(button('Page 2'))
  await user.click(button('Got it'))
  expect(card()).toBeNull()

  openAgain()
  await screen.findByRole('button', { name: 'Search stops' })
  expect(card()).toBeNull()
})

test("a phone that can't store that the card was seen opens it on every visit", async () => {
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new DOMException('The quota has been exceeded.', 'QuotaExceededError')
  })
  const user = userEvent.setup()
  render(<App />)
  await user.click(button('Page 2'))
  await user.click(button('Got it'))
  expect(card()).toBeNull()

  openAgain()
  expect(title()).toBe('Reading the map')
})

/** Gets past the first visit's card, then opens it again with the ? on the map. */
async function reopen(user: ReturnType<typeof userEvent.setup>) {
  render(<App />)
  await user.click(button('Page 2'))
  await user.click(button('Got it'))
  await user.click(screen.getByRole('button', { name: 'Help and about' }))
}

test('the ? on the map opens the card again at its first page, with the about page last', async () => {
  const user = userEvent.setup()
  await reopen(user)
  expect(title()).toBe('Reading the map')

  await user.click(button('Next'))
  expect(title()).toBe('Not on the map')
  await user.click(button('Next'))
  expect(title()).toBe('About RingNerede')
  expect(says()).toContain('An unofficial project.')
  expect(within(card()!).queryByRole('button', { name: 'Next' })).toBeNull()

  await user.click(button('Got it'))
  expect(card()).toBeNull()
})

test("the about page credits the map, linking to OpenStreetMap's copyright page", async () => {
  const user = userEvent.setup()
  await reopen(user)
  expect(within(card()!).queryByRole('link', { name: 'OpenStreetMap' })).toBeNull()

  await user.click(button('Page 3'))
  const link = within(card()!).getByRole('link', { name: 'OpenStreetMap' })
  expect(link.getAttribute('href')).toBe('https://www.openstreetmap.org/copyright')
  expect(within(card()!).getByRole('link', { name: 'OpenFreeMap' })).toBeDefined()
  expect(within(card()!).getByRole('link', { name: '© OpenMapTiles' })).toBeDefined()
})
