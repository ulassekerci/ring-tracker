// Reads what the stop-waits replay needs from the v1 Postgres, read-only, and caches it as JSON in cache/
// (gitignored): every tracked trip with its stop passages (what the predictor learns from, via the backend's own
// readHistory), and for the trips of the days with speeds, their kept fixes (trip_fixes) joined to the
// observation each came from, for its speed, position and age.
//
// Run: node --env-file=/path/to/.env .scratch/ring-tracker-v1/research/stop-waits/extract.ts
import { createRequire } from 'node:module'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { loadData } from '../../../../apps/backend/src/data/load.ts'
import { readHistory } from '../../../../apps/backend/src/predictor/history.ts'

const require = createRequire(join(import.meta.dirname, '../../../../apps/backend/package.json'))
const postgres = require('postgres')

/** Speeds exist from the new logger's first poll. */
export const speedsFrom = '2026-10-13'

const data = loadData()
const sql = postgres(process.env.DATABASE_URL, { max: 1, connection: { default_transaction_read_only: 'on' } })
const out = join(import.meta.dirname, 'cache')
mkdirSync(out, { recursive: true })

await sql.begin('isolation level repeatable read read only', async (tx: any) => {
  const history = await readHistory(tx, data)
  writeFileSync(
    join(out, 'history.json'),
    JSON.stringify(history.map((t) => ({ ...t, time: t.time.seconds }))),
  )
  console.log('history trips', history.length)

  // The range factors the last nightly run fitted, as the backend reads them.
  const results = await tx`select * from replay_results`
  writeFileSync(join(out, 'replay_results.json'), JSON.stringify(results))

  // Each kept fix with the observation it came from: same plate, and the fix time (timestamp − ago) within 0.5 s.
  const rows = await tx`
    with f as (
      select t.id, t.plate, t.departure, u.time, u.s, u.i
      from trips t join trip_fixes tf on tf.trip_id = t.id
      cross join lateral unnest(tf.times, tf.progress) with ordinality as u(time, s, i)
      where t.status = 'tracked' and t.service_day >= ${speedsFrom}
    )
    select f.id, f.i::int, extract(epoch from f.time - f.departure)::float8 as after, f.s,
      o.sp, o.lat, o.lng, o.ago, o.dir
    from f left join lateral (
      select sp, lat, lng, ago, dir from observations o
      where o.plate = f.plate and o.timestamp between f.time - interval '1 s' and f.time + interval '10 min'
        and abs(extract(epoch from (o.timestamp - coalesce(o.ago, 0) * interval '1 minute') - f.time)) < 0.5
      order by o.timestamp limit 1
    ) o on true
    order by f.id, f.i`
  const fixes: Record<number, unknown[]> = {}
  let unmatched = 0
  for (const r of rows) {
    if (r.sp === null && r.lat === null) unmatched++
    ;(fixes[r.id] ??= []).push([r.after, r.s, r.sp, r.lat, r.lng, r.ago, r.dir])
  }
  writeFileSync(join(out, 'fixes.json'), JSON.stringify(fixes))
  console.log('fixes', rows.length, 'trips', Object.keys(fixes).length, 'unmatched to an observation', unmatched)
})
await sql.end()
