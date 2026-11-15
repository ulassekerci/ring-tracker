import type { RouteStop } from '@ring/types'
import { useMemo, useState } from 'react'
import { CloseButton } from './CloseButton.tsx'
import { cn } from '../lib/cn.ts'
import { copy } from '../lib/copy.ts'
import { useWideScreen } from '../lib/wide-screen.ts'

/**
 * A text as the search compares it, so that a rider can type a name on any keyboard: lower case as Turkish has
 * it, the dotless ı as i, and every letter without its dots, tail or breve.
 */
const fold = (text: string) =>
  text
    .toLocaleLowerCase('tr')
    .replaceAll('ı', 'i')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')

/**
 * The stop finder's search: a field and every stop whose name holds what is typed in it. It covers a phone's
 * page, and is a card over a wide screen's map.
 */
export function StopFinder({
  stops,
  onPick,
  onClose,
}: {
  stops: Record<string, RouteStop>
  onPick: (stop: string) => void
  onClose: () => void
}) {
  const wideScreen = useWideScreen()
  const [typed, setTyped] = useState('')
  const byName = useMemo(
    () =>
      Object.entries(stops)
        .map(([id, { name }]) => ({ id, name, folded: fold(name) }))
        .sort((a, b) => a.name.localeCompare(b.name, 'tr')),
    [stops],
  )
  const wanted = fold(typed.trim())
  const results = byName.filter(({ folded }) => folded.includes(wanted))

  return (
    <div
      className={cn(
        'flex flex-col bg-surface',
        wideScreen ? 'min-h-0 rounded-[18px] shadow-sheet' : 'absolute inset-0 z-10',
      )}
    >
      <div className="flex items-center gap-2.5 px-4 pt-4 pb-1.5">
        <input
          type="search"
          value={typed}
          onChange={(event) => setTyped(event.target.value)}
          placeholder={copy.finder.search}
          aria-label={copy.finder.search}
          autoComplete="off"
          autoFocus
          // The browser's own × in a search field would sit next to the one that closes the search.
          className="min-w-0 flex-1 appearance-none rounded-[10px] border border-line bg-surface-2 px-3 py-2.5 text-[17px] text-ink [&::-webkit-search-cancel-button]:appearance-none"
        />
        <CloseButton onClick={onClose} />
      </div>
      {results.length > 0 ? (
        <ul className="min-h-0 flex-1 overflow-y-auto px-4 pb-4">
          {results.map(({ id, name }) => (
            <li key={id} className="border-t border-line first:border-t-0">
              <button type="button" onClick={() => onPick(id)} className="w-full px-1 py-[11px] text-left">
                {name}
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="px-4 py-3.5 text-[13.5px] text-ink-2">{copy.finder.none}</p>
      )}
    </div>
  )
}
