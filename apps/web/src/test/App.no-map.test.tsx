import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, test, vi } from 'vitest'
import { App } from '../App.tsx'
import { liveAnswer, liveWith, pathOf } from './support/backend.ts'
import { routeData } from './support/route-data.ts'

// The map library is the real one here. jsdom has no WebGL, so the map fails to start, as it does on a phone
// that can't run it.

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

test('with a map that fails to start, the stop finder and the stop sheets still work', async () => {
  const failures = vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: unknown) =>
      pathOf(url) === '/live' ? liveAnswer(liveWith(), new Date()) : Response.json(routeData),
    ),
  )
  const user = userEvent.setup()

  render(<App />)
  await user.click(await screen.findByRole('button', { name: 'Which stop are you at?' }))
  // The map has failed by now, for the reason it does on such a phone.
  await waitFor(() => expect(String(failures.mock.calls[0]?.[0])).toMatch(/WebGL2 is required/))
  await user.type(screen.getByRole('searchbox', { name: 'Stop name' }), 'dogu')
  await user.click(screen.getByRole('button', { name: 'Doğu Yurtlar' }))

  expect(screen.getByRole('heading', { name: 'Doğu Yurtlar' })).toBeDefined()

  await user.click(screen.getByRole('button', { name: 'Close' }))

  expect(await screen.findByRole('button', { name: 'Which stop are you at?' })).toBeDefined()
  expect(screen.queryByRole('heading', { name: 'Doğu Yurtlar' })).toBeNull()
})
