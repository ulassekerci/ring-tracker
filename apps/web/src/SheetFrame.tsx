import type { ReactNode } from 'react'
import { CloseButton } from './CloseButton.tsx'

/**
 * What a sheet under the map has around what it says: its title, a line of status under that when the sheet
 * has one, and the × that closes it.
 */
export function SheetFrame({
  title,
  status,
  onClose,
  children,
}: {
  title: ReactNode
  status?: string
  onClose: () => void
  children?: ReactNode
}) {
  return (
    <section className="max-h-[58%] flex-none overflow-y-auto rounded-t-[18px] bg-surface px-4 pt-2.5 pb-4 shadow-sheet">
      <div className="mx-auto mb-2.5 h-1 w-9 rounded-sm bg-line" />
      <div className="flex items-start gap-2.5">
        <div className="min-w-0 flex-1">
          <h2 className="flex items-center gap-2 text-base font-semibold text-balance">{title}</h2>
          {status !== undefined && <p className="mt-0.5 text-xs text-ink-3">{status}</p>}
        </div>
        <CloseButton onClick={onClose} />
      </div>
      {children}
    </section>
  )
}
