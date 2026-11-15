import { X } from 'lucide-react'
import { copy } from '../lib/copy.ts'

/** The × of a sheet. */
export function CloseButton({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={copy.close}
      className="grid size-8 flex-none place-items-center rounded-full bg-surface-2 text-ink-2"
    >
      <X size={18} aria-hidden />
    </button>
  )
}
