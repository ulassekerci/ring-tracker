// `pnpm check-data`: loads `data/` the way the backend does when it starts, and says what is wrong with a
// file it can't load. With a directory after it, it loads that directory instead.
import { DataError, loadData } from './load.ts'

try {
  const data = loadData(process.argv[2])
  const stops = Object.keys(data.stops).length
  console.log(`data/ loads: ${data.lines.length} lines, ${stops} stops and ${data.vehicles.length} vehicles.`)
} catch (error) {
  if (!(error instanceof DataError)) throw error
  console.error(error.message)
  process.exitCode = 1
}
