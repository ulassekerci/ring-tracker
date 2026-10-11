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

export const useMap = () => ({})
