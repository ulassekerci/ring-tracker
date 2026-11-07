import type { RouteStop } from '@ring/types'
import type { ExpressionSpecification, LngLatBoundsLike, StyleSpecification } from 'maplibre-gl'
// MapLibre looks for its worker next to its own file, which is nowhere once the page is bundled.
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'
import { useEffect, useMemo } from 'react'
import type { RefObject } from 'react'
import { GeolocateControl, Layer, Map, NavigationControl, Source, useMap } from 'react-map-gl/maplibre'
import basemap from './basemap-style.json'
import { routeLeft } from './path.ts'
import { StopSigns } from './StopSigns.tsx'
import { VehicleMarker } from './VehicleMarker.tsx'
import { tripOf } from './vehicles.ts'
import type { ShownVehicle } from './vehicles.ts'

/** The campus, corner to corner: what the map shows when it opens, before it knows of any stop. */
const campus: LngLatBoundsLike = [
  [32.7655, 39.8845],
  [32.791, 39.9075],
]

/** The map's own most. */
const maxZoom = 18

/** How far apart, in px, a selected stop is put from the stop closest to it, where they are closer. */
const apart = 48

/**
 * The basemap with its own bus stops left out, so every bus stop on the map is one of ours. Its other transit,
 * such as the metro, stays.
 */
const style: StyleSpecification = (() => {
  const { layers, ...rest } = basemap as StyleSpecification
  const notBus: ExpressionSpecification = ['!=', ['get', 'class'], 'bus']
  return {
    ...rest,
    layers: layers.map((layer) =>
      layer.type === 'symbol' && layer['source-layer'] === 'poi'
        ? { ...layer, filter: ['all', (layer.filter ?? true) as ExpressionSpecification, notBus] }
        : layer,
    ),
  }
})()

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
 * The map, filling what it is given, with a sign for each stop there is and a pin for each vehicle. `selected`
 * is the stop whose sign stands out, and `onStop` is told the stop whose sign is tapped. `selectedVehicle` is the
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
  coveredBottom,
  pickedOnMap,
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
  /** PROTOTYPE: a sheet over the bottom of the map, whose height the map keeps its stop clear of. */
  coveredBottom?: RefObject<HTMLElement | null>
  /**
   * PROTOTYPE: whether the selected stop was tapped on the map, as opposed to picked in the stop finder. Given, a
   * tapped stop moves the map only as far as it takes to be seen, and a picked one is centred without zooming.
   */
  pickedOnMap?: RefObject<boolean>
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
  const stop = selected === undefined ? undefined : stops[selected]
  /** How far the selected stop is from the stop closest to it, in metres. */
  const closest = useMemo(() => {
    if (!stop) return undefined
    return Math.min(
      ...Object.entries(stops)
        .filter(([id]) => id !== selected)
        .map(([, other]) => metres(stop, other)),
    )
  }, [stop, selected, stops])

  return (
    <Map
      mapStyle={style}
      workerUrl={workerUrl}
      initialViewState={{ bounds: campus, fitBoundsOptions: { padding: 24 } }}
      minZoom={11}
      maxZoom={maxZoom}
      maxPitch={0}
      dragRotate={false}
      attributionControl={{ compact: true }}
    >
      <Behaviour />
      <Centred
        on={stop}
        closest={closest}
        coveredLeft={coveredLeft}
        coveredBottom={coveredBottom}
        pickedOnMap={pickedOnMap}
      />
      <NavigationControl position="top-right" showCompass={false} />
      <GeolocateControl position="top-right" positionOptions={{ enableHighAccuracy: true }} trackUserLocation />
      {route && (
        <Source type="geojson" data={route}>
          {/* A dark edge under the line keeps a pale section, as Sarı Ring is, apart from the map. */}
          <Layer type="line" layout={rounded} paint={{ 'line-color': ink, 'line-width': 6.5, 'line-opacity': 0.55 }} />
          <Layer type="line" layout={rounded} paint={{ 'line-color': ['get', 'color'], 'line-width': 4 }} />
        </Source>
      )}
      <StopSigns stops={stops} selected={selected} onStop={onStop} />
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
 * the lower part of the screen from the map, and a stop picked in the stop finder can be anywhere. Where the
 * stop closest to it, `closest` m away, is under `apart` px away, the map also zooms in until it is `apart` px
 * away, up to the map's own most. The map never zooms out here.
 */
function Centred({
  on,
  closest = Infinity,
  coveredLeft,
  coveredBottom,
  pickedOnMap,
}: {
  on?: RouteStop
  closest?: number
  coveredLeft: number
  coveredBottom?: RefObject<HTMLElement | null>
  pickedOnMap?: RefObject<boolean>
}) {
  const map = useMap().current
  const [lng, lat] = [on?.lng, on?.lat]

  useEffect(() => {
    if (lng === undefined || lat === undefined || !map) return
    // The sheet that opens with the stop has just made a phone's map shorter, and MapLibre learns of that a
    // frame later. A move that starts before then keeps the old height to its end, which puts the stop as far
    // down as the middle of the whole screen, under the sheet.
    map.resize()
    // MapLibre's tiles are 512 px: at zoom z a px is 78271.517 · cos(lat) / 2^z m.
    const zoom = Math.min(Math.log2((apart * 78271.517 * Math.cos((lat * Math.PI) / 180)) / closest), maxZoom)
    const bottom = coveredBottom?.current?.offsetHeight ?? 0
    const zoomsIn = zoom > map.getZoom()
    if (pickedOnMap && !(pickedOnMap.current && zoomsIn)) {
      if (!pickedOnMap.current) {
        // PROTOTYPE: a stop picked in the stop finder can be anywhere. It is centred, at the zoom the map is at.
        map.easeTo({ center: [lng, lat], padding: { top: 0, right: 0, bottom, left: coveredLeft } })
        return
      }
      // PROTOTYPE: a stop tapped on the map was seen already. The map moves only if the sheet or the card would
      // cover it, and then only until it is `apart` px clear of their edge and of the map's.
      const { clientWidth: width, clientHeight: height } = map.getContainer()
      const { x, y } = map.project([lng, lat])
      const [left, right, top, low] = [coveredLeft + apart, width - apart, apart, height - bottom - apart]
      const dx = x < left ? x - left : x > right ? x - right : 0
      const dy = y < top ? y - top : y > low ? y - low : 0
      if (dx !== 0 || dy !== 0) map.panBy([dx, dy])
      return
    }
    map.easeTo({
      center: [lng, lat],
      ...(zoomsIn && { zoom }),
      padding: { top: 0, right: 0, bottom, left: coveredLeft },
    })
  }, [map, lng, lat, closest, coveredLeft, coveredBottom, pickedOnMap])

  return null
}

/** How far apart two stops are, in metres, near enough for a campus. */
function metres(a: RouteStop, b: RouteStop) {
  const east = (a.lng - b.lng) * 111_320 * Math.cos((a.lat * Math.PI) / 180)
  const north = (a.lat - b.lat) * 110_574
  return Math.hypot(east, north)
}
