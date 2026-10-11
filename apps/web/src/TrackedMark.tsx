import { Bus } from 'lucide-react'
import { SectionMark } from './SectionMark.tsx'

/**
 * What says "tracked", as a pin and as an icon: a bus on its section's colour. `color` is that colour, as
 * `#RRGGBB`.
 */
export function TrackedMark({ color, className }: { color: string; className?: string }) {
  return (
    <SectionMark color={color} className={className}>
      <Bus className="size-[60%]" strokeWidth={2.25} />
    </SectionMark>
  )
}
