import type { RouteData } from '@ring/types'

/** A small route data: one line past four stops, two of them with Turkish letters in their names. */
export const routeData: RouteData = {
  stops: {
    a2Metro: { name: 'A2 Metro Çıkışı', lat: 39.9071, lng: 32.7659 },
    isaOutbound: { name: 'İsa Demiray', lat: 39.8875, lng: 32.7777 },
    isaInbound: { name: 'İsa Demiray Karşısı', lat: 39.8877, lng: 32.778 },
    doguYurtlar: { name: 'Doğu Yurtlar', lat: 39.8893, lng: 32.7906 },
  },
  lines: [
    {
      id: 'purple',
      name: 'Mor Ring',
      sections: [
        {
          name: 'Mor Ring',
          color: '#800080',
          path: [
            [32.7659, 39.9071],
            [32.7777, 39.8875],
            [32.7906, 39.8893],
            [32.778, 39.8877],
          ],
        },
      ],
      stops: [
        { stop: 'a2Metro', place: 0, section: 0 },
        { stop: 'isaOutbound', place: 2400, section: 0 },
        { stop: 'doguYurtlar', place: 3500, section: 0 },
        { stop: 'isaInbound', place: 4600, section: 0 },
      ],
    },
  ],
  vehicles: { '06 DF 8063': { brand: 'Otokar', model: 'Kent', doors: 3 } },
}
