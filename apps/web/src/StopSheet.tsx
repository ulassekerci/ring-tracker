import type { RouteStop } from '@ring/types'
import { SheetFrame } from './SheetFrame.tsx'

/** A stop's sheet, under the map. It has the stop's name and nothing to list yet. */
export function StopSheet({ stop, onClose }: { stop: RouteStop; onClose: () => void }) {
  return <SheetFrame title={stop.name} onClose={onClose} />
}
