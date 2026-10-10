/** A list of numbers takes room for as many again as it holds, from this many up to this many at a time. */
const [leastRoom, mostRoom] = [1024, 65536]

/**
 * A list of numbers that is added to one by one and then read in their order. It holds each number once, as 8
 * bytes, and is never copied: the replay keeps millions.
 */
export class Numbers {
  /** The numbers so far, in the pieces room was taken in. All but the last are full. */
  private readonly pieces: Float64Array[] = []
  /** How many the last piece holds. */
  private inLast = 0
  /** The numbers as lists that are each in their order, once they are read. */
  private sorted?: Float64Array[]
  /** How many numbers it holds. */
  length = 0

  /** Adds one more number. */
  push(number: number) {
    if (this.inLast === (this.pieces.at(-1)?.length ?? 0)) {
      this.pieces.push(new Float64Array(Math.min(Math.max(this.length, leastRoom), mostRoom)))
      this.inLast = 0
    }
    this.pieces.at(-1)![this.inLast++] = number
    this.length++
  }

  /** The numbers as several lists, each put in its order: not as one list in theirs. Nothing is added after. */
  sortedLists(): Float64Array[] {
    this.sorted ??= this.pieces.map((piece, i) =>
      (i < this.pieces.length - 1 ? piece : piece.subarray(0, this.inLast)).sort(),
    )
    return this.sorted
  }
}
