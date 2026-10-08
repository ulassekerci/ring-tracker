import type { RouteStop } from '@ring/types'
import { CloseButton } from './CloseButton.tsx'

/** A stop's sheet, under the map. It has the stop's name and nothing to list yet. */
export function StopSheet({ stop, onClose }: { stop: RouteStop; onClose: () => void }) {
  return (
    <section className="max-h-[58%] flex-none overflow-y-auto rounded-t-[18px] bg-surface px-4 pt-2.5 pb-4 shadow-sheet">
      <div className="mx-auto mb-2.5 h-1 w-9 rounded-sm bg-line" />
      <div className="flex items-start gap-2.5">
        <h2 className="min-w-0 flex-1 text-base font-semibold text-balance">{stop.name}</h2>
        <CloseButton onClick={onClose} />
      </div>
    </section>
  )
}
