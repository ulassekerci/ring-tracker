/** Every word the page shows a rider or reads out to one. */
export const copy = {
  finder: {
    open: 'Which stop are you at?',
    search: 'Stop name',
    none: 'No stop matches.',
  },
  close: 'Close',
  /** `updated` is the backend's time in the last answer it gave, when it has given one. */
  noConnection: (updated?: string) =>
    updated === undefined ? 'No connection' : `No connection · last updated ${updated}`,
  upstreamUnreachable: 'Live positions unavailable right now. Showing estimates.',
  unmatched: {
    title: 'Unknown Ring',
    /** What a pin is read out as: pins carry no labels on the map. */
    pin: (plate: string) => `Unknown Ring ${plate}`,
    departure: 'Unknown',
    note: 'No arrival estimate.',
  },
  /** The rows of a vehicle sheet. */
  vehicle: {
    departure: 'Departure',
    plate: 'Plate',
    makeAndModel: 'Bus',
    doors: 'Doors',
    listedAt: 'Listed at',
  },
}
