// What the page uses of react-map-gl, for tests: jsdom has no WebGL to draw a map with. The map shows what is
// put on it and nothing else.
import type { ReactNode } from 'react'

export const Map = ({ children }: { children?: ReactNode }) => <div data-testid="map">{children}</div>

export const Marker = ({ children }: { children?: ReactNode }) => <>{children}</>

export const NavigationControl = () => null

export const GeolocateControl = () => null

export const useMap = () => ({})
