import type { Position, RouteData } from '@ring/types'

/** Metres to a degree of latitude, on the sphere a path is measured on. */
const metresPerDegree = (6371008.8 * Math.PI) / 180

/** The point `metres` north of the line's first stop. Its path runs up a meridian and back. */
export const north = (metres: number): Position => [32.78, 39.89 + metres / metresPerDegree]

const stop = (name: string, metres: number) => ({ name, lng: north(metres)[0], lat: north(metres)[1] })

/**
 * A route data of one line of two sections: Sarı Ring 1,000 m north from `a2Metro` to `doguYurtlar`, and
 * Kırmızı Ring the same way back.
 */
export const outAndBack: RouteData = {
  stops: {
    a2Metro: stop('A2 Metro Çıkışı', 0),
    kolej: stop('Kolej', 400),
    makine: stop('Makine Mühendisliği', 700),
    doguYurtlar: stop('Doğu Yurtlar', 1000),
  },
  lines: [
    {
      id: 'yellow-red',
      name: 'Sarı-Kırmızı Ring',
      sections: [
        { name: 'Sarı Ring', color: '#FFFF57', path: [north(0), north(1000)] },
        { name: 'Kırmızı Ring', color: '#FF0000', path: [north(1000), north(0)] },
      ],
      stops: [
        { stop: 'a2Metro', place: 0, section: 0 },
        { stop: 'kolej', place: 400, section: 0 },
        { stop: 'makine', place: 700, section: 0 },
        { stop: 'doguYurtlar', place: 1000, section: 1 },
        { stop: 'makine', place: 1300, section: 1 },
        { stop: 'a2Metro', place: 2000, section: 1 },
      ],
    },
  ],
  vehicles: { '06 BK 1001': { brand: 'Otokar', model: 'Kent', doors: 3 } },
}
