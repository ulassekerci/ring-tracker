import { Bus } from 'lucide-react'
import { cn } from './cn.ts'

/**
 * What says "tracked", as a pin and as an icon: a bus on its section's colour. `color` is that colour, as
 * `#RRGGBB`.
 */
export function TrackedMark({ color, className }: { color: string; className?: string }) {
  return (
    <span
      aria-hidden
      className={cn(
        'grid flex-none place-items-center rounded-full border-surface shadow-[0_1px_3px_rgb(0_0_0/0.35)]',
        light(color) ? 'text-ink' : 'text-white',
        className,
      )}
      style={{ backgroundColor: color }}
    >
      <Bus className="size-[60%]" strokeWidth={2.25} />
    </span>
  )
}

/** Whether a colour is light enough that a white bus wouldn't show on it, as Sarı Ring's yellow is. */
function light(color: string): boolean {
  const [red, green, blue] = [1, 3, 5].map((at) => Number.parseInt(color.slice(at, at + 2), 16) / 255)
  // How bright the eye takes each of the three to be.
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue > 0.6
}
