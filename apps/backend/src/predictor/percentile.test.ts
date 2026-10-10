import { expect, test } from 'vitest'
import { percentile, percentileAcross } from './percentile.ts'

test('a percentile is read between the two numbers around it in their order', () => {
  // Seven numbers: the 90th percentile is 5.4 places in, between 10 and 11.
  expect(percentile([9, 1, 11, 3, 2, 10, 4], 0.9)).toBeCloseTo(10.4, 10)
  expect(percentile([9, 1, 11, 3, 2, 10, 4], 0.5)).toBe(4)
  expect(percentile([7], 0.9)).toBe(7)
})

test('the percentile of several lists as one is that of their numbers in one list', () => {
  const lists = [[1, 4, 9], [], [2, 3, 10, 11]]

  expect(percentileAcross(lists, 0.9)).toBeCloseTo(10.4, 10)
  expect(percentileAcross(lists, 0.5)).toBe(4)
  expect(percentileAcross(lists, 0)).toBe(1)
  expect(percentileAcross(lists, 1)).toBe(11)
})

test('zeros that are counted with the lists are under their numbers', () => {
  const lists = [[1, 4, 9], [2, 3, 10, 11]]

  // Ten numbers with three zeros: 8.1 places in is between 10 and 11, and 4.5 places in between 2 and 3.
  expect(percentileAcross(lists, 0.9, 3)).toBeCloseTo(10.1, 10)
  expect(percentileAcross(lists, 0.5, 3)).toBe(2.5)
  // With 93 zeros the 90th percentile is 89.1 places in, among the zeros.
  expect(percentileAcross(lists, 0.9, 93)).toBe(0)
  expect(percentileAcross([], 0.9, 2)).toBe(0)
})
