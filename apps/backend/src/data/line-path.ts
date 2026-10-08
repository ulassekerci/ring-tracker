import { bearing } from '@turf/bearing'
import { distance } from '@turf/distance'
import type { Path, Position } from './geojson.ts'

/** The longest piece a path is cut into, in metres. */
const pieceLength = 10

/** How far to each side of a point the path's direction is read, in metres. */
const directionReach = 5

/** Metres to a degree of latitude, on the sphere turf measures on. */
const metresPerDegree = (6371008.8 * Math.PI) / 180

/** One time a path passes a point: where a run of it that stays near the point comes nearest. */
export interface Pass {
  /** Metres along the path. */
  s: number
  /** Metres from the point. */
  distance: number
  /** Whether it is an end of the stretch that was asked for, and the path comes nearer still beyond it. */
  beyond: boolean
}

/** A straight piece of a path, on a flat map in metres. */
interface Piece {
  /** Metres along the path to where the piece starts. */
  s: number
  length: number
  x: number
  y: number
  /** From its start to its end. */
  dx: number
  dy: number
}

/** A line's path: its sections' paths joined in order, measured in metres from its first point. */
export class LinePath {
  /** Its points, in the order they are driven. A point two sections meet on is held once. */
  readonly coordinates: Position[]
  /** Metres from its first point to its last, as turf measures them. */
  readonly length: number
  /** The path cut into short pieces, so that the distance to a point changes smoothly along it. */
  private readonly pieces: Piece[] = []

  constructor(sections: Path[]) {
    this.coordinates = sections.flatMap(({ geometry: { coordinates } }, i) => {
      const meets = i > 0 && same(coordinates[0], sections[i - 1].geometry.coordinates.at(-1)!)
      return meets ? coordinates.slice(1) : coordinates
    })
    let s = 0
    this.coordinates.slice(1).forEach((end, i) => {
      const start = this.coordinates[i]
      const length = distance(start, end, { units: 'meters' })
      if (length === 0) return
      const count = Math.ceil(length / pieceLength)
      const [x, y] = this.flat(start)
      const [endX, endY] = this.flat(end)
      const [dx, dy] = [(endX - x) / count, (endY - y) / count]
      for (let k = 0; k < count; k++) {
        const along = s + (length * k) / count
        this.pieces.push({ s: along, length: length / count, x: x + dx * k, y: y + dy * k, dx, dy })
      }
      s += length
    })
    this.length = s
  }

  /**
   * The passes of the path by a point, in path order: each run of the path that stays within `within` metres
   * of the point. Runs up to `gap` metres apart along the path are one pass.
   *
   * `from` and `to` keep it to a stretch of the path, in metres along it. A run the stretch cuts short may
   * come nearest at the cut. That pass is `beyond` when the path comes nearer still past the cut.
   */
  passes(point: Position, within: number, { from = 0, to = this.length, gap = 0 } = {}): Pass[] {
    const [x, y] = this.flat(point)
    const passes: Pass[] = []
    /** The last piece that was near the point, and where it came nearest. */
    let near: { piece: number; s: number } | undefined
    let i = this.pieceAt(from)
    do {
      const piece = this.pieces[i]
      const [first, last] = [(from - piece.s) / piece.length, (to - piece.s) / piece.length]
      const across = ((x - piece.x) * piece.dx + (y - piece.y) * piece.dy) / (piece.dx ** 2 + piece.dy ** 2)
      const t = Math.min(Math.max(across, first, 0), last, 1)
      const pass = {
        s: piece.s + t * piece.length,
        distance: Math.hypot(x - piece.x - t * piece.dx, y - piece.y - t * piece.dy),
        beyond: (first > 0 && across < first) || (last < 1 && across > last),
      }
      if (pass.distance > within) continue
      const sameRun = near && (i - near.piece === 1 || pass.s - near.s <= gap)
      if (!sameRun) passes.push(pass)
      else if (pass.distance < passes.at(-1)!.distance) passes[passes.length - 1] = pass
      near = { piece: i, s: pass.s }
    } while (++i < this.pieces.length && this.pieces[i].s < to)
    return passes
  }

  /** The point `s` metres along. */
  pointAt(s: number): Position {
    const piece = this.pieces[this.pieceAt(s)]
    const t = Math.min(Math.max((s - piece.s) / piece.length, 0), 1)
    return this.unflat(piece.x + t * piece.dx, piece.y + t * piece.dy)
  }

  /** The direction of travel `s` metres along, as a bearing in degrees. */
  bearingAt(s: number): number {
    const [before, after] = [Math.max(0, s - directionReach), Math.min(this.length, s + directionReach)]
    return bearing(this.pointAt(before), this.pointAt(after))
  }

  /** The piece that holds the point `s` metres along, as its index. */
  private pieceAt(s: number): number {
    let [low, high] = [0, this.pieces.length - 1]
    while (low < high) {
      const middle = Math.ceil((low + high) / 2)
      if (this.pieces[middle].s <= s) low = middle
      else high = middle - 1
    }
    return low
  }

  /** A point on a flat map in metres around the path's first point. The campus is small enough for one. */
  private flat([lng, lat]: Position): [x: number, y: number] {
    const [lng0, lat0] = this.coordinates[0]
    return [(lng - lng0) * this.metresPerLng, (lat - lat0) * metresPerDegree]
  }

  private unflat(x: number, y: number): Position {
    const [lng0, lat0] = this.coordinates[0]
    return [lng0 + x / this.metresPerLng, lat0 + y / metresPerDegree]
  }

  /** Metres to a degree of longitude, at the path's first point. */
  private get metresPerLng(): number {
    return metresPerDegree * Math.cos((this.coordinates[0][1] * Math.PI) / 180)
  }
}

const same = (a: Position, b: Position) => a[0] === b[0] && a[1] === b[1]
