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

export const NavigationControl = () => null

export const GeolocateControl = () => null

export const useMap = () => ({})
