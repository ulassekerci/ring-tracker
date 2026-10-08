import type { RouteData, RouteLine, RouteLineStop } from '@ring/types'
import type { Data, Line } from '../data/load.ts'

/** The route data, made from `data/` as loaded. */
export function routeData(data: Data): RouteData {
  return {
    stops: Object.fromEntries(
      Object.entries(data.stops).map(([id, { name, lat, lng }]) => [id, { name, lat, lng }]),
    ),
    lines: data.lines.map(routeLine),
    vehicles: Object.fromEntries(
      data.vehicles.map(({ plate, brand, model, doors }) => [plate, { brand, model, doors }]),
    ),
  }
}

function routeLine(line: Line): RouteLine {
  // A section's last stop is the next one's first, which a vehicle departs on that next section. Only the
  // line's last stop is left for the section it is reached on.
  const departed = line.sections.flatMap((section, i) =>
    section.stops.slice(0, -1).map((stop, at) => {
      const headsign = section.headsigns[at]
      return { stop, section: i, ...(headsign && { headsign }) }
    }),
  )
  const stops = [...departed, { stop: line.stops.at(-1)!, section: line.sections.length - 1 }]
  return {
    id: line.id,
    name: line.name,
    sections: line.sections.map(({ name, color, path }) => ({ name, color, path: path.geometry.coordinates })),
    stops: stops.map((stop, i): RouteLineStop => ({ ...stop, place: line.places[i] })),
  }
}
