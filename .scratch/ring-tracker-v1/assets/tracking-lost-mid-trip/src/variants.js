// PROTOTYPE variants (ticket 23, rounds 1–2): answers to "how does the map show a tracked bus that loses its tracking mid-trip?"
// Estimates are made the same way in all three: the arrival estimate made at the trip's latest fix, counted down since then
// (the tracked estimate at its horizon from that fix). All three drop the trip once even its late estimate has it arrived,
// or once its vehicle is listed again anywhere but on the route ahead, and all three go back to tracked with the next fix.
// They differ in when the bus stops reading as tracked, where its pin is, and what its rows say.
//   A  Carry on: pins glide along the route at the bus's pace between fixes. Once the latest fix is over 60 s old, or the
//      listing closes, the pin fades and keeps gliding from that fix, and the rows turn into ranges: "No signal since 16:47".
//   B  Last seen: pins sit on the latest fix. Once it is over 60 s old, or the listing closes, the pin fades and stays there,
//      tagged with how long ago, and the rows stop estimating: facts only.
//   C  Upstream decides: pins sit on the latest fix, and the bus stays tracked for as long as upstream lists it, however old
//      the fix. When the listing closes it turns into a ghost bus carried on from its last fix.
//   D  Carry on as a ghost (round 2): A's switch and glide, but once the switch comes the bus is a ghost bus like any other,
//      with the ghost pin, row and sheet from ticket 16, carried on from its last fix. Back to tracked with the next fix.
const HWK = 0.1; // toy range: half-width 0.3 + HWK × the horizon from the fix, in minutes

function fromFix(st, v) { const f = st.dep.trip.fix, h = (v.dist - f.dist) / SPEED, eta = h - (st.t - f.t); return { h, eta, hw: 0.3 + HWK * h }; }
function carried(st) { // where the bus should be by now, from its latest fix at its pace, and the stretch it is probably on
  const d = st.dep, f = d.trip.fix, since = st.t - f.t, dist = Math.min(d.L.length, f.dist + since * SPEED), hw = 0.3 + HWK * since;
  return { dist, since, range: [Math.max(0, dist - hw * SPEED), Math.min(d.L.length, dist + hw * SPEED)] };
}
function phase(V, st) {
  const d = st.dep, tr = d.trip;
  if (tr.back === 'ended' || tr.arrived) return 'gone';
  if (tr.listed && (V.switchAt === 'listing' || tr.age <= STALE)) return 'tracked';
  const hEnd = (d.L.length - tr.fix.dist) / SPEED;
  if (st.t - tr.fix.t > hEnd + 0.3 + HWK * hEnd) return 'gone'; // even its late estimate has it arrived
  return 'lost';
}
function depView(V, st) { // D as the variant draws it
  const d = st.dep, ph = phase(V, st), f = d.trip.fix, c = carried(st);
  const dist = V.glide || (ph === 'lost' && V.look !== 'lastseen') ? c.dist : f.dist;
  return Object.assign(d, { ph, c, dist, pos: pointAt(d.line, dist), bearing: bearing(d.line, dist), section: sectionAt(d.line, dist) });
}
function seenAt(d, dist) { // "at Jeoloji" / "near Jeoloji": the stop nearest a fix
  const v = d.L.visits.reduce((b, x) => Math.abs(x.dist - dist) < Math.abs(b.dist - dist) ? x : b);
  return `${Math.abs(v.dist - dist) < 80 ? 'at' : 'near'} ${v.name}`;
}
function agoText(m) { return m < 1 ? 'just now' : `${Math.floor(m)} min ago`; }

function rowD(V, st, v) {
  const d = depView(V, st); if (d.ph === 'gone') return null;
  const e = fromFix(st, v), f = d.trip.fix, sec = sectionAt(d.line, v.dist), as = asFirst(d.line, sec), since = clock(d.depMin + f.t);
  if (d.ph === 'tracked') {
    if (v.dist <= f.dist + 30) return null;
    return { eta: e.eta, group: 'now', html: rowHtml({ sec, kind: 'tracked', main: fmtMin(Math.max(0, e.eta)), small: `usually ${fmtRange(e.eta - e.hw, e.eta + e.hw)}`,
      sub: `${stopsAway(d, d.dist, v)} · ${departedText(d, as)}` }) };
  }
  if (e.eta + e.hw < 0) return null; // passed even in the late case
  if (V.look === 'asghost') { const [a, b] = nearStops({ L: d.L, range: d.c.range }); return { eta: e.eta, group: 'now', html: rowHtml({ sec, kind: 'ghost',
    main: fmtRange(e.eta - e.hw, e.eta + e.hw), small: `most likely ${fmtMin(Math.max(0, e.eta))}`, etaCls: 'ghost', sub: `Departure ${d.time}${as}, no signal. Probably between ${a} and ${b}.` }) }; }
  if (V.look === 'lastseen') return { eta: e.eta, group: 'now', html: rowHtml({ sec, kind: 'unknown', main: '?', small: 'no estimate', etaCls: 'ghost',
    sub: `No signal. Last seen ${seenAt(d, f.dist)} at ${since}, ${agoText(d.c.since)}. ${cap(departedText(d, as))}.` }) };
  const [a, b] = nearStops({ L: d.L, range: d.c.range });
  return { eta: e.eta, group: 'now', html: rowHtml({ sec, kind: V.look === 'ghost' ? 'ghost' : 'nosignal', main: fmtRange(e.eta - e.hw, e.eta + e.hw),
    small: `most likely ${fmtMin(Math.max(0, e.eta))}`, etaCls: 'ghost', sub: `No signal since ${since}, ${departedText(d, as)}. Probably between ${a} and ${b}.` }) };
}
function pinsD(V, st) {
  const d = depView(V, st); if (d.ph === 'gone') return [];
  const pin = (html, z) => [{ key: d.key, pos: d.pos, html, z, focus: { line: d.line, from: d.dist } }];
  if (d.ph === 'tracked') return pin(pinHtml({ color: d.section.color, bearing: d.bearing }), 20);
  if (V.look === 'ghost' || V.look === 'asghost') return pin(pinHtml({ cls: 'ghost', color: d.section.color, glyph: '👻' }), 18);
  if (V.look === 'lastseen') return pin(pinHtml({ cls: 'nosignal', color: d.section.color, tag: agoText(d.c.since) }), 18);
  return pin(pinHtml({ cls: 'nosignal', color: d.section.color, bearing: d.bearing }), 18);
}
function sheetD(V, st, key) {
  const d = depView(V, st);
  if (key !== d.key) return baseSheet(st, key);
  if (d.ph === 'gone') return null;
  const f = d.trip.fix, since = clock(d.depMin + f.t), as = asFirst(d.line, d.section), [a, b] = nearStops({ L: d.L, range: d.c.range });
  if (d.ph === 'tracked') {
    const s = trackedSheet(d), gap = d.trip.silences[d.trip.silences.length - 1];
    if (gap && V.look !== 'asghost') s.status += ` · no signal ${clock(d.depMin + gap[0])}–${clock(d.depMin + gap[1])}`;
    return s;
  }
  if (V.look === 'asghost') return { title: sheetTitle(d.section, 'ghost'), status: `Ghost bus · departure ${d.time}${as}, no signal`,
    kv: [['Departure', d.time + as], ['Probably between', `${a} and ${b}`], ['Confidence', `p10–p90 ±${(0.3 + HWK * d.c.since).toFixed(1)} min`]] };
  if (V.look === 'ghost') return { title: sheetTitle(d.section, 'ghost'), status: `Ghost bus · ${departedText(d, as)}, no signal since ${since}`,
    kv: [...busKv(d), ['Probably between', `${a} and ${b}`]] };
  if (V.look === 'lastseen') return { title: sheetTitle(d.section, 'nosignal'), status: `Last seen ${since} ${seenAt(d, f.dist)} · ${departedText(d, as)}`,
    kv: busKv(d), note: 'No arrival estimate until its signal is back.' };
  return { title: sheetTitle(d.section, 'nosignal'), status: `No signal since ${since} · ${departedText(d, as)}`,
    kv: [...busKv(d), ['Last fix', `${since} ${seenAt(d, f.dist)}`], ['Probably between', `${a} and ${b}`]] };
}

const VARIANTS = {
  A: { name: 'Carry on', glide: true, switchAt: 'age', look: 'nosignal' },
  B: { name: 'Last seen', glide: false, switchAt: 'age', look: 'lastseen' },
  C: { name: 'Upstream decides', glide: false, switchAt: 'listing', look: 'ghost' },
  D: { name: 'Carry on as a ghost', glide: true, switchAt: 'age', look: 'asghost' },
};
for (const V of Object.values(VARIANTS)) Object.assign(V, { rowD: (st, v) => rowD(V, st, v), pinsD: st => pinsD(V, st), sheet: (st, key) => sheetD(V, st, key) });
