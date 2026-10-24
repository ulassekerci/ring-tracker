// PROTOTYPE, throwaway: the floating bar that flips between a prototype's variants, kept in `?variant=`.
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useEffect, useSyncExternalStore } from 'react'

const changed = 'prototype-variant'

const subscribe = (onChange: () => void) => {
  window.addEventListener(changed, onChange)
  window.addEventListener('popstate', onChange)
  return () => {
    window.removeEventListener(changed, onChange)
    window.removeEventListener('popstate', onChange)
  }
}

/** The variant `?variant=` names, or the first of `keys`. */
export function useVariant<Key extends string>(keys: readonly Key[]): Key {
  const asked = useSyncExternalStore(subscribe, () => new URLSearchParams(location.search).get('variant'))
  return keys.find((key) => key === asked) ?? keys[0]!
}

const choose = (key: string) => {
  const url = new URL(location.href)
  url.searchParams.set('variant', key)
  history.replaceState(null, '', url)
  window.dispatchEvent(new Event(changed))
}

/** The bar: ← and → cycle the variants, as the arrow keys do. `note` is shown under the variant's name. */
export function PrototypeSwitcher<Key extends string>({
  variants,
  current,
  note,
}: {
  variants: Record<Key, string>
  current: Key
  note?: string
}) {
  const keys = Object.keys(variants) as Key[]
  const step = (by: number) => choose(keys[(keys.indexOf(current) + by + keys.length) % keys.length]!)

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement
      if (target.closest('input, textarea, [contenteditable]')) return
      if (event.key === 'ArrowLeft') step(-1)
      if (event.key === 'ArrowRight') step(1)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  // Not in a build, and not in the tests, which count the map's buttons.
  if (!import.meta.env.DEV || import.meta.env.MODE === 'test') return null
  return (
    <div className="fixed bottom-20 left-1/2 z-50 flex -translate-x-1/2 items-center gap-1 rounded-full bg-black/85 p-1 text-white shadow-[0_4px_16px_rgb(0_0_0/0.4)] ring-2 ring-fuchsia-400">
      <button type="button" onClick={() => step(-1)} className="grid size-9 place-items-center rounded-full hover:bg-white/15">
        <ChevronLeft size={18} />
      </button>
      <div className="min-w-44 px-1 text-center leading-tight">
        <div className="text-[13px] font-semibold whitespace-nowrap">
          {current} ({variants[current]})
        </div>
        {note && <div className="text-[11px] whitespace-nowrap text-white/70 tabular-nums">{note}</div>}
      </div>
      <button type="button" onClick={() => step(1)} className="grid size-9 place-items-center rounded-full hover:bg-white/15">
        <ChevronRight size={18} />
      </button>
    </div>
  )
}
