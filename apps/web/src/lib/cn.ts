import type { ClassValue } from 'clsx'
import { clsx } from 'clsx'
import { twMerge } from 'tailwind-merge'

/** Class names joined, where a later Tailwind class wins over an earlier one for the same property. */
export const cn = (...classes: ClassValue[]) => twMerge(clsx(classes))
