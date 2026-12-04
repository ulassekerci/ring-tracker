import { cn } from '../lib/cn.ts'

/** A stop's sign as the map draws it up close: a teal square with a white D, where every pin is round. */
export function StopMark({ className }: { className?: string }) {
  return (
    <span
      aria-hidden
      className={cn(
        'grid flex-none place-items-center rounded-lg bg-accent shadow-[0_0_0_2px_#fff,0_1px_4px_rgb(0_0_0/0.4)]',
        className,
      )}
    >
      <span className="text-[24px] leading-none font-extrabold text-white">D</span>
    </span>
  )
}
