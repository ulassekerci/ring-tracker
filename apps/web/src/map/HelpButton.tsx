import { QuestionMark } from 'lucide-react'
import type { IControl } from 'maplibre-gl'
import { createPortal } from 'react-dom'
import { useControl } from 'react-map-gl/maplibre'
import { copy } from '../lib/copy.ts'

/** A control of the map's own that holds whatever React puts in it. */
class Holder implements IControl {
  readonly container = Object.assign(document.createElement('div'), {
    className: 'maplibregl-ctrl maplibregl-ctrl-group',
  })
  onAdd() {
    return this.container
  }
  onRemove() {
    this.container.remove()
  }
}

/**
 * The ? that opens the welcome card again: one of the map's own buttons, in their look, under the ones added
 * before it in the top right corner. `onClick` is told when it is tapped.
 */
export function HelpButton({ onClick }: { onClick: () => void }) {
  const holder = useControl(() => new Holder(), { position: 'top-right' })
  return createPortal(
    <button type="button" onClick={onClick} title={copy.welcome.help} aria-label={copy.welcome.help}>
      <QuestionMark size={20} aria-hidden className="mx-auto" />
    </button>,
    holder.container,
  )
}
