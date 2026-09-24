// PROTOTYPE timeline (ticket 16, round 2). One departure D per scenario; the bar scrubs "now" from a few minutes before it to
// past its window. Each outcome scripts what really happens to one vehicle, modelled on cases found in the logs (checks/). The
// expected-vehicle rule settled in tickets 14 and 15 runs on that script: a vehicle loses D at +3 if it is in the garage or over
// 1.5 km from the first stop, when it is back in the garage later in the window (2-min dwell), when upstream unlists a continuing
// bus that is back, and when the line's window closes; a start always wins. An assigned bus that upstream unlists stays expected.
// The variants (variants.js) only decide how it reads.
const CHECK = 3, FAR = 1500, DRIVE = 300, DWELL = 2; // DRIVE: m/min off-route (garage to first stop), for "if it departs now"
const CLOSE = { 'yellow-red': 10, brown: 10, blue: 15, purple: 15, 'gray-day': 20, 'gray-night': 20 }; // window close, min after D

// Times in a scenario are minutes relative to D. Legs run one after another; `to` ends a leg, the last leg is open.
//   at: 'garage' | stopId          parked there
//   drive: [from, to]              straight line between two places (rough on purpose)
//   trip: lineId, dep: 'HH:MM'     driving that departure's trip, arriving back at the leg's end
//   route: lineId, from: t         driving D's route untracked from t (a start the 150 m rule rejects)
const SCENARIOS = [
  {
    id: 'mor-2030', label: 'Mor 20:30 · assigned bus', day: 'Tuesday', dayType: 'weekdays', tomorrow: 'weekdays', semesterLabel: 'Fall semester',
    line: 'purple', time: '20:30', rider: 'yuksel', span: [-9, 16], t: -5,
    outcomes: [
      { id: 'late2', label: 'Its bus departs 2 min late', start: 2,
        v: { plate: '06 DF 8064', kind: 'assigned', listed: -8, legs: [{ to: -6, at: 'garage' }, { to: -2, drive: ['garage', 'a1Kapisi'] }, { at: 'a1Kapisi' }] } },
      { id: 'late4', label: 'Its bus departs 4 min late', start: 4,
        v: { plate: '06 DF 8064', kind: 'assigned', listed: -8, legs: [{ to: -6, at: 'garage' }, { to: -2, drive: ['garage', 'a1Kapisi'] }, { at: 'a1Kapisi' }] } },
      { id: 'garage', label: 'Its bus stays in the garage; the 20:30 runs without signal', start: null,
        v: { plate: '06 DF 8064', kind: 'assigned', listed: -8, legs: [{ at: 'garage' }] } },
      { id: 'backtogarage', label: 'Its bus waits at A1 Kapısı, then drives back into the garage at 20:34', start: null,
        v: { plate: '06 DF 8064', kind: 'assigned', listed: -8, legs: [{ to: -6, at: 'garage' }, { to: -2, drive: ['garage', 'a1Kapisi'] }, { to: 3.5, at: 'a1Kapisi' }, { to: 5, drive: ['a1Kapisi', 'garage'] }, { at: 'garage' }] } },
      { id: 'offduty', label: 'Its bus goes off duty at A1 Kapısı at 20:31; the 20:30 runs without signal', start: null,
        v: { plate: '06 DF 8064', kind: 'assigned', listed: -8, unlisted: 1, legs: [{ to: -6, at: 'garage' }, { to: -2, drive: ['garage', 'a1Kapisi'] }, { at: 'a1Kapisi' }] } },
    ],
  },
  {
    id: 'gri-1530', label: 'Gri Sabah 15:30 · continuing bus', day: 'Saturday', dayType: 'weekends', tomorrow: 'weekends', semesterLabel: 'Summer school',
    line: 'gray-day', time: '15:30', rider: 'rektorluk', span: [-9, 21], t: -8,
    outcomes: [
      { id: 'ontime', label: 'The 14:30 bus is back at 15:24 and departs 15:31', start: 1,
        v: { plate: '06 DN 6789', kind: 'continuing', legs: [{ to: -6, trip: 'gray-day', dep: '14:30' }, { at: 'a2Metro' }] } },
      { id: 'lateback', label: 'The 14:30 bus is back at 15:33 and departs 15:34', start: 4,
        v: { plate: '06 DN 6789', kind: 'continuing', legs: [{ to: 3, trip: 'gray-day', dep: '14:30' }, { at: 'a2Metro' }] } },
      { id: 'offduty', label: 'The 14:30 bus is back at 15:24 and goes off duty at 15:27; the 15:30 runs without signal', start: null,
        v: { plate: '06 DN 6789', kind: 'continuing', unlisted: -3, legs: [{ to: -6, trip: 'gray-day', dep: '14:30' }, { at: 'a2Metro' }] } },
      { id: 'backoffduty', label: 'The 14:30 bus is back at 15:33 and goes off duty at 15:34; the 15:30 runs without signal', start: null,
        v: { plate: '06 DN 6789', kind: 'continuing', unlisted: 4, legs: [{ to: 3, trip: 'gray-day', dep: '14:30' }, { at: 'a2Metro' }] } },
    ],
  },
  {
    id: 'kahverengi-1820', label: 'Kahverengi 18:20 · bus back from Sarı-Kırmızı', day: 'Tuesday', dayType: 'weekdays', tomorrow: 'weekdays', semesterLabel: 'Fall semester',
    line: 'brown', time: '18:20', rider: 'yuksel', span: [-12, 12], t: -11,
    outcomes: [
      { id: 'ontime', label: 'The Sarı-Kırmızı 17:35 bus is back at 18:10, drives to A1 Kapısı and departs 18:21', start: 1,
        v: { plate: '06 GE 5354', kind: 'continuing', expectedFrom: -10, legs: [{ to: -10, trip: 'yellow-red', dep: '17:35' }, { to: -9, at: 'a2Metro' }, { to: -4, drive: ['a2Metro', 'a1Kapisi'] }, { at: 'a1Kapisi' }] } },
      { id: 'late3', label: 'The same bus departs 18:23', start: 3,
        v: { plate: '06 GE 5354', kind: 'continuing', expectedFrom: -10, legs: [{ to: -10, trip: 'yellow-red', dep: '17:35' }, { to: -9, at: 'a2Metro' }, { to: -4, drive: ['a2Metro', 'a1Kapisi'] }, { at: 'a1Kapisi' }] } },
      { id: 'stayed', label: 'The same bus is still at A2 Metro at 18:20, then drives over and departs 18:25', start: 4.5,
        v: { plate: '06 GE 5354', kind: 'continuing', expectedFrom: -10, lost: [0, "at 18:20 the first stop it is nearest to is A2 Metro Çıkışı, so the rule doesn't reach it"],
          legs: [{ to: -10, trip: 'yellow-red', dep: '17:35' }, { to: 0.5, at: 'a2Metro' }, { to: 4, drive: ['a2Metro', 'a1Kapisi'] }, { at: 'a1Kapisi' }] } },
      { id: 'offduty', label: 'The same bus goes off duty at A1 Kapısı at 18:18; the 18:20 runs without signal', start: null,
        v: { plate: '06 GE 5354', kind: 'continuing', expectedFrom: -10, unlisted: -2, legs: [{ to: -10, trip: 'yellow-red', dep: '17:35' }, { to: -9, at: 'a2Metro' }, { to: -4, drive: ['a2Metro', 'a1Kapisi'] }, { at: 'a1Kapisi' }] } },
    ],
  },
  {
    id: 'sari-1705', label: 'Sarı-Kırmızı 17:05 · nobody expected', day: 'Tuesday', dayType: 'weekdays', tomorrow: 'weekdays', semesterLabel: 'Fall semester',
    line: 'yellow-red', time: '17:05', rider: 'makine', span: [-6, 10], t: -3,
    outcomes: [
      { id: 'ghost', label: 'A bus without signal drives it (06 DF 8063, listed 16:52, stays in the garage)', start: null,
        v: { plate: '06 DF 8063', kind: 'none', listed: -13, legs: [{ at: 'garage' }] } },
      { id: 'false', label: '06 DF 8063, listed 16:52 for nothing, drives it and departs 17:06', start: 1,
        v: { plate: '06 DF 8063', kind: 'none', listed: -13, legs: [{ to: -4, at: 'garage' }, { to: -2, drive: ['garage', 'a2Metro'] }, { at: 'a2Metro' }] } },
      { id: 'rejected', label: "06 DF 8063 drives it, but its tracker's first fix comes 250 m out, so the start rule rejects the trip", start: 0.3, rejected: true,
        v: { plate: '06 DF 8063', kind: 'none', listed: -13, silentUntil: 1.2, legs: [{ to: -1.5, at: 'garage' }, { to: 0.3, drive: ['garage', 'a2Metro'] }, { route: 'yellow-red', from: 0.3 }] } },
    ],
  },
];

function fmtT(t) { const s = t < 0 ? '−' : '+', a = Math.abs(t), m = Math.floor(a), sec = Math.round((a - m) * 60); return `${s}${m}:${String(sec).padStart(2, '0')}`; }
function placePos(p) { return p === 'garage' ? GARAGE : [DATA.stops[p].lng, DATA.stops[p].lat]; }
function placeName(p) { return p === 'garage' ? 'the garage' : DATA.stops[p].name; }
function lerp(a, b, f) { return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]; }

// Where the scripted vehicle is at t: { pos, inGarage, at, driveTo, trip: {line, dep, dist, back}, route }
function vehicleAt(sc, v, t) {
  let t0 = -Infinity;
  for (let i = 0; i < v.legs.length; i++) {
    const leg = v.legs[i], t1 = leg.to ?? Infinity;
    if (t < t1 || i === v.legs.length - 1) {
      if (leg.at) return { pos: placePos(leg.at), inGarage: leg.at === 'garage', at: leg.at };
      if (leg.drive) { const f = Math.max(0, Math.min(1, (t - t0) / (t1 - t0))); return { pos: lerp(placePos(leg.drive[0]), placePos(leg.drive[1]), f), inGarage: false, driveTo: leg.drive[1] }; }
      if (leg.trip) {
        const L = LINES[leg.trip], start = svc(leg.dep) - svc(sc.time) + LATE, f = Math.max(0, Math.min(1, (t - start) / (t1 - start))), dist = f * L.length;
        return { pos: pointAt(leg.trip, dist), inGarage: false, trip: { line: leg.trip, dep: leg.dep, dist, back: t1, bearing: bearing(leg.trip, dist), section: sectionAt(leg.trip, dist) } };
      }
      if (leg.route) { const dist = Math.max(0, t - leg.from) * SPEED; return { pos: pointAt(leg.route, dist), inGarage: false, route: { line: leg.route, dist, bearing: bearing(leg.route, dist) } }; }
    }
    t0 = t1;
  }
}

// The rule, run on the script up to t. Returns { phase, lostAt, lostWhy, from } with phase one of
// 'none' (nobody expected) | 'waiting' (expected, not yet from its listing) | 'expected' | 'lost' | 'tracked'.
function ruleAt(sc, oc, t) {
  const v = oc.v, first = LINES[sc.line].visits[0].stop;
  const started = oc.start != null && !oc.rejected;
  if (started && t >= oc.start) return { phase: 'tracked', since: oc.start };
  if (v.kind === 'none') return { phase: 'none' };
  const from = v.expectedFrom ?? (v.kind === 'assigned' ? v.listed : -Infinity);
  if (t < from) return { phase: 'waiting', from };
  const losses = [], close = CLOSE[sc.line];
  if (v.lost) losses.push(v.lost);
  if (v.unlisted != null && v.kind === 'continuing' && !vehicleAt(sc, v, v.unlisted).trip) losses.push([v.unlisted, 'upstream unlisted it after it was back']);
  if (!(started && oc.start <= CHECK)) {
    const at3 = vehicleAt(sc, v, CHECK);
    if (at3.inGarage) losses.push([CHECK, 'in the garage at +3']);
    else if (hav(at3.pos, placePos(first)) > FAR) losses.push([CHECK, 'over 1.5 km from the first stop at +3']);
    else for (let x = CHECK; x <= close; x += 0.25) if (vehicleAt(sc, v, x).inGarage) { // back in the garage later, counted after the dwell
      if (x + DWELL <= close) losses.push([x + DWELL, `back in the garage at ${fmtT(x)}, counted after the 2-min dwell`]);
      break;
    }
  }
  losses.push([close, `the window closed at +${close}`]);
  const hit = losses.filter(([when]) => when <= t && !(started && oc.start <= when)).sort((a, b) => a[0] - b[0])[0];
  if (hit) return { phase: 'lost', lostAt: hit[0], lostWhy: hit[1], from };
  return { phase: 'expected', from };
}

// Where a ghost bus would be if D departed on time: the predictor's view of a departure nobody tracks.
function ghostAt(L, elapsed) {
  const dist = Math.max(0, elapsed - LATE) * SPEED, hw = 0.6 + 0.12 * Math.max(0, elapsed);
  return { dist, hw, range: [Math.max(0, dist - hw * SPEED), Math.min(L.length, dist + hw * SPEED)], pos: pointAt(L.id, dist), section: sectionAt(L.id, dist) };
}

// Resolve (scenario, outcome, t) into what the live side knows at that moment.
function resolveAt(sc, oc, t) {
  const D = svc(sc.time), now = D + t, L = LINES[sc.line], v = oc.v;
  const rule = ruleAt(sc, oc, t);
  const veh = vehicleAt(sc, v, t);
  const listed = (v.listed == null || t >= v.listed) && (v.unlisted == null || t < v.unlisted);
  const silent = v.silentUntil != null && t < v.silentUntil; // tracker not reporting yet: upstream still serves its garage fix
  const st = { sc, oc, t, now, D, rider: sc.rider, rule, vehicle: { ...veh, plate: v.plate, kind: v.kind, listedAt: v.listed != null ? clock(D + v.listed) : null, listed, silent } };
  if (silent) Object.assign(st.vehicle, { pos: GARAGE, inGarage: true, route: null, driveTo: null });

  // D itself
  const dep = { line: sc.line, time: sc.time, depMin: D, L, key: `${sc.line} ${sc.time}`, first: L.visits[0].stop };
  if (rule.phase === 'tracked') {
    dep.status = 'tracked'; dep.dist = Math.max(0, t - oc.start) * SPEED; dep.plate = v.plate; dep.late = oc.start;
    dep.pos = pointAt(sc.line, dep.dist); dep.bearing = bearing(sc.line, dep.dist); dep.section = sectionAt(sc.line, dep.dist);
  } else if (rule.phase === 'expected') {
    dep.status = 'expected'; dep.plate = v.plate;
    dep.exp = { kind: v.kind, onTrip: veh.trip || null, at: veh.at || null, driveTo: veh.driveTo || null, inGarage: veh.inGarage, pos: veh.pos,
      listedAt: st.vehicle.listedAt, back: veh.trip ? veh.trip.back : null, gone: !listed ? clock(D + v.unlisted) : null };
    dep.section = L.sections[0];
  } else {
    dep.status = t >= 0 ? 'ghost' : 'notyet';
  }
  if (t >= 0 && dep.status !== 'tracked') dep.ghost = ghostAt(L, t); // the on-time story, for ghost rows and for variants that show it early
  if (dep.status === 'ghost') Object.assign(dep, dep.ghost);
  st.dep = dep;

  // The vehicle's previous trip (a continuing bus still on it) is a tracked trip of its own.
  st.others = [];
  if (veh.trip && listed) st.others.push({ line: veh.trip.line, time: veh.trip.dep, key: `${veh.trip.line} ${veh.trip.dep}`, L: LINES[veh.trip.line], status: 'tracked', plate: v.plate,
    dist: veh.trip.dist, pos: veh.pos, bearing: veh.trip.bearing, section: veh.trip.section, prevOf: dep.key });
  // Other departures of the day: in progress at toy speed (tracked), or not departed yet.
  // The scripted vehicle's own trips are never redrawn at toy speed: once it is back, that departure is over.
  const block = DATA.schedule[sc.dayType] || {}, used = new Set([v.plate]);
  const own = new Set(v.legs.filter(l => l.trip).map(l => `${l.trip} ${l.dep}`));
  const pool = Object.keys(DATA.vehicles).filter(p => !used.has(p));
  let pi = 0;
  st.later = [];
  for (const [line, times] of Object.entries(block)) for (const time of times) {
    const key = `${line} ${time}`, m = svc(time);
    if (key === dep.key || own.has(key) || st.others.some(o => o.key === key)) continue;
    if (m > now) { st.later.push({ line, time, key, depMin: m, L: LINES[line], status: 'notyet' }); continue; }
    const dist = (now - m - LATE) * SPEED;
    if (dist > 0 && dist < LINES[line].length) st.others.push({ line, time, key, L: LINES[line], status: 'tracked', plate: pool[pi++ % pool.length], dist, pos: pointAt(line, dist), bearing: bearing(line, dist), section: sectionAt(line, dist) });
  }
  st.later.sort((a, b) => a.depMin - b.depMin);

  // An unmatched vehicle: listed, neither driving D nor expected for it, out of the garage and on campus.
  st.unmatched = [];
  const drivingD = rule.phase === 'tracked', expected = rule.phase === 'expected';
  if (listed && !drivingD && !expected && !veh.trip && !st.vehicle.inGarage) {
    const u = { plate: v.plate, key: `u:${v.plate}`, pos: st.vehicle.pos, listedAt: st.vehicle.listedAt, bearing: veh.route ? veh.route.bearing : null };
    if (veh.route) u.onRoute = { line: veh.route.line, dist: veh.route.dist }; // physically driving D, untracked as a trip
    st.unmatched.push(u);
  }

  // Lines for the map: D's line and anything in progress are drawn; a line starting within the hour is dim.
  const running = new Set([sc.line, ...st.others.map(o => o.line)]);
  st.lines = [...running];
  st.soon = [...new Set(st.later.filter(d => !running.has(d.line) && d.depMin - now <= SOON).map(d => d.line))];
  const today = new Set([...st.lines, ...st.later.map(d => d.line)]);
  st.finished = Object.keys(block).filter(l => !today.has(l));
  st.next = {}; for (const l of st.finished) st.next[l] = finishedText(sc, l);
  st.fit = [...new Set([sc.line, ...(veh.trip ? [veh.trip.line] : [])])];
  return st;
}

function lateText(t) { return t < 1 ? 'due to depart now' : `${Math.floor(t)} min late`; }
