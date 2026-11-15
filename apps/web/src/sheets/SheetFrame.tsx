import type { ReactNode } from 'react'
import { cn } from '../lib/cn.ts'
import { CloseButton } from './CloseButton.tsx'
import { useWideScreen } from '../lib/wide-screen.ts'

/**
 * What a sheet has around what it says: its title, a line of status under that when the sheet has one, and the
 * × that closes it. On a phone it lies over the bottom of the map, and on a wide screen it is a card over it.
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
  const wideScreen = useWideScreen()
  return (
    <section
      className={cn(
        'min-h-0 overflow-y-auto bg-surface px-4 pb-4 shadow-sheet',
        wideScreen ? 'rounded-[18px]' : 'rounded-t-[18px]',
      )}
    >
      {/* The title and × stay at the top of the sheet as what is under them scrolls, over a line as wide as the
          sheet. */}
      <header className="sticky top-0 z-10 -mx-4 flex items-center gap-2.5 border-b border-line/50 bg-surface px-4 py-4">
        <div className="min-w-0 flex-1">
          <h2 className="flex items-center gap-2 text-base font-semibold text-balance">{title}</h2>
          {status !== undefined && <p className="mt-0.5 text-xs text-ink-3">{status}</p>}
        </div>
        <CloseButton onClick={onClose} />
      </header>
      {children}
    </section>
  )
}
