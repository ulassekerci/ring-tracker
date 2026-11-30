import { Timer } from 'lucide-react'
import { cn } from '../lib/cn.ts'

/** What says "waiting" as a pin: a stopwatch in a pale circle with a grey ring, which is no section's colour. */
export function WaitingMark({ className }: { className?: string }) {
  return (
    <span
      aria-hidden
      className={cn('grid flex-none place-items-center rounded-full border-ink-3 bg-surface text-ink-2', className)}
    >
      <Timer className="size-[60%]" strokeWidth={2.25} />
    </span>
  )
}
