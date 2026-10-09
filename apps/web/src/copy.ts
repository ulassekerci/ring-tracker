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
  /** A stop sheet. */
  stop: {
    /** With no row to show. */
    none: 'No more buses here today.',
    notDeparted: 'Not departed yet',
    /** After a row's name, at a stop its section passes twice. `headsign` is a stop's name. */
    to: (headsign: string) => `to ${headsign}`,
    /**
     * A departure's time as a row says it. A row of a section that isn't the line's first names the
     * departure by the first: `as` is that section's name.
     */
    departureTime: (time: string, as?: string) => (as === undefined ? time : `${time} as ${as}`),
    /** What a departure that hasn't departed reads. `firstStop` is its line's first stop. */
    departs: (firstStop: string, time: string) => `departs ${firstStop} at ${time}`,
    /** What a ghost bus reads on a line whose estimates don't show: the first over the second. */
    running: 'running',
    positionUnknown: 'position unknown',
    noSignal: (time: string) => `Departure ${time}, no signal.`,
    noEstimates: (line: string) => `Estimates for ${line} aren't reliable enough to show.`,
    /**
     * A line with no departure left today. `next` is its next first departure: its time, and the service day
     * that is on as a rider reads it, which is left out when it is tomorrow.
     */
    finished: (line: string, next?: { time: string; day?: string }) => {
      if (next === undefined) return `${line} finished for today`
      const when = next.day === undefined ? `first tomorrow ${next.time}` : `next ${next.day} ${next.time}`
      return `${line} finished for today · ${when}`
    },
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
