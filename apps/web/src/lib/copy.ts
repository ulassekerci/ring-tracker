import type { LiveNoTimetable, LiveVehicleAt } from '@ring/types'

/** Every word the page shows a rider or reads out to one. */
export const copy = {
  finder: {
    /** The box on the map that opens the search, and the search's own field. */
    search: 'Search stops',
    none: 'No stop matches.',
  },
  close: 'Close',
  /** `updated` is the backend's time in the last answer it gave, when it has given one. */
  noConnection: (updated?: string) =>
    updated === undefined ? 'No connection' : `No connection · last updated ${updated}`,
  /** `estimates` is whether there are any to show in the positions' place: a day with no timetable has none. */
  upstreamUnreachable: (estimates: boolean) =>
    estimates ? 'Live positions unavailable right now. Showing estimates.' : 'Live positions unavailable right now.',
  /** A day with no timetable. */
  noTimetable: {
    /** The banner on the map: what stands out in it, and what follows that. `why` is why the day has none. */
    banner: (why: LiveNoTimetable) => {
      const shown = 'Buses are shown live, without their line or arrival times.'
      return why.kind === 'holiday'
        ? { lead: why.name, rest: ` · no timetable today. ${shown}` }
        : { lead: 'Timetable unavailable', rest: ` today. ${shown}` }
    },
    /** Under a vehicle sheet's title: why the vehicle has no line. */
    vehicle: (why: LiveNoTimetable) =>
      `Line unknown · ${why.kind === 'holiday' ? why.name : 'timetable unavailable'}`,
    vehicleNote: 'No timetable today, so no line and no arrival estimate.',
    /** What a stop sheet says in the place of its rows. */
    stop: 'No timetable today, so no arrival times here.',
    /**
     * When the timetable is back, on a stop sheet. `day` is that service day as a rider reads it, and
     * `tomorrow` whether it is tomorrow. It stands over the first departures of the lines that stop there, or
     * with `noLine` says that none does.
     */
    back: (day: string, { tomorrow, noLine }: { tomorrow: boolean; noLine: boolean }) =>
      `Timetable back ${tomorrow ? `tomorrow (${day})` : day}${noLine ? ', no line stops here.' : ':'}`,
    /** A line's first departure on the day the timetable is back. */
    first: (line: string, time: string) => `${line} first ${time}`,
    /** Under a stop sheet's finished lines on the eve, once: why none names its first departure tomorrow. */
    tomorrow: (why: LiveNoTimetable) =>
      why.kind === 'holiday' ? `No timetable tomorrow (${why.name})` : 'Timetable unavailable tomorrow',
  },
  tracked: {
    /** What a pin is read out as: the section its vehicle is on, and the vehicle's plate. */
    pin: (section: string, plate: string) => `${section} ${plate}`,
    /**
     * A tracked bus's late start as a row or a sheet says its time. `late` is how many minutes after its
     * departure time it reads. It follows the time in brackets, so that it reads as how late the start was and
     * not as how late the bus is now.
     */
    start: (time: string, late: number) => `${time} (${late} min late)`,
    /**
     * When a tracked bus departed. `start` is the line above, or its departure time when the start isn't late,
     * and in a row as `stop.departureTime` says it.
     */
    departed: (start: string) => `departed ${start}`,
    /** Under a vehicle sheet's title. `departed` is the line above. */
    status: (departed: string) => `Tracked · ${departed}`,
  },
  waiting: {
    /** What a pin is read out as: the first section of its vehicle's departure, the plate, and that it waits. */
    pin: (section: string, plate: string) => `${section} ${plate}, waiting`,
    /**
     * Where a waiting bus is, by its departure. `at` is as the live response says it, and `firstStop` the name
     * of that departure's line's first stop.
     */
    where: (at: LiveVehicleAt, firstStop: string) =>
      at === 'garage' ? 'at the garage' : at === 'firstStop' ? `waiting at ${firstStop}` : `on its way to ${firstStop}`,
    /**
     * When a waiting bus departs, as said after where it is. The first stop is named once: here when the bus
     * is at the garage, and otherwise by where the bus is.
     */
    departs: (at: LiveVehicleAt, firstStop: string, time: string) =>
      at === 'garage' ? `departs ${firstStop} at ${time}` : `departs at ${time}`,
    /** Under a waiting bus's sheet title, before its departure time: where it is, and when it departs. */
    status: (at: LiveVehicleAt, firstStop: string, time: string) =>
      `${capitalised(copy.waiting.where(at, firstStop))} · ${copy.waiting.departs(at, firstStop, time)}`,
    /** In that place once its departure is due. */
    dueStatus: (at: LiveVehicleAt, firstStop: string, time: string) =>
      `Not departed · ${copy.stop.due(time)}, departs now · ${copy.waiting.where(at, firstStop)}`,
  },
  ghost: {
    /**
     * What a pin is read out as: the section its ghost bus is on, its departure time, and that it has no
     * signal. A ghost bus has no plate to tell two of a section apart by.
     */
    pin: (section: string, time: string) => `${section} ${time}, no signal`,
    /** Under a ghost bus's sheet title. */
    status: 'Ghost bus · no signal',
    /**
     * A ghost bus's Confidence: half the time between its range's two ends, which the replay fits to the 10th
     * and 90th percentiles of arrivals. `minutes` is that half, to a tenth of a minute.
     */
    confidence: (minutes: string) => `p10–p90 ±${minutes} min`,
  },
  unmatched: {
    title: 'Unknown Ring',
    /** What a pin is read out as: pins carry no labels on the map. */
    pin: (plate: string) => `Unknown Ring ${plate}`,
    departure: 'Unknown',
    note: 'No arrival estimate.',
    /**
     * Under the sheet's title of one that lost a departure: that upstream lists it, and where it is while it
     * waits at that departure's first stop. `at` and `firstStop` are as `waiting.where` takes them.
     */
    lostStatus: (at: LiveVehicleAt, firstStop: string) =>
      at === 'firstStop' ? `Listed, ${copy.waiting.where(at, firstStop)}` : 'Listed',
    /**
     * The note of one that lost a departure. `time` is that departure's time, and `section` the name of its
     * line's first section.
     */
    lostNote: (time: string, section: string) =>
      `${copy.unmatched.note} It was due to drive the ${time} ${section} and hasn't departed.`,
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
    departs: (firstStop: string, time: string) => `Departs ${firstStop} at ${time}`,
    /** What a departure with a waiting bus reads before its departure time, over where that bus is. */
    departsAt: (time: string) => `departs ${time}`,
    /**
     * Where a departure's waiting bus is, and when it departs. `at` and `firstStop` are as `waiting.where`
     * takes them.
     */
    waitingBus: (at: LiveVehicleAt, firstStop: string, time: string) =>
      `Bus is ${copy.waiting.where(at, firstStop)}, ${copy.waiting.departs(at, firstStop, time)}.`,
    /** What a due departure reads, over where its waiting bus is when it has one. */
    due: (time: string) => `due ${time}`,
    /** Where a due departure's waiting bus is. */
    dueBus: (at: LiveVehicleAt, firstStop: string) =>
      `Bus is ${copy.waiting.where(at, firstStop)}, due to depart now.`,
    /** What a tracked bus's row leads with on a line whose estimates don't show: how many stops away it is. */
    stopsAway: (stops: number) => (stops === 1 ? '1 stop away' : `${stops} stops away`),
    /**
     * What it reads in that place while it is at the stop, and what a row leads with when its bus is likely at
     * the stop in under half a minute.
     */
    now: 'now',
    /** What a row leads with: the minutes to the stop. */
    minutes: (minutes: number) => `${minutes} min`,
    /** Under what a tracked row leads with: its range, as `ends` reads one. */
    usually: (from: number, to: number) => `usually ${ends(from, to)}`,
    /**
     * What a ghost bus's row leads with: its range, as `ends` reads one, and "now" once its late end reads 0.
     * Its early end reads 0 by then, an end that has passed reading 0, so a lone "0 min" reads nowhere.
     */
    range: (from: number, to: number) => (to === 0 ? copy.stop.now : ends(from, to)),
    /** What it leads with when the bus is more than an hour from the stop: the likely time. */
    about: (time: string) => `~${time}`,
    /** What a ghost bus reads on a line whose estimates don't show: the first over the second. */
    running: 'running',
    positionUnknown: 'position unknown',
    /** What a tracked row says under its name: when its bus departed, as `tracked.departed` says it. */
    departed: (start: string) => capitalised(copy.tracked.departed(start)),
    /** Under what a ghost bus's row leads with, where a tracked row reads its range. */
    noSignal: 'no signal',
    /** What a ghost bus's row says under its name. `time` is its departure time, as `departureTime` says it. */
    departure: (time: string) => `Departure ${time}.`,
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
  /**
   * The welcome card a first visit opens, and the ? on the map opens again. An item has what stands out in it,
   * `lead`, and what follows that, `rest`.
   */
  welcome: {
    /** The ? on the map, as it is read out. */
    help: 'Help and about',
    reading: {
      title: 'Reading the map',
      tracked: {
        lead: 'A bus icon is a bus with live positions.',
        rest: 'Between location updates, the icon keeps moving along the route.',
      },
      ghost: {
        lead: 'A ghost icon is a guess.',
        rest: 'Shows where the bus probably is based on past trips.',
      },
      stop: {
        lead: 'Teal signs are bus stops.',
        rest: 'Tap one, or search for it, to see when the next buses arrive.',
      },
    },
    missing: {
      title: 'Not on the map',
      untracked: {
        lead: 'Turuncu and Turkuaz Ring.',
        rest: "METU's live tracking never lists them, so we have no data to show.",
      },
      // 18:20 is Kahverengi Ring's first departure, written here and not read from the timetable.
      ego: {
        lead: 'Kahverengi Ring before 18:20.',
        rest: "Until 18:20, EGO runs this route with its own buses, which we can't track. Starting from the 18:20 departure, it will appear on the map.",
      },
    },
    about: {
      title: 'About RingNerede',
      unofficial: {
        lead: 'An unofficial project.',
        rest: "RingNerede isn't affiliated with or endorsed by METU or EGO.",
      },
      estimated: 'Arrival times and ghost buses are estimated and may not always be accurate.',
      /** The map's credits, each a link, and the words around them. */
      credits: {
        map: 'Map:',
        openFreeMap: 'OpenFreeMap',
        openMapTiles: '© OpenMapTiles',
        dataFrom: 'Data from',
        openStreetMap: 'OpenStreetMap',
        contributors: 'contributors.',
      },
    },
    /** A dot under the pages, which goes to its page, counted from 1. */
    dot: (page: number) => `Page ${page}`,
    back: 'Back',
    next: 'Next',
    done: 'Got it',
  },
  /** The rows of a vehicle sheet. */
  vehicle: {
    departure: 'Departure',
    confidence: 'Confidence',
    plate: 'Plate',
    makeAndModel: 'Bus',
    doors: 'Doors',
    listedAt: 'Listed at',
  },
}

const capitalised = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)

/** A range, as the minutes to its two ends: two ends that read the same minute are read once, "2 min". */
const ends = (from: number, to: number) => (from === to ? copy.stop.minutes(to) : `${from}–${to} min`)
