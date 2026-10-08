import { Hono } from 'hono'
import { compress } from 'hono/compress'
import { cors } from 'hono/cors'
import type { Data } from '../data/load.ts'
import { routeData } from './route-data.ts'

/** Where the page is served, which is on another host than the backend. */
const pageOrigin = 'https://ringnerede.com'

/**
 * What the backend answers the page. `data` is `data/` as loaded, and `pageOrigin` the one origin whose pages
 * may read the answers.
 */
export function createApp(data: Data, options: { pageOrigin?: string } = {}): Hono {
  const app = new Hono()
  app.use(cors({ origin: options.pageOrigin ?? pageOrigin }))

  // `data/` doesn't change while the backend runs, so the route data is made once.
  const answer = routeData(data)
  app.get('/route-data', compress(), (c) => c.json(answer))

  return app
}
