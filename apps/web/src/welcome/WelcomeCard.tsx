import { ArrowRight, Ban } from 'lucide-react'
import { useEffect, useId, useRef, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { cn } from '../lib/cn.ts'
import { copy } from '../lib/copy.ts'
import { useWideScreen } from '../lib/wide-screen.ts'
import { GhostMark } from '../marks/GhostMark.tsx'
import { StopMark } from '../marks/StopMark.tsx'
import { TrackedMark } from '../marks/TrackedMark.tsx'
import egoBus from './bus-ego.svg'

/** The lines upstream never lists, so `data/` doesn't have them: their colours live here. */
const untracked = { turuncu: '#E06438', turkuaz: '#53B0BE' }

/** What the card's pins are in until the route data brings Mor Ring's colour: the theme's `--color-ink-3`. */
const unknownColor = '#8592a0'

const { welcome } = copy

/**
 * The welcome card, over the dimmed map: a sheet at a phone's bottom, a card in a wide screen's middle. It is
 * open at `page`, counted from 0, and `onPage` is told the page to go to. `about` adds the about page at its
 * end. Got it, which tells `onDone`, is the only way out. `color` is Mor Ring's, which the two pins on its first
 * page are in, once the page knows it.
 */
export function WelcomeCard({
  page,
  about,
  onPage,
  onDone,
  color = unknownColor,
}: {
  page: number
  about: boolean
  onPage: (page: number) => void
  onDone: () => void
  color?: string
}) {
  const wideScreen = useWideScreen()
  const id = useId()
  const card = useRef<HTMLElement>(null)
  // A screen reader starts in the card, which a keyboard can't leave: the page under it is inert.
  useEffect(() => card.current?.focus(), [])

  const pages = [
    {
      title: welcome.reading.title,
      body: (
        <ul className="flex flex-col gap-4">
          <Item icon={<TrackedMark color={color} className="size-12 border-[3px]" />} {...welcome.reading.tracked} />
          <Item icon={<GhostMark color={color} className="size-12 border-[3px]" />} {...welcome.reading.ghost} />
          <Item icon={<StopMark className="size-10" />} {...welcome.reading.stop} />
        </ul>
      ),
    },
    {
      title: welcome.missing.title,
      body: (
        <ul className="flex flex-col gap-4">
          <Item
            icon={
              // The two pins are faded as one, so the overlap doesn't show through; the ⊘ stays solid.
              <span className="relative">
                <span className="flex -space-x-6 opacity-70">
                  <TrackedMark color={untracked.turuncu} className="size-10 border-[2.5px]" />
                  <TrackedMark color={untracked.turkuaz} className="size-10 border-[2.5px]" />
                </span>
                <Ban
                  aria-hidden
                  className="absolute -right-1 -bottom-1 size-5 rounded-full bg-surface text-ink-2"
                  strokeWidth={2.5}
                />
              </span>
            }
            {...welcome.missing.untracked}
            block
          />
          <Item icon={<img src={egoBus} alt="" className="w-16" />} {...welcome.missing.ego} block />
        </ul>
      ),
    },
    ...(about ? [{ title: welcome.about.title, body: <About /> }] : []),
  ]
  const last = page === pages.length - 1

  return createPortal(
    <div
      className={cn(
        'fixed inset-0 z-50 flex bg-ink/40 backdrop-blur-[2px]',
        wideScreen ? 'items-center justify-center' : 'items-end',
      )}
    >
      <section
        ref={card}
        role="dialog"
        aria-modal
        aria-labelledby={`${id}-${page}`}
        tabIndex={-1}
        className={cn(
          'w-full bg-surface px-5 pt-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-sheet outline-none',
          wideScreen ? 'max-w-[420px] rounded-[18px]' : 'rounded-t-[18px]',
        )}
      >
        {/* The pages lie on one another, the hidden ones too, so the card is as tall as the tallest page it
            shows, and its buttons don't move between them. */}
        <div className="grid">
          {pages.map(({ title, body }, at) => (
            <div
              key={title}
              aria-hidden={at !== page}
              style={at === page ? undefined : { visibility: 'hidden' }}
              className="col-start-1 row-start-1 flex flex-col"
            >
              <h2 id={`${id}-${at}`} className="text-lg font-semibold">
                {title}
              </h2>
              <div className="mt-4 flex flex-1 flex-col">{body}</div>
            </div>
          ))}
        </div>
        <div className="mt-5 flex items-center gap-3">
          <div className="flex flex-1 gap-1.5">
            {pages.map(({ title }, at) => (
              <button
                type="button"
                key={title}
                aria-label={welcome.dot(at + 1)}
                aria-current={at === page ? 'step' : undefined}
                onClick={() => onPage(at)}
                className={cn('h-2 rounded-full transition-all', at === page ? 'w-6 bg-accent' : 'w-2 bg-line')}
              />
            ))}
          </div>
          {page > 0 && (
            <button
              type="button"
              onClick={() => onPage(page - 1)}
              className="rounded-full px-4 py-3 text-[15px] font-semibold text-ink-2"
            >
              {welcome.back}
            </button>
          )}
          <button
            type="button"
            onClick={() => (last ? onDone() : onPage(page + 1))}
            className="flex min-w-[132px] items-center justify-center gap-1.5 rounded-full bg-accent px-5 py-3 text-[15px] font-semibold text-white"
          >
            {last ? welcome.done : welcome.next}
            {!last && <ArrowRight size={16} aria-hidden />}
          </button>
        </div>
      </section>
    </div>,
    document.body,
  )
}

/** One item of a page: a mark at its left, and what it says, `lead` standing out. `block` puts `lead` on a line of its own. */
function Item({ icon, lead, rest, block }: { icon: ReactNode; lead: string; rest: string; block?: boolean }) {
  return (
    <li className="flex items-center gap-3.5 text-[14px] text-pretty text-ink-2">
      <span className="flex w-16 flex-none justify-center">{icon}</span>
      <p>
        <strong className={cn('font-semibold text-ink', block && 'block')}>{lead}</strong>
        {block ? rest : ` ${rest}`}
      </p>
    </li>
  )
}

/** The about page, last in the card the ? opens: that the page is no one's but its maker's, and at its foot the map's credits. */
function About() {
  const { unofficial, estimated, credits } = welcome.about
  return (
    <div className="flex flex-1 flex-col gap-3 text-[14px] text-pretty text-ink-2">
      <p>
        <strong className="font-semibold text-ink">{unofficial.lead}</strong> {unofficial.rest}
      </p>
      <p>{estimated}</p>
      <p className="mt-auto border-t border-line pt-3 text-[12.5px] text-ink-3">
        {credits.map} <Credit href="https://openfreemap.org">{credits.openFreeMap}</Credit>,{' '}
        <Credit href="https://openmaptiles.org">{credits.openMapTiles}</Credit>, {credits.dataFrom}{' '}
        <Credit href="https://www.openstreetmap.org/copyright">{credits.openStreetMap}</Credit> {credits.contributors}
      </p>
    </div>
  )
}

/** One of the map's credits: a link that opens in a tab of its own. */
function Credit({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="whitespace-nowrap text-ink-2 underline underline-offset-2"
    >
      {children}
    </a>
  )
}
