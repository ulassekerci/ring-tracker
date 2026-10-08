/** What upstream answered a poll with. */
export interface UpstreamAnswer {
  status: number
  body: string
}

/** Asks upstream once. It rejects when upstream can't be connected to. */
export type AskUpstream = () => Promise<UpstreamAnswer>

/** Where upstream lists its vehicles. */
export const upstreamUrl = 'https://ring.metu.edu.tr/ring.json'

/** How long upstream has to answer, in ms. Upstream answers in about 0.3 s. */
const answerTimeout = 5000

/** Asks over HTTP. No answer within `answerTimeout` counts as upstream not being connected to. */
export function askOverHttp(url: string): AskUpstream {
  return async () => {
    const response = await fetch(url, { signal: AbortSignal.timeout(answerTimeout) })
    return { status: response.status, body: await response.text() }
  }
}

/** A vehicle as one poll shows it: upstream's fields without `stops`, the numeric ones as numbers. */
export interface Vehicle {
  /** Upstream's `id`. */
  plate: string
  lat: number
  lng: number
  addr: string | null
  dir: number | null
  sp: number | null
  clr: string | null
  ago: number | null
  key: string | null
}

/**
 * The vehicles an answer lists. An empty body lists none: upstream serves it when no vehicle is listed.
 * An entry with no plate or no position is left out, and of two entries with one plate the later is kept.
 * It throws on an answer that makes the poll a failed one: a status other than 200, or a body that is
 * neither empty nor a JSON array.
 */
export function readVehicles(answer: UpstreamAnswer): Vehicle[] {
  if (answer.status !== 200) throw new Error(`upstream answered ${answer.status}`)
  if (answer.body.trim() === '') return []
  let entries: unknown
  try {
    entries = JSON.parse(answer.body)
  } catch {
    throw new Error("upstream's body is neither empty nor JSON")
  }
  if (!Array.isArray(entries)) throw new Error("upstream's body is JSON, but not an array")

  const vehicles = new Map<string, Vehicle>()
  for (const entry of entries) {
    const { id, lat, lng, addr, dir, sp, clr, ago, key } = entry ?? {}
    const position = { lat: number(lat), lng: number(lng) }
    if (typeof id !== 'string' || id === '' || position.lat === null || position.lng === null) continue
    vehicles.set(id, {
      plate: id,
      lat: position.lat,
      lng: position.lng,
      addr: text(addr),
      dir: number(dir),
      sp: number(sp),
      clr: text(clr),
      ago: number(ago),
      key: text(key),
    })
  }
  return [...vehicles.values()]
}

/** A field upstream gives as a number or as a number's text, such as `sp`. Null when it is neither. */
function number(value: unknown): number | null {
  if (typeof value === 'string' && value.trim() !== '') value = Number(value)
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

/** A field upstream gives as text, as it is. Null when it is left out. */
function text(value: unknown): string | null {
  return value == null ? null : String(value)
}
