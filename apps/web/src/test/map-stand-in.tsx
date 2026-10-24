// What the page uses of react-map-gl, for tests: jsdom has no WebGL to draw a map with. The map shows what is
// put on it and nothing else.
import { useImperativeHandle, useLayoutEffect, useRef } from 'react'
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

/** What the page asks of the map: to learn its size again, or to move. */
export type Asked = 'resize' | { center: [lng: number, lat: number]; zoom?: number; padding: object }

/**
 * The map the page reaches through `useMap`. It keeps what it was asked in `asked`, and is at `zoom`, which a
 * move with a zoom changes, and `zoomTo` does as a rider's fingers would.
 */
export const shown = { zoom: 14, asked: [] as Asked[] }

const onZoom = new Set<() => void>()

/** Zooms the map to `zoom`, telling whoever listens for it. */
export function zoomTo(zoom: number) {
  shown.zoom = zoom
  for (const listener of onZoom) listener()
}

const map = {
  getZoom: () => shown.zoom,
  resize: () => void shown.asked.push('resize'),
  easeTo: (move: Exclude<Asked, 'resize'>) => {
    shown.asked.push(move)
    if (move.zoom !== undefined) zoomTo(move.zoom)
  },
  on: (_: 'zoom', listener: () => void) => void onZoom.add(listener),
  off: (_: 'zoom', listener: () => void) => void onZoom.delete(listener),
  getMap: () => ({ touchZoomRotate: { disableRotation() {} }, keyboard: { disableRotation() {} } }),
  getContainer: () => document.createElement('div'),
}

export const useMap = () => ({ current: map })
