// PROTOTYPE timeline (ticket 23, round 1). One tracked trip D per scenario; the bar scrubs "now" from a couple of minutes
// before its tracking goes to past its arrival. Each outcome scripts what really happens: where the bus is, when its tracker
// produces fixes, and when upstream lists it, modelled on the lost trips in checks/out/lost_trips.txt. The live side
// (resolveAt) sees only what the logger would: the fixes upstream serves while it lists the bus, each fix's age, and the
// listing closing and opening again. The variants (variants.js) decide how that reads.
const CAD = 25 / 60;         // min between fixes while the bus drives (16–30 s)
const SLOW = 0.5;            // a standing bus's tracker stops producing fixes after about this long (it slows to one per 300 s)
const DROP = 4.6;            // upstream drops a silent tracker about this long after its last fix (216–282 s, Aug–Sep 2026)
const POLLS = 10 / 60;       // the logger closes a listing after 10 polls without the plate
const RESUME = 15;           // listed again within 15 min of closing, on the route ahead, before arriving: the trip resumes (ticket 05)
const STALE = 1;             // A and B: a fix over 60 s old reads as no signal

// Times in an outcome are minutes from the moment the bus reaches the scenario's `loss` stop.
//   dead: [from, to]    its tracker produces no fixes (to: null, never again)
//   closed: t           upstream closes its listing while the tracker still works (upstream's own timetable at work)
//   stands: [{ at, for }]  it stands at that stop for so many minutes
const SCENARIOS = [
  {
    id: 'sari-dead', label: 'Sarı-Kırmızı 16:30 · its tracker dies at Jeoloji', day: 'Tuesday', dayType: 'weekdays', tomorrow: 'weekdays',
    line: 'yellow-red', time: '16:30', plate: '06 FZ 9974', loss: 'jeoloji', rider: 'rektorluk', after: 'arrival',
    outcomes: [
      { id: 'never', label: 'Never listed again; it drives on without signal', dead: [0, null],
        note: 'Upstream serves the last fix for 4–5 min (216–282 s in Aug–Sep), then drops the bus. 149 of 240 lost trips are never listed again within 3 h; 06 FZ 9974 on 11 Aug at Jeoloji is one.' },
      { id: 'resumed', label: 'Listed again 9 min later, 2.5 km on', dead: [0, 9],
        note: 'The tracker comes back while the bus drives on. 15 of 240 lost trips are resumed, listed again 6–14 min later (p50 9).' },
      { id: 'stood', label: 'Stands at Jeoloji 9 min without signal, then listed again there', dead: [0, 9.2], stands: [{ at: 'jeoloji', for: 9 }],
        note: 'Two resumed trips (9 Oct, 16 Feb) moved under 60 m in 8–10 min unlisted.' },
    ],
  },
  {
    id: 'gri-closed', label: 'Gri Akşam 20:30 · upstream closes its listing at A1 Kapısı', day: 'Saturday', dayType: 'weekends', tomorrow: 'weekends',
    line: 'gray-night', time: '20:30', plate: '06 DN 6789', loss: 'a1Kapisi', rider: 'rektorluk', after: 'arrival',
    outcomes: [
      { id: 'closed', label: 'Its listing closes with a fresh fix; it drives the rest without signal', closed: 0,
        note: 'Summer School 2026 Gri Akşam and Gri Sabah trips lose their listing at A1 Kapısı with a fix 0 s old. Of 23 such Gri Akşam trips, 11 were listed again in the garage and 8 not within 3 h.' },
    ],
  },
  {
    id: 'sari-stand', label: 'Sarı-Kırmızı 11:30 · stands at Rektörlük, tracker working', day: 'Tuesday', dayType: 'weekdays', tomorrow: 'weekdays',
    line: 'yellow-red', time: '11:30', plate: '06 DF 8064', loss: 'rektorluk', rider: 'doguYurtlar', after: 6,
    outcomes: [
      { id: 'long', label: 'Stands 2.6 min; its fix gets about 2.5 min old', stands: [{ at: 'rektorluk', for: 2.6 }],
        note: '06 DF 8064 on 3 Aug stood at Rektörlük with a fix up to 156 s old. 4 of 494 arrived trips in Aug–Sep had a fix over 60 s old, all standing still.' },
      { id: 'short', label: 'Stands 1.6 min; its fix gets about 1.5 min old', stands: [{ at: 'rektorluk', for: 1.6 }],
        note: '06 GE 5352 on 4 Sep stood at Ziraat with a fix up to 96 s old.' },
    ],
  },
];

function fmtT(t) { const s = t < 0 ? '−' : '+', a = Math.abs(t), m = Math.floor(a + 1e-9), sec = Math.round((a - m) * 60) % 60; return `${s}${m}:${String(sec).padStart(2, '0')}`; }
function clockS(mins) { const x = Math.round(mins * 60), h = (Math.floor(x / 3600) + 6) % 24, m = Math.floor(x / 60) % 60, s = x % 60; return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`; }
function fmtAge(m) { const s = Math.round(m * 60); return s < 60 ? `${s} s` : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; }
function visitDist(line, stop) { return LINES[line].visits.find(v => v.stop === stop).dist; }

// What really happens, precomputed per outcome. Times are minutes from the departure time D.
const PLANS = {};
function plan(sc, oc) {
  const key = `${sc.id}/${oc.id}`; if (PLANS[key]) return PLANS[key];
  const L = LINES[sc.line];
  const stands = (oc.stands || []).map(s => ({ stop: s.at, dist: visitDist(sc.line, s.at), dur: s.for })).sort((a, b) => a.dist - b.dist);
  const reach = dist => { let d = 0, c = LATE; for (const s of stands) { if (dist <= s.dist) break; c += (s.dist - d) / SPEED + s.dur; d = s.dist; } return c + (dist - d) / SPEED; };
  const distAt = t => {
    let d = 0, c = LATE; if (t <= c) return 0;
    for (const s of stands) { const r = c + (s.dist - d) / SPEED; if (t < r) return d + (t - c) * SPEED; if (t < r + s.dur) return s.dist; d = s.dist; c = r + s.dur; }
    return Math.min(L.length, d + (t - c) * SPEED);
  };
  const standAt = t => stands.find(s => t >= reach(s.dist) && t < reach(s.dist) + s.dur);
  const tL = reach(visitDist(sc.line, sc.loss)), arrive = reach(L.length);
  const dead = oc.dead ? [tL + oc.dead[0], oc.dead[1] == null ? Infinity : tL + oc.dead[1]] : null;
  const alive = t => !dead || t < dead[0] || t >= dead[1];
  // the fixes the tracker produces: every CAD while driving, none after SLOW standing, none while dead, one as it comes back
  const fixes = [];
  for (let k = 0; ; k++) {
    const f = -3 + k * CAD; if (f > arrive + 8) break;
    if (!alive(f)) continue;
    const s = standAt(f); if (s && f - reach(s.dist) > SLOW) continue;
    fixes.push(f);
  }
  if (dead && dead[1] < Infinity) { fixes.push(dead[1]); fixes.sort((a, b) => a - b); }
  // upstream's listing: dropped DROP after a silent tracker's last fix, closed by upstream, listed again when the tracker is back
  let unlisted = Infinity, relisted = Infinity;
  if (oc.closed != null) unlisted = tL + oc.closed;
  if (dead) {
    const last = Math.max(...fixes.filter(f => f < dead[0])), drop = last + DROP + POLLS;
    if (drop < dead[1]) { unlisted = Math.min(unlisted, drop); relisted = dead[1]; }
  }
  const listed = t => t < unlisted || t >= relisted;
  const seen = fixes.filter(listed); // what the logger observes
  let back = null;
  if (relisted < Infinity) {
    const d0 = distAt(Math.max(...seen.filter(f => f < unlisted))), d1 = distAt(relisted);
    back = relisted - unlisted <= RESUME && relisted < arrive && d1 >= d0 - 50 ? 'resumed' : 'ended';
  }
  const end = sc.after === 'arrival' ? arrive + 4 : tL + sc.after;
  return (PLANS[key] = { L, stands, reach, distAt, standAt, tL, arrive, dead, alive, fixes, seen, unlisted, relisted, listed, back, span: [tL - 2, end] });
}

// Resolve (scenario, outcome, t) into what the live side knows at that moment.
function resolveAt(sc, oc, t) {
  const p = plan(sc, oc), D = svc(sc.time), now = D + t, L = LINES[sc.line];
  const seen = p.seen.filter(f => f <= t + 1e-9), ft = seen[seen.length - 1];
  const fix = { t: ft, dist: p.distAt(ft) };
  // silences the live side has seen end: gaps between fixes over STALE, for "no signal 16:40–16:49" once it's back
  const silences = []; for (let i = 1; i < seen.length; i++) if (seen[i] - seen[i - 1] > STALE) silences.push([seen[i - 1], seen[i]]);
  const trip = {
    fix, age: t - ft, listed: p.listed(t), silences,
    unlistedAt: t >= p.unlisted ? p.unlisted : null, relistedAt: t >= p.relisted ? p.relisted : null, back: t >= p.relisted ? p.back : null,
    arrived: fix.dist >= L.length - 1,
  };
  const truth = { dist: p.distAt(t), stand: p.standAt(t), alive: p.alive(t), arrived: t >= p.arrive };
  const dep = { line: sc.line, time: sc.time, depMin: D, L, key: `${sc.line} ${sc.time}`, first: L.visits[0].stop, plate: sc.plate, late: LATE, trip };
  const st = { sc, oc, t, now, D, rider: sc.rider, dep, truth, plan: p };

  // Other departures of the day: in progress at toy speed (tracked), or not departed yet.
  const block = DATA.schedule[sc.dayType] || {}, pool = Object.keys(DATA.vehicles).filter(x => x !== sc.plate);
  let pi = 0;
  st.others = []; st.later = [];
  for (const [line, times] of Object.entries(block)) for (const time of times) {
    const key = `${line} ${time}`, m = svc(time);
    if (key === dep.key) continue;
    if (m > now) { st.later.push({ line, time, key, depMin: m, L: LINES[line], status: 'notyet' }); continue; }
    const dist = (now - m - LATE) * SPEED;
    if (dist > 0 && dist < LINES[line].length) st.others.push({ line, time, key, L: LINES[line], status: 'tracked', plate: pool[pi++ % pool.length], dist, pos: pointAt(line, dist), bearing: bearing(line, dist), section: sectionAt(line, dist), late: LATE, depMin: m });
  }
  st.later.sort((a, b) => a.depMin - b.depMin);
  st.unmatched = [];
  const running = new Set([sc.line, ...st.others.map(o => o.line)]);
  st.lines = [...running];
  st.soon = [...new Set(st.later.filter(d => !running.has(d.line) && d.depMin - now <= SOON).map(d => d.line))];
  const today = new Set([...st.lines, ...st.later.map(d => d.line)]);
  st.finished = Object.keys(block).filter(l => !today.has(l));
  st.next = {}; for (const l of st.finished) st.next[l] = finishedText(sc, l);
  st.fit = [sc.line];
  return st;
}

// Where the bus really is, in words, for the prototype bar
function truthText(st) {
  const p = st.plan, tr = st.truth, L = p.L;
  if (tr.arrived) return 'arrived';
  if (tr.stand) return `standing at ${stopName(tr.stand.stop)}`;
  const prev = L.visits.filter(v => v.dist <= tr.dist + 1).pop();
  return `driving on from ${prev.name}`;
}
