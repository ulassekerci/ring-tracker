import { Ghost } from 'lucide-react'
import { SectionMark } from './SectionMark.tsx'

/**
 * What says "ghost bus", as a pin and as an icon: a ghost on its section's colour. `color` is that colour, as
 * `#RRGGBB`.
 */
export function GhostMark({ color, className }: { color: string; className?: string }) {
  return (
    <SectionMark color={color} className={className}>
      <Ghost className="size-[60%]" strokeWidth={2.25} />
    </SectionMark>
  )
}
