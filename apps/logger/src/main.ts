// The logger: polls upstream once a second, and writes the record to the Postgres `DATABASE_URL` names.
import { createLogger } from './logger.ts'
import { askOverHttp, upstreamUrl } from './upstream.ts'

const databaseUrl = process.env.DATABASE_URL
if (!databaseUrl) throw new Error('DATABASE_URL is not set')

// Docker's stop signal, and Ctrl-C. The logger exits at once: a poll under way is lost.
for (const signal of ['SIGTERM', 'SIGINT'] as const) process.on(signal, () => process.exit(0))

const url = process.env.UPSTREAM_URL || upstreamUrl
const logger = createLogger({ databaseUrl, askUpstream: askOverHttp(url) })

let polling = false
let failing = false

setInterval(async () => {
  // One poll at a time: a second that comes while a poll is under way has no poll of its own.
  if (polling) return
  polling = true
  try {
    const result = await logger.poll()
    if (!result.successful && !failing) {
      console.error(`logger: polls are failing, stopped by ${result.stoppedBy}: ${reason(result.error)}`)
    }
    if (result.successful && failing) console.log('logger: polls are successful again')
    failing = !result.successful
  } finally {
    polling = false
  }
}, 1000)

console.log(`logger: polling ${url} once a second`)

/** What an error says, with what caused it: of a poll upstream didn't answer, fetch says only "fetch failed". */
function reason(error: unknown): string {
  if (!(error instanceof Error)) return String(error)
  return error.cause instanceof Error ? `${error.message}: ${error.cause.message}` : error.message
}
