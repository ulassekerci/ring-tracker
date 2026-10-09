import type { LiveVehicle, RouteStop } from '@ring/types'
import type { LngLatBoundsLike, StyleSpecification } from 'maplibre-gl'
// MapLibre looks for its worker next to its own file, which is nowhere once the page is bundled.
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'
import { useEffect } from 'react'
import { GeolocateControl, Map, Marker, NavigationControl, useMap } from 'react-map-gl/maplibre'
import basemap from './basemap-style.json'
import { cn } from './cn.ts'
import { copy } from './copy.ts'
import { UnmatchedMark } from './UnmatchedMark.tsx'

/** The campus, corner to corner: what the map shows when it opens, before it knows of any stop. */
const campus: LngLatBoundsLike = [
  [32.7655, 39.8845],
  [32.791, 39.9075],
]

/**
 * The map, filling what it is given, with a dot for each stop there is and a pin for each vehicle. `selected`
 * is the stop whose dot stands out, and `onStop` is told the stop whose dot is tapped. `selectedVehicle` is the
 * plate of the vehicle whose pin has a ring, and `onVehicle` is told the plate of the vehicle whose pin is
 * tapped. Pins are grey while `stale`.
 */
export function CampusMap({
  stops = {},
  selected,
  onStop,
  vehicles = [],
  selectedVehicle,
  onVehicle,
  stale = false,
}: {
  stops?: Record<string, RouteStop>
  selected?: string
  onStop: (stop: string) => void
  vehicles?: LiveVehicle[]
  selectedVehicle?: string
  onVehicle: (plate: string) => void
  stale?: boolean
}) {
  return (
    <Map
      mapStyle={basemap as StyleSpecification}
      workerUrl={workerUrl}
      initialViewState={{ bounds: campus, fitBoundsOptions: { padding: 24 } }}
      minZoom={11}
      maxZoom={18}
      maxPitch={0}
      dragRotate={false}
      attributionControl={{ compact: true }}
    >
      <Behaviour />
      <Centred on={selected === undefined ? undefined : stops[selected]} />
      <NavigationControl position="top-right" showCompass={false} />
      <GeolocateControl position="top-right" positionOptions={{ enableHighAccuracy: true }} trackUserLocation />
      {Object.entries(stops).map(([id, stop]) => (
        <Marker key={id} longitude={stop.lng} latitude={stop.lat} style={{ zIndex: id === selected ? 1 : 0 }}>
          {/* The button is the finger-sized target, around a dot that is smaller. */}
          <button
            type="button"
            aria-label={stop.name}
            aria-current={id === selected || undefined}
            onClick={() => onStop(id)}
            className="grid size-7 place-items-center"
          >
            <span
              className={cn(
                'block size-2.5 rounded-full border-2 border-ink-2 bg-surface',
                id === selected && 'size-[18px] border-4 border-accent shadow-[0_0_0_3px_rgb(14_111_122/0.25)]',
              )}
            />
          </button>
        </Marker>
      ))}
      {vehicles.map(({ plate, lat, lng }) => (
        <Marker key={plate} longitude={lng} latitude={lat} style={{ zIndex: plate === selectedVehicle ? 3 : 2 }}>
          <button
            type="button"
            aria-label={copy.unmatched.pin(plate)}
            aria-current={plate === selectedVehicle || undefined}
            data-stale={stale}
            onClick={() => onVehicle(plate)}
            className="grid size-[42px] place-items-center data-[stale=true]:opacity-50 data-[stale=true]:grayscale"
          >
            <UnmatchedMark
              className={cn(
                'size-[30px] border-[3px] text-sm',
                plate === selectedVehicle && 'shadow-[0_0_0_3px_var(--color-accent),0_2px_6px_rgb(0_0_0/0.35)]',
              )}
            />
          </button>
        </Marker>
      ))}
    </Map>
  )
}

/** How the map behaves that the `Map` above has no prop for. Only a child of it can reach the map. */
function Behaviour() {
  const map = useMap().current

  useEffect(() => {
    if (!map) return
    // Two fingers zoom the map and don't turn it: it has no compass to turn it back with.
    map.getMap().touchZoomRotate.disableRotation()
    map.getMap().keyboard.disableRotation()

    // The credit starts as its ⓘ button. On a phone MapLibre opens it until the map is first dragged, over the
    // stop finder's pill, so it is closed here the way a drag closes it.
    const credit = map.getContainer().querySelector('.maplibregl-ctrl-attrib')
    if (!credit) return
    const close = () => {
      if (!credit.classList.contains('maplibregl-compact-show')) return
      credit.classList.remove('maplibregl-compact-show')
      opened.disconnect()
    }
    const opened = new MutationObserver(close)
    opened.observe(credit, { attributeFilter: ['class'] })
    close()
    return () => opened.disconnect()
  }, [map])

  return null
}

/**
 * Brings the selected stop to the middle of the map. A sheet takes the lower part of the screen from the map,
 * and a stop picked in the stop finder can be anywhere.
 */
function Centred({ on }: { on?: RouteStop }) {
  const map = useMap().current
  const [lng, lat] = [on?.lng, on?.lat]

  useEffect(() => {
    if (lng !== undefined && lat !== undefined) map?.easeTo({ center: [lng, lat] })
  }, [map, lng, lat])

  return null
}
