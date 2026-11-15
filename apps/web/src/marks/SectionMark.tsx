import type { ReactNode } from 'react'
import { cn } from '../lib/cn.ts'

/**
 * A mark on a section's colour, as a pin and as an icon: what it holds shows dark on a light colour and white
 * on any other. `color` is the section's, as `#RRGGBB`.
 */
export function SectionMark({ color, className, children }: { color: string; className?: string; children: ReactNode }) {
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
      {children}
    </span>
  )
}

/** Whether a colour is light enough that a white icon wouldn't show on it, as Sarı Ring's yellow is. */
function light(color: string): boolean {
  const [red, green, blue] = [1, 3, 5].map((at) => Number.parseInt(color.slice(at, at + 2), 16) / 255)
  // How bright the eye takes each of the three to be.
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue > 0.6
}
