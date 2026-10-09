import type { RouteData, RouteLine, RouteLineStop } from '@ring/types'

/** Stop id to name, as `stops.json` has them. */
const names: Record<string, string> = {
  a2Metro: 'A2 Metro Çıkışı',
  kolej: 'Kolej',
  boteOutbound: 'BÖTE Karşısı',
  egitimOutbound: 'Eğitim Fakültesi Karşısı',
  teknokent: 'Teknokent',
  teknokentInbound: 'Teknokent Karşısı',
  odtukentSpor: 'ODTÜKENT Spor Salonu',
  odtukentSporInbound: 'ODTÜKENT Spor Salonu Karşısı',
  odtukentKavsak: 'ODTÜKENT Kavşağı',
  isaOutbound: 'İsa Demiray',
  havacilik: 'Havacılık ve Uzay Mühendisliği',
  isaInbound: 'İsa Demiray Karşısı',
  gida: 'Gıda Mühendisliği',
  gidaGray: 'Gıda Mühendisliği Karşısı',
  jeoloji: 'Jeoloji Mühendisliği',
  makine: 'Makine Mühendisliği',
  endustri: 'Endüstri Mühendisliği',
  yuva: 'Yuva',
  mimarlik: 'Mimarlık',
  ydyo: 'YDYO',
  iibf: 'İİBF',
  rektorluk: 'Rektörlük',
  ziraat: 'Ziraat Bankası',
  doguYurtlar: 'Doğu Yurtlar',
  isBank: 'İş Bankası',
  kkm: 'Kültür Kongre Merkezi',
  kkmKavsak: 'Devrim Kavşağı KKM Tarafı',
  insaat: 'İnşaat Mühendisliği',
  insaatInbound: 'İnşaat Mühendisliği Karşısı',
  yuksel: 'Yüksel Proje Amfisi',
  yukselInbound: 'Yüksel Proje Karşısı',
  egitimInbound: 'Eğitim Fakültesi',
  boteInbound: 'BÖTE',
  garajlar: 'Garajlar',
  a1Kapisi: 'A1 Kapısı',
  devrimKavsak: 'Devrim Kavşağı',
}

/**
 * A line as the backend answers with it. Each section is given with the stops a vehicle departs on it, in
 * order, and the line's last stop ends the last section's. `stop>headsign` is a stop with a headsign. Places
 * are made up, and paths are left empty.
 */
function line(id: string, name: string, sections: [name: string, color: string, stops: string][]): RouteLine {
  const stops: RouteLineStop[] = sections.flatMap(([, , stops], section) =>
    stops.split(' ').map((written) => {
      const [stop, headsign] = written.split('>')
      return { stop, place: 0, section, ...(headsign && { headsign }) }
    }),
  )
  return {
    id,
    name,
    sections: sections.map(([name, color]) => ({ name, color, path: [] })),
    stops: stops.map((stop, position) => ({ ...stop, place: position * 300 })),
  }
}

/**
 * The six lines of `data/` as the backend answers with them: each one's stop order, with the section and the
 * headsign of every stop. It is a copy made by hand, which the backend's tests hold against the route data.
 * The stops sit where no stop is, on a slanted row.
 */
export const sixLines: RouteData = {
  stops: Object.fromEntries(
    Object.entries(names).map(([id, name], row) => [id, { name, lat: 39.885 + row * 0.0005, lng: 32.77 + row * 0.0005 }]),
  ),
  lines: [
    line('yellow-red', 'Sarı-Kırmızı Ring', [
      [
        'Sarı Ring',
        '#FFFF57',
        'a2Metro kolej boteOutbound egitimOutbound teknokent odtukentSpor odtukentKavsak isaOutbound havacilik isaInbound gida jeoloji makine endustri yuva mimarlik ydyo iibf rektorluk ziraat',
      ],
      [
        'Kırmızı Ring',
        '#FF0000',
        'doguYurtlar isBank kkm insaat yuksel makine endustri yuva mimarlik egitimInbound boteInbound garajlar a2Metro',
      ],
    ]),
    line('brown', 'Kahverengi Ring', [
      [
        'Kahverengi Ring',
        '#A64D00',
        'a1Kapisi iibf rektorluk devrimKavsak insaat yuksel makine endustri yuva mimarlik ydyo a1Kapisi',
      ],
    ]),
    line('blue', 'Lacivert Ring', [
      [
        'Lacivert Ring',
        '#0000FF',
        'doguYurtlar isBank kkm insaat yuksel makine endustri yuva mimarlik teknokent odtukentSpor odtukentKavsak isaOutbound havacilik isaInbound gida jeoloji yukselInbound insaatInbound ziraat doguYurtlar',
      ],
    ]),
    line('purple', 'Mor Ring', [
      [
        'Mor Ring',
        '#9600CD',
        'a1Kapisi iibf rektorluk ziraat doguYurtlar isBank kkm insaat yuksel makine endustri yuva mimarlik teknokent odtukentSpor odtukentKavsak isaOutbound havacilik isaInbound gida jeoloji yukselInbound insaatInbound kkmKavsak a1Kapisi',
      ],
    ]),
    line('gray-day', 'Gri Ring Sabah', [
      [
        'Gri Ring Sabah',
        '#737373',
        'a2Metro kolej boteOutbound egitimOutbound teknokent odtukentSpor odtukentKavsak isaOutbound>doguYurtlar havacilik>doguYurtlar isaInbound>doguYurtlar odtukentSporInbound>doguYurtlar teknokentInbound>doguYurtlar ydyo iibf>doguYurtlar rektorluk>doguYurtlar ziraat doguYurtlar isBank kkm a1Kapisi iibf>a2Metro rektorluk>a2Metro insaat yuksel gidaGray isaOutbound>a2Metro havacilik>a2Metro isaInbound>a2Metro odtukentSporInbound>a2Metro teknokentInbound>a2Metro egitimInbound boteInbound garajlar a2Metro',
      ],
    ]),
    line('gray-night', 'Gri Ring Akşam', [
      [
        'Gri Ring Akşam',
        '#737373',
        'a2Metro kolej boteOutbound egitimOutbound teknokent odtukentSpor odtukentKavsak isaOutbound>doguYurtlar havacilik>doguYurtlar isaInbound>doguYurtlar gida jeoloji yukselInbound insaatInbound ziraat doguYurtlar isBank kkm a1Kapisi iibf rektorluk insaat yuksel gidaGray isaOutbound>a2Metro havacilik>a2Metro isaInbound>a2Metro odtukentSporInbound teknokentInbound egitimInbound boteInbound garajlar a2Metro',
      ],
    ]),
  ],
  vehicles: {},
}
