// PROTOTYPE, throwaway. A stop's marker on the real map.
// Round 1 asked what makes our stops read as bus stops once OSM's own bus stops are gone from the basemap, and
// picked the square sign over a sign on a pole and a chip with the stop's name. Round 2 asked which colour the
// sign is, and tried zooming in on a tapped stop that another stop is close to, such as the one across the road.
// Round 3 kept the teal sign and asked how the favicon's bus sits on it. Round 4 put the bus against the D of
// Turkey's own bus stop sign ("Durak"), and kept the teal sign with a white D. Round 5 asked how a selected sign
// stands out, and kept it teal, a size up, with a teal ring outside its white edge. Round 6 moved a sign that a
// bus's pin covers aside, and dropped it: the signs stay on their stops, and a covered one is found by the search.
import type { RouteStop } from '@ring/types'
import type { ExpressionSpecification, StyleSpecification } from 'maplibre-gl'
import { useEffect, useState } from 'react'
import { Marker, useMap } from 'react-map-gl/maplibre'
import { cn } from './cn.ts'
import { PrototypeSwitcher } from './PrototypeSwitcher.tsx'

/** From this zoom on, a stop's sign shows its D. */
const near = 15.5
/** How far apart, in px, a tapped stop is put from the stop closest to it. */
const apart = 48
/** The map's own most. */
const maxZoom = 18

/** The basemap with OSM's bus stops left out. Its other transit, such as the metro, stays. */
export function withoutOsmBusStops(style: StyleSpecification): StyleSpecification {
  const notBus: ExpressionSpecification = ['!=', ['get', 'class'], 'bus']
  return {
    ...style,
    layers: style.layers.map((layer) =>
      layer.type === 'symbol' && 'source-layer' in layer && layer['source-layer'] === 'poi'
        ? { ...layer, filter: ['all', (layer.filter ?? true) as ExpressionSpecification, notBus] }
        : layer,
    ),
  }
}

/** A tap on a stop's sign, with the zoom the map goes to, if it zooms in. */
export type Tap = { stop: string; zoom?: number }

type Props = {
  stops: Record<string, RouteStop>
  selected?: string
  onStop: (stop: string) => void
  onTap: (tap: Tap) => void
}

/** Every stop's sign, with the switcher as a readout. */
export function StopMarkers({ stops, selected, onStop, onTap }: Props) {
  const zoom = useZoom()
  const [last, setLast] = useState<string>()
  return (
    <>
      {Object.entries(stops).map(([id, stop]) => (
        <Sign
          key={id}
          stop={stop}
          zoom={zoom}
          selected={id === selected}
          onTap={() => {
            const to = zoomToPart(id, stops, zoom)
            setLast(`${stop.name}: ${to === undefined ? 'no zoom' : `zoom ${zoom.toFixed(1)} → ${to.toFixed(1)}`}`)
            onTap({ stop: id, zoom: to })
            onStop(id)
          }}
        />
      ))}
      <PrototypeSwitcher
        variants={{ B: 'Teal, ringed' }}
        current="B"
        note={last ? `tapped ${last}` : `zoom ${zoom.toFixed(1)} · D ${zoom >= near ? 'on' : `at ${near}`}`}
      />
    </>
  )
}

/**
 * The zoom at which the stop `id` is `apart` px from the stop closest to it, where that is closer than the map
 * is now and no further in than it goes. Undefined where the closest stop is far enough already.
 */
function zoomToPart(id: string, stops: Record<string, RouteStop>, zoom: number): number | undefined {
  const stop = stops[id]!
  const closest = Math.min(
    ...Object.entries(stops)
      .filter(([other]) => other !== id)
      .map(([, other]) => metres(stop, other)),
  )
  // MapLibre's tiles are 512 px: at zoom z a px is 78271.517 · cos(lat) / 2^z metres.
  const needed = Math.log2((apart * 78271.517 * Math.cos((stop.lat * Math.PI) / 180)) / closest)
  return needed > zoom ? Math.min(needed, maxZoom) : undefined
}

/** How far apart two stops are, in metres, near enough for a campus. */
function metres(a: RouteStop, b: RouteStop) {
  const east = (a.lng - b.lng) * 111_320 * Math.cos((a.lat * Math.PI) / 180)
  const north = (a.lat - b.lat) * 110_574
  return Math.hypot(east, north)
}

/** The map's zoom, as it changes. */
function useZoom() {
  const map = useMap().current
  const [zoom, setZoom] = useState(() => map?.getZoom() ?? 14)
  useEffect(() => {
    if (!map) return
    Object.assign(window, { _map: map.getMap() })
    const onZoom = () => setZoom(map.getZoom())
    onZoom()
    map.on('zoom', onZoom)
    return () => void map.off('zoom', onZoom)
  }, [map])
  return zoom
}

/**
 * A teal square road sign with a D on it, centred on the stop, where every vehicle's pin is round.
 * Zoomed out it is a small square. A selected one is a size up, with a teal ring.
 */
function Sign({
  stop,
  zoom,
  selected,
  onTap,
}: {
  stop: RouteStop
  zoom: number
  selected: boolean
  onTap: () => void
}) {
  const close = zoom >= near || selected
  return (
    <Marker longitude={stop.lng} latitude={stop.lat} style={{ zIndex: selected ? 1 : 0 }}>
      <button
        type="button"
        aria-label={stop.name}
        aria-current={selected || undefined}
        onClick={onTap}
        className={cn('grid place-items-center', close ? 'size-11' : 'size-7')}
      >
        <span
          className={cn(
            'grid place-items-center rounded-[5px] bg-accent shadow-[0_0_0_2px_#fff,0_1px_4px_rgb(0_0_0/0.4)]',
            close ? 'size-6' : 'size-3',
            selected &&
              'size-8 rounded-md shadow-[0_0_0_2px_#fff,0_0_0_4.5px_var(--color-accent),0_2px_6px_rgb(0_0_0/0.4)]',
          )}
        >
          {close && (
            <span className={cn('leading-none font-extrabold text-white', selected ? 'text-[19px]' : 'text-[15px]')}>D</span>
          )}
        </span>
      </button>
    </Marker>
  )
}
