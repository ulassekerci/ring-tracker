// PROTOTYPE scenarios. Five real days replayed fix by fix from the legacy logs (DATA.replay, written by checks/replay.py),
// and one timetable day, the eve of a holiday, scripted with the toy engine. t is minutes after 06:00 of the service day.
const SCENARIOS = [
  { id: 'arife', day: '2026-03-19', label: 'Thu 19 Mar 2026 · Ramazan Bayramı (arife): 2 Sarı-Kırmızı buses', span: ['09:00', '14:40'], t: '12:45', rider: 'rektorluk' },
  { id: 'empty', day: '2026-03-20', label: 'Fri 20 Mar 2026 · Ramazan Bayramı: nothing listed all day', span: ['08:00', '24:00'], t: '12:00', rider: 'rektorluk' },
  { id: 'gray-holiday', day: '2026-04-23', label: 'Thu 23 Apr 2026 · 23 Nisan: 1 Gri bus, hourly', span: ['10:15', '24:15'], t: '10:40', rider: 'rektorluk' },
  { id: 'wrong-color', day: '2026-08-30', label: 'Sun 30 Aug 2026 · Zafer Bayramı: a Gri bus in Sarı-Kırmızı and Mor colors', span: ['10:15', '24:00'], t: '10:42', rider: 'rektorluk' },
  { id: 'september', day: '2026-09-24', label: 'Thu 24 Sep 2026 · September, timetable unknown: many buses, some off-route', span: ['08:50', '24:20'], t: '13:05', rider: 'makine' },
  { id: 'eve', day: '2026-10-27', label: 'Tue 27 Oct 2026 · timetable day, Cumhuriyet Bayramı tomorrow', span: ['17:00', '25:15'], t: '23:45', rider: 'makine', timetable: true },
];
for (const s of SCENARIOS) { s.span = s.span.map(svcAny); s.t = svcAny(s.t); }
function svcAny(hhmm) { const [h, m] = hhmm.split(':').map(Number); return (h - 6) * 60 + m; } // '25:15' is 01:15 the next morning
function clockS(t) { const s = Math.round(t * 60), h = (Math.floor(s / 3600) + 6) % 24, m = Math.floor(s / 60) % 60; return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`; }

// ---- days: what the schedule file says about a date ----
function addDays(iso, n) { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
function dayLabel(iso) { return new Date(iso + 'T12:00:00Z').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }); }
function whenText(from, iso) { return iso === addDays(from, 1) ? 'tomorrow' : dayLabel(iso); }
function dayKind(iso) {
  const h = DATA.schedule.holidays.find(h => h.start <= iso && iso <= h.end);
  if (h) return { kind: 'holiday', name: h.name, start: h.start, end: h.end };
  const we = [0, 6].includes(new Date(iso + 'T12:00:00Z').getUTCDay()), blk = we ? 'weekends' : 'weekdays';
  const t = DATA.schedule.temporary.find(t => t.start <= iso && iso <= t.end);
  if (t) return t.unknown ? { kind: 'unknown', name: t.name, start: t.start, end: t.end } : { kind: 'timetable', name: t.name, block: t[blk] || {} };
  return { kind: 'timetable', name: `default ${blk}`, block: DATA.schedule.default[blk] };
}
function nextTimetable(iso) { for (let i = 1; i < 90; i++) { const d = addDays(iso, i), k = dayKind(d); if (k.kind === 'timetable') return Object.assign(k, { day: d }); } return null; }
// lines of a timetable day that serve a stop, with their first departure
function firstsAt(k, stop) {
  return Object.entries(k.block).filter(([l]) => LINES[l].visits.some(v => v.stop === stop && v.idx !== LINES[l].visits.length - 1))
    .map(([l, times]) => ({ line: l, name: LINES[l].name, first: times[0] }));
}

// ---- the replay: where each listed bus is, and what it is really doing ----
const FIRST_STOPS = [...new Set(DATA.lines.map(l => l.sections[0].stops[0]))];
const GROUP_OF = { 'yellow-red': 'SK', brown: 'KAH', blue: 'LAC', purple: 'MOR', 'gray-day': 'GRAY', 'gray-night': 'GRAY' };
const GROUP_NAME = { SK: 'Sarı-Kırmızı', KAH: 'Kahverengi', LAC: 'Lacivert', MOR: 'Mor', GRAY: 'Gri' };
const FAMILY = { '#FFFF57': 'Sarı', '#FF0000': 'Kırmızı', '#A64D00': 'Kahverengi', '#0000FF': 'Lacivert', '#9600CD': 'Mor', '#737373': 'Gri' };
const FAMILY_LINE = { Sarı: 'yellow-red', Kırmızı: 'yellow-red', Kahverengi: 'brown', Lacivert: 'blue', Mor: 'purple', Gri: 'gray-day' };
function startsAt(stop) { return DATA.lines.filter(l => l.sections[0].stops[0] === stop).map(l => l.id); }
function nearFirst(p) { return FIRST_STOPS.find(s => hav(p, [DATA.stops[s].lng, DATA.stops[s].lat]) <= 150) || null; }
function nearestStop(p) { let b = null, bd = Infinity; for (const [id, s] of Object.entries(DATA.stops)) { const d = hav(p, [s.lng, s.lat]); if (d < bd) { bd = d; b = id; } } return { id: b, d: bd }; }
function fixAt(F, t) { let lo = 0, hi = F.length - 1; if (t < F[0][0]) return -1; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (F[m][0] <= t) lo = m; else hi = m - 1; } return lo; }
function fixBearing(F, i) {
  for (let j = i + 1; j < Math.min(F.length, i + 4); j++) {
    const a = [F[i][2], F[i][1]], b = [F[j][2], F[j][1]];
    if (hav(a, b) > 15) { const toR = Math.PI / 180, y = Math.sin((b[0] - a[0]) * toR) * Math.cos(b[1] * toR), x = Math.cos(a[1] * toR) * Math.sin(b[1] * toR) - Math.sin(a[1] * toR) * Math.cos(b[1] * toR) * Math.cos((b[0] - a[0]) * toR); return (Math.atan2(y, x) * 180 / Math.PI + 360) % 360; }
  }
  return null;
}
// distance along a line for every fix of a move, searching forward only (routes pass some places twice)
const _along = new Map();
function along(l, m, line) {
  const key = `${l.t0}|${m.i0}|${line}`; if (_along.has(key)) return _along.get(key);
  const L = LINES[line], out = {}, kx = Math.cos(39.9 * Math.PI / 180) * 111195, ky = 111195;
  let from = 0;
  for (let i = m.i0; i <= m.i1; i++) {
    const px = l.fixes[i][2] * kx, py = l.fixes[i][1] * ky; let best = Infinity, bd = from;
    for (let j = 0; j < L.pts.length - 1; j++) {
      if (L.cum[j + 1] < from - 60) continue; if (L.cum[j] > from + 2500) break;
      const ax = L.pts[j][0] * kx, ay = L.pts[j][1] * ky, bx = L.pts[j + 1][0] * kx, by = L.pts[j + 1][1] * ky, dx = bx - ax, dy = by - ay, q = dx * dx + dy * dy;
      const u = q ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / q)) : 0, dd = Math.hypot(px - ax - u * dx, py - ay - u * dy);
      if (dd < best) { best = dd; bd = L.cum[j] + u * (L.cum[j + 1] - L.cum[j]); }
    }
    out[i] = from = Math.max(from - 60, bd);
  }
  _along.set(key, out); return out;
}
function labelAt(m, i, which) { let lab = null, since = null, prev = null; for (const [k, x] of m[which]) if (k <= i) { prev = lab; lab = x; since = k; } return { line: lab, since, prev }; }

function busesAt(sc, t) {
  const out = [];
  for (const v of DATA.replay.days[sc.day] || []) for (const l of v.listings) {
    if (t < l.t0 || t > l.t1 + 0.01) continue;
    const F = l.fixes, i = fixAt(F, t); if (i < 0) continue;
    const f = F[i], g = F[i + 1], hidden = f[4] & 1 ? 'in the garage' : f[4] & 2 ? 'off campus' : null;
    let pos = [f[2], f[1]], k = 0;
    if (g && g[0] - f[0] < 1.5) { k = (t - f[0]) / (g[0] - f[0]); pos = [f[2] + (g[2] - f[2]) * k, f[1] + (g[1] - f[1]) * k]; }
    const m = l.moves.find(m => m.i0 < i && i <= m.i1) || null, at = m ? null : nearFirst(pos);
    const next = l.moves.find(x => x.i0 >= i) || null; // the move this bus waits for, when it is at a first stop
    out.push({ key: `${v.plate}@${l.t0}`, plate: v.plate, l, i, k, pos, m, at, next, hidden, color: DATA.replay.colors[f[3]],
      family: FAMILY[DATA.replay.colors[f[3]]] || DATA.replay.colors[f[3]], bearing: m ? fixBearing(F, i) : null,
      listedAt: clockS(l.t0), departed: m ? clockS(F[m.i0 + 1][0]) : null });
  }
  return out;
}
// where a bus is along a line: interpolated between the distances of its fixes
function distOn(b, line) {
  const A = along(b.l, b.m, line), d0 = A[b.i], d1 = A[Math.min(b.i + 1, b.m.i1)];
  return d0 + (d1 - d0) * Math.max(0, Math.min(1, b.k));
}
function truthOf(b) {
  const who = `${b.plate}`;
  if (b.hidden) return `${who} listed, ${b.hidden}`;
  const col = `color ${b.family}`;
  if (!b.m) return b.at ? `${who} at ${stopName(b.at)}, ${col}` : `${who} parked or positioning, ${col}`;
  const what = b.m.line ? `${GROUP_NAME[GROUP_OF[b.m.line]]}${b.m.line.startsWith('gray') ? (b.m.line === 'gray-day' ? ' (Sabah route)' : ' (Akşam route)') : ''} trip` : 'off-route run';
  return `${who} ${what} from ${stopName(b.m.s)} ${b.departed}, ${col}${b.m.back ? '' : ', listing ends before it is back'}`;
}

// ---- the eve: a timetable day at toy speed, every departure tracked ----
const EVE_PLATES = { 'yellow-red': ['06 FZ 6305', '06 GE 5351', '06 DV 5326'], blue: ['06 DV 5326'], brown: ['06 DN 6789'], purple: ['06 DN 6789', '06 DV 5326'], 'gray-day': ['06 DF 8063'], 'gray-night': ['06 DF 8063'] };
function timetableAt(sc, t, k) {
  const running = [], later = [], finished = [], lines = [];
  for (const [line, times] of Object.entries(k.block)) {
    const L = LINES[line], dur = L.length / SPEED; let any = false;
    times.forEach((time, n) => {
      const depMin = svc(time), start = depMin + LATE;
      if (t < start) { later.push({ key: `${line}-${time}`, line, L, depMin, time }); any = true; }
      else if (t <= start + dur) {
        const dist = (t - start) * SPEED, plates = EVE_PLATES[line];
        running.push({ key: `${line}-${time}`, line, L, depMin, time, late: LATE, dist, pos: pointAt(line, dist), bearing: bearing(line, dist), section: sectionAt(line, dist), plate: plates[n % plates.length] });
        any = true;
      }
    });
    (any ? lines : finished).push(line);
  }
  return { running, later, finished, lines };
}

function resolveAt(sc, t) {
  const kind = dayKind(sc.day), st = { sc, t, now: t, day: sc.day, kind, next: nextTimetable(sc.day), tomorrow: dayKind(addDays(sc.day, 1)), lines: Object.keys(LINES), soon: [] };
  if (kind.kind === 'timetable') Object.assign(st, timetableAt(sc, t, kind), { buses: [] });
  else Object.assign(st, { buses: busesAt(sc, t), running: [], later: [], finished: [] });
  return st;
}
