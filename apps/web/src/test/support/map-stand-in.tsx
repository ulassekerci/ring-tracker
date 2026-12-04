// What the page uses of react-map-gl, for tests: jsdom has no WebGL to draw a map with. The map shows what is
// put on it and nothing else.
import { useImperativeHandle, useLayoutEffect, useRef, useState } from 'react'
import type { ReactNode, Ref } from 'react'

export const Map = ({ children }: { children?: ReactNode }) => <div data-testid="map">{children}</div>

/**
 * A marker says where it is, as the real one shows it. It hands out by ref what moves it without a render, and
 * like the real one it is put back where its props say whenever it is rendered.
 */
export function Marker({
  ref,
  longitude,
  latitude,
  children,
}: {
  ref?: Ref<{ setLngLat: (to: [lng: number, lat: number]) => void }>
  longitude: number
  latitude: number
  children?: ReactNode
}) {
  const shown = useRef<HTMLDivElement>(null)
  const put = (lng: number, lat: number) => Object.assign(shown.current!.dataset, { lng, lat })
  useImperativeHandle(ref, () => ({ setLngLat: ([lng, lat]) => put(lng, lat) }))
  useLayoutEffect(() => void put(longitude, latitude))
  return <div ref={shown}>{children}</div>
}

/** A source says what it holds. Its layers, which say how that is drawn, show nothing. */
export const Source = ({ data }: { data: unknown }) => <div data-testid="source" data-holds={JSON.stringify(data)} />

export const Layer = () => null

export const NavigationControl = () => null

export const GeolocateControl = () => null

/** What the page asks of the map: to move to a centre, or to pan by so many px. */
export type Asked = { center: [lng: number, lat: number]; zoom?: number; padding: object } | { by: [x: number, y: number] }

/**
 * The map the page reaches through `useMap`. It keeps what it was asked in `asked`, and is at `zoom`, which a
 * move with a zoom changes, and `zoomTo` does as a rider's fingers would. It is `width` by `height` px, and draws
 * whatever it is asked about at `drawn`, in px from its top left: in its middle until a test says otherwise.
 */
export const shown = {
  zoom: 14,
  asked: [] as Asked[],
  width: 375,
  height: 812,
  drawn: undefined as { x: number; y: number } | undefined,
}

const onZoom = new Set<() => void>()

/** Zooms the map to `zoom`, telling whoever listens for it. */
export function zoomTo(zoom: number) {
  shown.zoom = zoom
  for (const listener of onZoom) listener()
}

/** The map's own element, as big as the map is. */
const container = document.createElement('div')
Object.defineProperties(container, {
  clientWidth: { get: () => shown.width },
  clientHeight: { get: () => shown.height },
})

const map = {
  getZoom: () => shown.zoom,
  easeTo: (move: Extract<Asked, { center: unknown }>) => {
    shown.asked.push(move)
    if (move.zoom !== undefined) zoomTo(move.zoom)
  },
  panBy: (by: [x: number, y: number]) => void shown.asked.push({ by }),
  project: () => shown.drawn ?? { x: shown.width / 2, y: shown.height / 2 },
  on: (_: 'zoom', listener: () => void) => void onZoom.add(listener),
  off: (_: 'zoom', listener: () => void) => void onZoom.delete(listener),
  getMap: () => ({ touchZoomRotate: { disableRotation() {} }, keyboard: { disableRotation() {} } }),
  getContainer: () => container,
}

export const useMap = () => ({ current: map })

/**
 * A control of the map's own: made once, and what it adds to the map is in the page, after the map, as
 * MapLibre puts it in one of the map's corners.
 */
export function useControl<T extends { onAdd: (map: unknown) => HTMLElement; onRemove: (map: unknown) => void }>(
  onCreate: () => T,
) {
  const [control] = useState(onCreate)
  useLayoutEffect(() => {
    const added = control.onAdd(map)
    document.body.append(added)
    return () => {
      control.onRemove(map)
      added.remove()
    }
  }, [control])
  return control
}
