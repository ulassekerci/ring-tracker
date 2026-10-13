import type { RouteStop } from '@ring/types'
import type { LngLatBoundsLike, StyleSpecification } from 'maplibre-gl'
// MapLibre looks for its worker next to its own file, which is nowhere once the page is bundled.
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'
import { useEffect, useMemo } from 'react'
import { GeolocateControl, Layer, Map, Marker, NavigationControl, Source, useMap } from 'react-map-gl/maplibre'
import basemap from './basemap-style.json'
import { cn } from './cn.ts'
import { routeLeft } from './path.ts'
import { VehicleMarker } from './VehicleMarker.tsx'
import { tripOf } from './vehicles.ts'
import type { ShownVehicle } from './vehicles.ts'

/** The campus, corner to corner: what the map shows when it opens, before it knows of any stop. */
const campus: LngLatBoundsLike = [
  [32.7655, 39.8845],
  [32.791, 39.9075],
]

/** The theme's ink, which a layer of the map can't read from the page's styles. */
const ink = '#172026'

/** How a route line's ends and corners are drawn. */
const rounded = { 'line-cap': 'round', 'line-join': 'round' } as const

/**
 * What a vehicle's pin is kept by from one answer to the next. A trip's pin is its own: a tracked bus that loses
 * its tracking turns its pin into the ghost bus's, and back. A vehicle's next trip gets a new one, which glides
 * from nowhere, and so does a ghost bus that never started once a vehicle starts it.
 */
const pinOf = (vehicle: ShownVehicle) => {
  const trip = tripOf(vehicle)
  return trip === undefined ? vehicle.id : `trip ${trip}`
}

/**
 * The map, filling what it is given, with a dot for each stop there is and a pin for each vehicle. `selected`
 * is the stop whose dot stands out, and `onStop` is told the stop whose dot is tapped. `selectedVehicle` is the
 * id of the vehicle whose pin has a ring, and `onVehicle` is told the id of the vehicle whose pin is tapped. Of
 * a tracked or ghost bus that is selected, the map draws what is left of its section, and of a waiting bus the
 * first section of its departure. Pins are grey while `stale`, and stay where they are. `ahead` is how far
 * the backend's clock is ahead of the phone's, in ms: a pin that moves between answers reads the time from it.
 * `coveredLeft` is how much of the map, from its left edge, a card over it covers, in px.
 */
export function CampusMap({
  stops = {},
  selected,
  onStop,
  vehicles = [],
  selectedVehicle,
  onVehicle,
  stale = false,
  ahead = 0,
  coveredLeft = 0,
}: {
  stops?: Record<string, RouteStop>
  selected?: string
  onStop: (stop: string) => void
  vehicles?: ShownVehicle[]
  selectedVehicle?: string
  onVehicle: (id: string) => void
  stale?: boolean
  ahead?: number
  coveredLeft?: number
}) {
  const followed = vehicles.find(({ id }) => id === selectedVehicle)
  // A waiting bus is at the start of its departure's line, wherever it is on the map.
  const [line, place] =
    followed?.kind === 'tracked' || followed?.kind === 'ghost'
      ? [followed.line, followed.place]
      : followed?.kind === 'waiting'
        ? [followed.line, 0]
        : []
  /**
   * What is left of the section the selected vehicle is on, in the section's colour: the only route line the
   * map draws. A waiting bus has the whole of its departure's first section left. It is drawn again only when
   * the vehicle's place along its line changes.
   */
  const route = useMemo(() => (line && place !== undefined ? routeLeft(line, place) : undefined), [line, place])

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
      <Centred on={selected === undefined ? undefined : stops[selected]} coveredLeft={coveredLeft} />
      <NavigationControl position="top-right" showCompass={false} />
      <GeolocateControl position="top-right" positionOptions={{ enableHighAccuracy: true }} trackUserLocation />
      {route && (
        <Source type="geojson" data={route}>
          {/* A dark edge under the line keeps a pale section, as Sarı Ring is, apart from the map. */}
          <Layer type="line" layout={rounded} paint={{ 'line-color': ink, 'line-width': 6.5, 'line-opacity': 0.55 }} />
          <Layer type="line" layout={rounded} paint={{ 'line-color': ['get', 'color'], 'line-width': 4 }} />
        </Source>
      )}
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
      {vehicles.map((vehicle) => (
        <VehicleMarker
          key={pinOf(vehicle)}
          vehicle={vehicle}
          selected={vehicle.id === selectedVehicle}
          stale={stale}
          ahead={ahead}
          onVehicle={onVehicle}
        />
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
 * Brings the selected stop to the middle of what the map shows clear of a card over it. A phone's sheet takes
 * the lower part of the screen from the map, and a stop picked in the stop finder can be anywhere.
 */
function Centred({ on, coveredLeft }: { on?: RouteStop; coveredLeft: number }) {
  const map = useMap().current
  const [lng, lat] = [on?.lng, on?.lat]

  useEffect(() => {
    if (lng !== undefined && lat !== undefined)
      map?.easeTo({ center: [lng, lat], padding: { top: 0, right: 0, bottom: 0, left: coveredLeft } })
  }, [map, lng, lat, coveredLeft])

  return null
}
