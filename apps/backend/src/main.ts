// The backend: loads `data/`, then answers the page. It refuses to start on a `data/` file it can't load.
import { serve } from '@hono/node-server'
import { createApp } from './api/app.ts'
import { DataError, loadData } from './data/load.ts'

let data
try {
  data = loadData()
} catch (error) {
  if (!(error instanceof DataError)) throw error
  console.error(`backend: not starting, as data/ can't be loaded. ${error.message}`)
  process.exit(1)
}

// `PAGE_ORIGIN` is for a page served somewhere else, such as a local one.
const app = createApp(data, { pageOrigin: process.env.PAGE_ORIGIN || undefined })

serve({ fetch: app.fetch, port: Number(process.env.PORT ?? 3000) }, ({ port }) => {
  console.log(`backend: listening on port ${port}`)
})
