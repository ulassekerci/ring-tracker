import type { ReactNode } from 'react'
import { cn } from './cn.ts'
import { CloseButton } from './CloseButton.tsx'
import { sheetsMove } from './SheetMotion.prototype.tsx'
import { useWideScreen } from './wide-screen.ts'

/**
 * What a sheet under the map has around what it says: its title, a line of status under that when the sheet
 * has one, and the × that closes it. On a wide screen it is a card over the map.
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
  // PROTOTYPE: when sheets move, a phone's sheet is in a box over the map that holds its most height.
  const overMap = sheetsMove
  return (
    <section
      className={cn(
        'overflow-y-auto bg-surface px-4 pb-4 shadow-sheet',
        wideScreen ? 'min-h-0 rounded-[18px]' : overMap ? 'min-h-0 rounded-t-[18px]' : 'max-h-[58%] flex-none rounded-t-[18px]',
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
