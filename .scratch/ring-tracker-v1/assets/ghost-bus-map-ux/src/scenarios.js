// PROTOTYPE scenarios: fake "now" states that hit every question on the ticket.
// status: tracked (at = [fromStop, toStop, fraction]) | ghost | waiting (assigned bus in garage) | notyet (not due; optional expected vehicle)
// The timetable (dayType block) fills in every other departure of the service day: earlier ones are done, later ones haven't left.
// lines: what is running now (drawn solid). A line whose next departure is within an hour is drawn faint; later ones only appear in the list.
// unassigned: listed by upstream on no departure. With `at` it's moving (an unidentified trip, "?" pin); without, it's in the garage and not shown.
const SCENARIOS = [
  {
    id: 'weekday-1712', label: 'Tue 17:12 · ghost + tracked', day: 'Tuesday', dayType: 'weekdays', tomorrow: 'weekdays', time: '17:12', semester: 'in', semesterLabel: 'Fall semester',
    rider: 'makine', lines: ['yellow-red'],
    departures: [
      { line: 'yellow-red', time: '16:40', status: 'tracked', plate: '06 GE 5354', at: ['insaat', 'yuksel', 0.35] },
      { line: 'yellow-red', time: '17:05', status: 'ghost' },
    ],
    unassigned: [
      { plate: '06 DF 8063', line: 'yellow-red', color: '#FFFF57', since: '16:52', at: ['kolej', 'boteOutbound', 0.5], note: "Listed for a 17:00 that isn't in the timetable, and it left" },
      { plate: '06 DF 8065', since: '17:04', note: 'Listed, still in the garage: deliberately not shown' },
    ],
  },
  {
    id: 'weekday-2026', label: 'Tue 20:26 · bus waiting in garage', day: 'Tuesday', dayType: 'weekdays', tomorrow: 'weekdays', time: '20:26', semester: 'in', semesterLabel: 'Fall semester',
    rider: 'yuksel', lines: ['blue', 'brown', 'purple'],
    departures: [
      { line: 'blue', time: '20:00', status: 'tracked', plate: '06 BR 2698', at: ['kkm', 'insaat', 0.5] },
      { line: 'brown', time: '20:00', status: 'tracked', plate: '06 DN 6789', at: ['rektorluk', 'devrimKavsak', 0.5] },
      { line: 'purple', time: '20:30', status: 'waiting', plate: '06 DF 8064', listedAt: '20:22' },
    ],
  },
  {
    id: 'weekday-2240', label: 'Tue 22:40 · estimates hidden', day: 'Tuesday', dayType: 'weekdays', tomorrow: 'weekdays', time: '22:40', semester: 'in', semesterLabel: 'Fall semester',
    rider: 'yukselInbound', lines: ['purple'],
    hidden: { purple: { ghost: true, trackedFar: true } }, // replay says Mor misses the bar in semester
    departures: [
      { line: 'purple', time: '21:50', status: 'tracked', plate: '06 GE 5351', at: ['yuva', 'mimarlik', 0.5] },
      { line: 'purple', time: '22:30', status: 'ghost' },
    ],
  },
  {
    id: 'saturday-1505', label: 'Sat 15:05 · summer, bus due back', day: 'Saturday', dayType: 'weekends', tomorrow: 'weekends', time: '15:05', semester: 'out', semesterLabel: 'Summer school',
    rider: 'rektorluk', lines: ['gray-day'],
    departures: [
      { line: 'gray-day', time: '14:30', status: 'tracked', plate: '06 DN 6789', at: ['kkm', 'a1Kapisi', 0.4] },
      { line: 'gray-day', time: '15:30', status: 'notyet', expected: { plate: '06 DN 6789', from: '14:30', dueBack: '15:22' } },
    ],
  },
  {
    id: 'weekday-0840', label: 'Tue 08:40 · nothing running', day: 'Tuesday', dayType: 'weekdays', tomorrow: 'weekdays', time: '08:40', semester: 'in', semesterLabel: 'Fall semester',
    rider: 'a2Metro', lines: [],
    departures: [],
  },
  {
    id: 'friday-0038', label: 'Fri 00:38 · the 00:30 that is never tracked', day: 'Friday night', dayType: 'weekdays', tomorrow: 'weekends', time: '00:38', semester: 'in', semesterLabel: 'Fall semester',
    rider: 'makine', lines: ['purple'],
    departures: [
      { line: 'purple', time: '23:50', status: 'tracked', plate: '06 GE 5355', at: ['insaatInbound', 'kkmKavsak', 0.5] },
      { line: 'purple', time: '00:30', status: 'ghost', fallback: 'No tracked 00:30 in history · using all Mor trips' },
    ],
  },
];
