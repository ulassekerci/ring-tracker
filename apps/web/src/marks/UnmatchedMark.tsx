import { cn } from '../lib/cn.ts'

/**
 * What says "unmatched vehicle", as a pin and as an icon: a dark fill, a dotted ring and a pale "?". It is
 * never Gri Ring's grey, so that it can't be taken for a vehicle on Gri Ring.
 */
export function UnmatchedMark({ className }: { className?: string }) {
  return (
    <span
      aria-hidden
      className={cn(
        'grid flex-none place-items-center rounded-full border-dotted border-ink-3 bg-unmatched font-bold text-ink-3',
        className,
      )}
    >
      ?
    </span>
  )
}
