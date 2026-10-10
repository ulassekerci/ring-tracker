/**
 * A percentile of some numbers: the one `share` of the way through them in their order, read between the two
 * around it. Half the way is the median. `numbers` has at least one.
 */
export function percentile(numbers: number[], share: number): number {
  const sorted = new Float64Array(numbers).sort()
  const rank = (sorted.length - 1) * share
  const below = Math.floor(rank)
  const above = Math.min(below + 1, sorted.length - 1)
  return sorted[below] + (rank - below) * (sorted[above] - sorted[below])
}
