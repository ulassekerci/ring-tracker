import type { RouteStop } from '@ring/types'
import { useEffect, useState } from 'react'
import { Marker, useMap } from 'react-map-gl/maplibre'
import { cn } from '../lib/cn.ts'

/** From this zoom on, a stop's sign shows its D. */
const near = 15.5

/**
 * A sign for each stop there is. `selected` is the stop whose sign stands out, and `onStop` is told the stop
 * whose sign is tapped.
 */
export function StopSigns({
  stops,
  selected,
  onStop,
}: {
  stops: Record<string, RouteStop>
  selected?: string
  onStop: (stop: string) => void
}) {
  const close = useZoom() >= near
  return Object.entries(stops).map(([id, stop]) => (
    <Sign key={id} stop={stop} close={close} selected={id === selected} onTap={() => onStop(id)} />
  ))
}

/** The map's zoom, as it changes. */
function useZoom() {
  const map = useMap().current
  const [zoom, setZoom] = useState(() => map?.getZoom() ?? 0)

  useEffect(() => {
    if (!map) return
    const onZoom = () => setZoom(map.getZoom())
    onZoom()
    map.on('zoom', onZoom)
    return () => void map.off('zoom', onZoom)
  }, [map])

  return zoom
}

/**
 * A stop's sign: a teal square with a white D, as on Turkey's bus stop signs ("Durak"), centred on the stop,
 * where every vehicle's pin is round. From further out than `close` it is a small square with no D. A selected
 * one is a size up, always has its D, and has a teal ring outside its white edge.
 */
function Sign({
  stop,
  close,
  selected,
  onTap,
}: {
  stop: RouteStop
  close: boolean
  selected: boolean
  onTap: () => void
}) {
  const lettered = close || selected
  return (
    // A pin is over every sign, and a sign it covers stays where it is: the stop finder finds it.
    <Marker longitude={stop.lng} latitude={stop.lat} style={{ zIndex: selected ? 1 : 0 }}>
      {/* The button is the finger-sized target, around a sign that is smaller, and it grows with the sign. */}
      <button
        type="button"
        aria-label={stop.name}
        aria-current={selected || undefined}
        onClick={onTap}
        className={cn('grid place-items-center', lettered ? 'size-11' : 'size-7')}
      >
        <span
          className={cn(
            'grid place-items-center rounded-[5px] bg-accent shadow-[0_0_0_2px_#fff,0_1px_4px_rgb(0_0_0/0.4)]',
            lettered ? 'size-6' : 'size-3',
            selected &&
              'size-8 rounded-md shadow-[0_0_0_2px_#fff,0_0_0_4.5px_var(--color-accent),0_2px_6px_rgb(0_0_0/0.4)]',
          )}
        >
          {lettered && (
            <span className={cn('leading-none font-extrabold text-white', selected ? 'text-[19px]' : 'text-[15px]')}>
              D
            </span>
          )}
        </span>
      </button>
    </Marker>
  )
}
