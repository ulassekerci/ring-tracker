// What the page uses of react-map-gl, for tests: jsdom has no WebGL to draw a map with. The map shows what is
// put on it and nothing else.
import type { ReactNode } from 'react'

export const Map = ({ children }: { children?: ReactNode }) => <div data-testid="map">{children}</div>

/** A marker says where it was put, as the real one shows it. */
export const Marker = ({
  longitude,
  latitude,
  children,
}: {
  longitude: number
  latitude: number
  children?: ReactNode
}) => (
  <div data-lng={longitude} data-lat={latitude}>
    {children}
  </div>
)

/** A source says what it holds. Its layers, which say how that is drawn, show nothing. */
export const Source = ({ data }: { data: unknown }) => <div data-testid="source" data-holds={JSON.stringify(data)} />

export const Layer = () => null

export const NavigationControl = () => null

export const GeolocateControl = () => null

export const useMap = () => ({})
