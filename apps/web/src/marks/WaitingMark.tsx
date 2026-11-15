import { Timer } from 'lucide-react'
import { cn } from '../lib/cn.ts'

/**
 * What says "waiting", as a pin and as an icon: a stopwatch in a pale circle with a grey ring, which is no
 * section's colour. The ring is dotted once the bus's departure is `due`.
 */
export function WaitingMark({ due = false, className }: { due?: boolean; className?: string }) {
  return (
    <span
      aria-hidden
      className={cn(
        'grid flex-none place-items-center rounded-full border-ink-3 bg-surface text-ink-2',
        due && 'border-dotted',
        className,
      )}
    >
      <Timer className="size-[60%]" strokeWidth={2.25} />
    </span>
  )
}
