/**
 * A percentile of some numbers: the one `share` of the way through them in their order, read between the two
 * around it. Half the way is the median. `numbers` has at least one.
 */
export function percentile(numbers: ArrayLike<number>, share: number): number {
  return percentileOfSorted(new Float64Array(numbers).sort(), share)
}

/** The same of numbers that are in their order already. */
export function percentileOfSorted(sorted: ArrayLike<number>, share: number): number {
  const { below, above, between } = ranksAround(sorted.length, share)
  return sorted[below] + between * (sorted[above] - sorted[below])
}

/**
 * The same of the numbers of several lists as one, each list in its order already, without putting them in one
 * list. `zeros` more numbers count as 0s under them all: no list holds a number under 0 then.
 */
export function percentileAcross(lists: ArrayLike<number>[], share: number, zeros = 0): number {
  const length = lists.reduce((sum, list) => sum + list.length, zeros)
  const { below, above, between } = ranksAround(length, share)
  // Counts down from the greatest number to the two the percentile is read between.
  const left = lists.map((list) => list.length)
  let [atBelow, atAbove] = [0, 0]
  for (let place = length - 1; place >= below && place >= zeros; place--) {
    let greatest = -1
    for (let i = 0; i < lists.length; i++) {
      if (left[i] === 0) continue
      if (greatest < 0 || lists[i][left[i] - 1] > lists[greatest][left[greatest] - 1]) greatest = i
    }
    const number = lists[greatest][--left[greatest]]
    if (place === above) atAbove = number
    if (place === below) atBelow = number
  }
  return atBelow + between * (atAbove - atBelow)
}

/**
 * Where a percentile is among this many numbers in their order: the places of the two it is read between,
 * counted from 0, and how far from the one below to the one above.
 */
function ranksAround(length: number, share: number) {
  const rank = (length - 1) * share
  const below = Math.floor(rank)
  return { below, above: Math.min(below + 1, length - 1), between: rank - below }
}
