import { Hono } from 'hono'
import type { Context } from 'hono'
import { compress } from 'hono/compress'
import { cors } from 'hono/cors'
import type { Data } from '../data/load.ts'
import { matchesEtag } from './live.ts'
import type { LiveCopy } from './live.ts'
import { routeData } from './route-data.ts'

/** Where the page is served, which is on another host than the backend. */
const pageOrigin = 'https://ringnerede.com'

export interface AppOptions {
  /** The one origin whose pages may read the answers, when it isn't the page's own. */
  pageOrigin?: string
  /** The copy of the live response to serve now. There is none until today is rebuilt. */
  live: () => LiveCopy | undefined
  /** The backend's clock, which every answer's `Date` is read from. */
  now?: () => Date
}

/** What the backend answers the page. `data` is `data/` as loaded. */
export function createApp(data: Data, options: AppOptions): Hono {
  const { live, now = () => new Date() } = options
  const app = new Hono()
  // The page reads the backend's time from `Date`, which a page on another host may only read when told so.
  app.use(cors({ origin: options.pageOrigin ?? pageOrigin, exposeHeaders: ['Date'] }))
  app.use(async (c, next) => {
    await next()
    c.header('Date', now().toUTCString())
  })

  /** Makes an answer once today is rebuilt. Until then every answer is "not ready". */
  const onceRebuilt = (make: (c: Context, copy: LiveCopy) => Response) => (c: Context) => {
    const copy = live()
    return copy ? make(c, copy) : c.text('not ready', 503)
  }

  // `data/` doesn't change while the backend runs, so the route data is made once.
  const answer = routeData(data)
  app.get('/route-data', compress(), onceRebuilt((c) => c.json(answer)))

  const liveAnswer = onceRebuilt((c, copy) => {
    c.header('ETag', copy.etag)
    // The browser keeps the answer, and asks with its ETag each time.
    c.header('Cache-Control', 'no-cache')
    c.header('Vary', 'Accept-Encoding', { append: true })
    if (matchesEtag(c.req.header('If-None-Match'), copy.etag)) return c.body(null, 304)
    c.header('Content-Type', 'application/json')
    if (!/\bgzip\b/.test(c.req.header('Accept-Encoding') ?? '')) return c.body(copy.json)
    c.header('Content-Encoding', 'gzip')
    return c.body(copy.gzipped)
  })
  app.get('/live', liveAnswer)

  // Docker asks this to know when a new backend can take over from the one before.
  app.get('/health', onceRebuilt((c) => c.text('healthy')))

  return app
}
