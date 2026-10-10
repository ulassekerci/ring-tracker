import { expect, test } from 'vitest'
import { Numbers } from './numbers.ts'

test('a list holds every number added to it, and gives them as lists that are each in their order', () => {
  const numbers = new Numbers()
  // 100,000 numbers, from the greatest down.
  for (let number = 100_000; number > 0; number--) numbers.push(number)

  expect(numbers.length).toBe(100_000)
  const lists = numbers.sortedLists()
  for (const list of lists) expect(list).toEqual(list.toSorted())
  const all = lists.flatMap((list) => [...list]).sort((a, b) => a - b)
  expect(all).toEqual(Array.from({ length: 100_000 }, (_, i) => i + 1))
})

test('a list nothing was added to gives no numbers', () => {
  expect(new Numbers().sortedLists()).toEqual([])
})
