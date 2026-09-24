// PROTOTYPE shell: the map + stop sheet settled in ticket 07, mounted once per scenario and updated on every tick of the time bar.
// Everything about departure D that ticket 16 asks (a waiting or continuing bus after its departure time, a fresh ghost bus,
// two pins for one bus) is decided by the current variant (variants.js). Everything else reads as ticket 07 settled it.

// ---- shared reading of one departure, used by every variant ----
function firstName(dep) { return stopName(dep.first); }
// A departure is timed by where it starts: a row or sheet showing a later section (the Kırmızı part of a Sarı-Kırmızı trip)
// says which section that time belongs to, "departs 17:05 as Sarı Ring".
function asFirst(line, sec) { const f = LINES[line].sections[0]; return sec === f ? '' : ` as ${secName(f)}`; }
function etaExpected(st, e, v) { // an expected vehicle's arrival at visit v: from its departure time, or from now if it's late
  const dep = st.dep, first = placePos(dep.first);
  const readyIn = e.onTrip ? e.back - st.t : e.at === dep.first ? 0 : hav(e.pos, first) / DRIVE;
  return Math.max(-st.t + LATE, readyIn + 0.5) + v.dist / SPEED;
}
function whereText(e, dep) { // where the expected bus is, for "Bus is …"
  if (e.gone) return `without signal since ${e.gone}`;
  if (e.inGarage) return 'at the garage';
  if (e.at === dep.first) return `waiting at ${firstName(dep)}`;
  if (e.at) return `at ${stopName(e.at)}`;
  if (e.driveTo) return `on its way to ${placeName(e.driveTo)}`;
  return 'nearby';
}
function preSub(st, e, as = '') { // before the departure time: where the bus is, never another departure's time unless it's the same line
  const dep = st.dep;
  if (e.onTrip) return `The ${e.onTrip.dep} bus should be back by ${clock(dep.depMin + e.back)} to drive it.`;
  if (e.at === dep.first || e.driveTo === dep.first) return `Bus is ${whereText(e, dep)}, departs at ${dep.time}${as}.`;
  return `Bus is ${whereText(e, dep)}, departs ${firstName(dep)} at ${dep.time}${as}.`;
}
function rowHtml({ sec, kind, main, small, etaCls = '', sub = '', cls = '' }) {
  return `<div class="row ${cls}"><div class="title"><span class="swatch" style="background:${sec.color}"></span>${secName(sec)}${iconHtml(kind, sec.color)}</div>`
    + `<div class="eta ${etaCls}">${main}<small>${small}</small></div>${sub ? `<div class="sub">${sub}</div>` : ''}</div>`;
}
function departedText(d, as = '') { return d.late >= 2 ? `departed ${clock(d.depMin + d.late)}${as}, ${Math.floor(d.late)} min late` : `departed ${d.time}${as}`; }
function trackedRow(st, d, v) {
  if (v.dist <= d.dist + 30) return null;
  const eta = (v.dist - d.dist) / SPEED, hw = 0.3 + 0.05 * eta, stopsLeft = d.L.visits.filter(x => x.dist > d.dist + 30 && x.dist <= v.dist).length;
  const sec = sectionAt(d.line, v.dist);
  return { eta, group: 'now', html: rowHtml({ sec, kind: 'tracked', main: fmtMin(eta), small: `usually ${fmtRange(eta - hw, eta + hw)}`,
    sub: `${stopsLeft === 1 ? 'At the previous stop' : `${stopsLeft} stops away`} · ${departedText(d, asFirst(d.line, sec))}` }) };
}
function ghostRow(st, d, g, v, extra = '') { // g: the on-time ghost projection
  if (v.dist <= g.range[0]) return null; // already passed even in the pessimistic case
  const eta = (v.dist - g.dist) / SPEED, [a, b] = nearStops({ L: d.L, range: g.range }), sec = sectionAt(d.line, v.dist);
  return { eta, group: 'now', html: rowHtml({ sec, kind: 'ghost', main: fmtRange(eta - g.hw, eta + g.hw), small: `most likely ${fmtMin(eta)}`, etaCls: 'ghost',
    sub: `Departure ${d.time}${asFirst(d.line, sec)}, no signal. Probably between ${a} and ${b}.${extra}` }) };
}
function notyetRow(st, d, v, repeat) {
  const eta = (d.depMin + LATE - st.now) + v.dist / SPEED, sec = sectionAt(d.line, v.dist);
  return { eta, group: 'later', html: rowHtml({ sec, kind: 'notyet', cls: 'later', etaCls: 'dim',
    main: eta <= 60 ? fmtMin(eta) : `~${clock(st.now + eta)}`, small: `departs ${d.time}${asFirst(d.line, sec)}` }) };
}
function expectedPreRow(st, v, repeat) { // before the departure time: the same in every variant
  const dep = st.dep, e = dep.exp, eta = etaExpected(st, e, v), sec = sectionAt(dep.line, v.dist), as = asFirst(dep.line, sec);
  if (e.onTrip) return { eta, group: 'later', html: rowHtml({ sec, kind: 'notyet', cls: 'later', etaCls: 'dim', main: fmtMin(eta), small: `departs ${dep.time}${as}`, sub: repeat ? '' : preSub(st, e, as) }) };
  return { eta, group: 'now', html: rowHtml({ sec, kind: 'waiting', etaCls: 'dim', main: fmtMin(eta), small: `departs ${dep.time}${as}`, sub: repeat ? '' : preSub(st, e, as) }) };
}
// Rows of D at one visit, as ticket 07 reads them. Returns undefined for the cases a variant must decide.
function baseRowD(st, v, repeat) {
  const d = st.dep;
  if (d.status === 'tracked') return trackedRow(st, d, v);
  if (d.status === 'ghost') return ghostRow(st, d, d, v);
  if (d.status === 'notyet') return notyetRow(st, d, v, repeat);
  if (d.status === 'expected' && st.t < 0) return expectedPreRow(st, v, repeat);
  return undefined;
}

// Pins. Each: { key, pos, html, z, focus: {line, from} | null }. A key opens that pin's sheet.
function trackedPin(d) { return { key: d.key, pos: d.pos, html: pinHtml({ color: d.section.color, bearing: d.bearing }), z: 20, focus: { line: d.line, from: d.dist } }; }
function ghostPin(d, g, cls = '') { return { key: d.key, pos: g.pos, html: pinHtml({ cls: `ghost ${cls}`, color: g.section.color, glyph: '👻' }), z: 18, focus: { line: d.line, from: g.dist } }; }
function waitingPin(d) { return { key: d.key, pos: d.exp.pos, html: pinHtml({ cls: `waiting ${d.exp.gone ? 'faint' : ''}`, glyph: '⏱' }), z: 16, focus: { line: d.line, from: 0 } }; }
function unmatchedPin(u, key = u.key) { return { key, pos: u.pos, html: pinHtml({ cls: 'unassigned', glyph: '?', bearing: u.bearing }), z: 14, focus: null }; }
function basePinsD(st) {
  const d = st.dep, out = [];
  if (d.status === 'tracked') out.push(trackedPin(d));
  else if (d.status === 'ghost') out.push(ghostPin(d, d));
  else if (d.status === 'expected' && !d.exp.onTrip) out.push(waitingPin(d));
  return out;
}

// Sheets: { title, status, kv: [[k, v]], note }
function sheetTitle(sec, kind, text = secName(sec)) { return `<span class="swatch" style="background:${sec.color}"></span>${text}${iconHtml(kind, sec.color)}`; }
function plateHtml(p) { return p ? `<span class="plate">${p}</span>` : '—'; }
function trackedSheet(d) {
  const as = asFirst(d.line, d.section);
  return { title: sheetTitle(d.section, 'tracked'), status: `Tracked · ${departedText(d, as)}`, kv: [['Departure', d.time + as], ['Plate', plateHtml(d.plate)], ['Bus', busText(d.plate)], ['Doors', busDoors(d.plate)]] };
}
function ghostSheet(d, g, note = '') {
  const [a, b] = nearStops({ L: d.L, range: g.range }), as = asFirst(d.line, g.section);
  return { title: sheetTitle(g.section, 'ghost'), status: `Ghost bus · departure ${d.time}${as}, no signal`, kv: [['Departure', d.time + as], ['Probably between', `${a} and ${b}`], ['Confidence', spreadText(g)]], note };
}
function busKv(d) {
  const e = d.exp, kv = [['Departure', d.time], ['Plate', plateHtml(d.plate)], ['Bus', busText(d.plate)], ['Doors', busDoors(d.plate)]];
  if (e.kind === 'assigned') kv.push(['Listed at', e.listedAt]);
  return kv;
}
function waitingSheet(st, status) { const d = st.dep; return { title: sheetTitle(d.L.sections[0], 'waiting'), status, kv: busKv(d) }; }
function unmatchedSheet(u, note = '') {
  return { title: `${iconHtml('unidentified')}Unknown Ring`, status: 'Listed, on no departure',
    kv: [['Departure', 'Unknown'], ['Plate', plateHtml(u.plate)], ['Bus', busText(u.plate)], ['Doors', busDoors(u.plate)], ['Listed at', u.listedAt || '—']], note: `No arrival estimate.${note ? ' ' + note : ''}` };
}
function baseSheet(st, key) {
  const d = st.dep;
  if (key === d.key) {
    if (d.status === 'tracked') return trackedSheet(d);
    if (d.status === 'ghost') return ghostSheet(d, d);
    if (d.status === 'expected' && st.t < 0) return waitingSheet(st, `${cap(whereText(d.exp, d))} · departs ${firstName(d)} at ${d.time}`);
    return undefined;
  }
  const o = st.others.find(x => x.key === key); if (o) return trackedSheet(o);
  const u = st.unmatched.find(x => x.key === key); if (u) return unmatchedSheet(u);
  return null;
}
function cap(s) { return s[0].toUpperCase() + s.slice(1); }

// ---- the page ----
const Shell = {
  S: { stop: null, sheet: 'stop', q: '', key: null, back: 'stop' }, // sheet: 'stop' | 'find' | 'vehicle' | 'closed'
  mount(root, st) {
    const S = Shell.S; Object.assign(S, { stop: st.rider, sheet: 'stop', key: null, back: 'stop' });
    root.innerHTML = `<div class="mapwrap"><div class="map" id="a-map"></div><button class="findpill" id="a-find" hidden>🔍 Which stop are you at?</button></div><div class="sheet" id="a-sheet"></div>`;
    Shell.root = root; Shell.st = st; Shell.map = null; Shell.layers = {};
    Shell.paint();
    const map = Shell.map = makeMap(root.querySelector('#a-map'));
    fitLines(map, st.fit, [10, 10], [GARAGE]);
    if (!map._dead) map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
    root.querySelector('#a-find').addEventListener('click', () => { S.sheet = 'find'; S.q = ''; Shell.paint(); });
    Shell.update(st);
  },
  update(st) {
    Shell.st = st;
    const V = VARIANTS[Shell.variant];
    Shell.pins = [...V.pinsD(st), ...st.others.map(trackedPin), ...(V.pinsU ? V.pinsU(st) : st.unmatched.map(u => unmatchedPin(u)))];
    Shell.drawStops(); Shell.drawPins(); Shell.paint();
  },
  drawStops() {
    const S = Shell.S, st = Shell.st, map = Shell.map; if (!map) return;
    const sig = `${st.lines.join()}|${st.soon.join()}|${S.stop}`;
    if (Shell.layers.stopsSig === sig) return;
    if (Shell.layers.stops) Shell.layers.stops.remove();
    Shell.layers.stops = drawStops(map, st.lines, S.stop, { onPick: Shell.pick, dimLines: st.soon }); Shell.layers.stopsSig = sig;
  },
  drawPins() {
    const map = Shell.map; if (!map) return;
    if (Shell.layers.pins) Shell.layers.pins.remove();
    const g = Shell.layers.pins = group(map), sel = Shell.S.sheet === 'vehicle' ? Shell.S.key : null;
    for (const p of Shell.pins) marker(map, g, p.pos, `<div class="pin-hit">${p.html.replace('class="pin ', `class="pin ${p.key === sel ? 'sel ' : ''}`)}</div>`, { z: p.z, onClick: () => Shell.pickPin(p) });
    // what is left of the selected bus's route
    if (Shell.layers.focus) { Shell.layers.focus.remove(); Shell.layers.focus = null; }
    const f = sel && Shell.pins.find(p => p.key === sel && p.focus);
    if (f) Shell.layers.focus = drawRoutes(map, [f.focus.line], { from: f.focus.from });
  },
  pick(stop) { Shell.S.stop = stop; Shell.S.sheet = 'stop'; Shell.drawStops(); Shell.paint(); },
  pickPin(p) {
    const S = Shell.S; if (S.sheet !== 'vehicle') S.back = S.sheet === 'closed' ? 'closed' : 'stop';
    S.key = p.key; S.sheet = 'vehicle'; Shell.drawPins(); Shell.paint();
  },
  paint() {
    const S = Shell.S, st = Shell.st, root = Shell.root, sheet = root.querySelector('#a-sheet'), pill = root.querySelector('#a-find');
    if (S.sheet === 'vehicle' && !(Shell.pins || []).some(p => p.key === S.key)) { S.sheet = S.back; if (Shell.map) Shell.drawPins(); } // its pin went away
    pill.hidden = S.sheet !== 'closed'; sheet.hidden = S.sheet === 'closed'; sheet.classList.toggle('finding', S.sheet === 'find');
    if (S.sheet === 'find') { if (!sheet.querySelector('#a-q')) Shell.finder(sheet); }
    else if (S.sheet === 'stop') Shell.stopSheet(sheet);
    else if (S.sheet === 'vehicle') Shell.vehicleSheet(sheet);
    if (Shell.map && !Shell.map._dead) Shell.map.resize();
  },
  swatches(stopId) {
    const st = Shell.st, seen = new Map(), today = [...st.lines, ...st.soon, ...st.later.map(d => d.line)];
    for (const l of new Set(today)) for (const v of LINES[l].visits) if (v.stop === stopId) { const s = sectionAt(l, v.dist); seen.set(s.name, s); }
    return [...seen.values()].map(s => `<span class="swatch" style="background:${s.color}" title="${secName(s)}"></span>`).join('');
  },
  stopSheet(el) {
    const S = Shell.S, st = Shell.st, V = VARIANTS[Shell.variant], rows = [];
    const visitsAt = d => d.L.visits.filter(v => v.stop === S.stop && v.idx !== d.L.visits.length - 1); // nobody boards a trip as it finishes
    let said = false;
    for (const v of visitsAt(st.dep)) { const r = V.rowD(st, v, said); if (r) { rows.push(r); said = true; } }
    for (const o of st.others) for (const v of visitsAt(o)) { const r = trackedRow(st, o, v); if (r) rows.push(r); }
    for (const d of st.later) { let rep = false; for (const v of visitsAt(d)) { rows.push(notyetRow(st, d, v, rep)); rep = true; } }
    const now = rows.filter(r => r.group === 'now').sort((a, b) => a.eta - b.eta), later = rows.filter(r => r.group === 'later').sort((a, b) => a.eta - b.eta);
    let html = `<div class="grab"></div><div class="head"><div><h2>${stopName(S.stop)}</h2></div><button class="close" id="a-findbtn" aria-label="Find a stop" title="Find a stop">🔍</button><button class="close" id="a-close" aria-label="Close">×</button></div>`;
    if (!rows.length) html += `<div class="empty">No more buses here today.</div>`;
    html += now.map(r => r.html).join('');
    if (later.length) html += `<div class="section-h">Not departed yet</div>` + later.map(r => r.html).join('');
    const done = st.finished.filter(l => LINES[l].visits.some(v => v.stop === S.stop)).map(l => `<div class="faint">${st.next[l]}</div>`).join('');
    if (done) html += `<div class="row" style="display:block">${done}</div>`;
    const top = el.scrollTop; el.innerHTML = html + '<div class="tail"></div>'; el.scrollTop = top;
    el.querySelector('#a-close').addEventListener('click', () => { S.sheet = 'closed'; Shell.paint(); });
    el.querySelector('#a-findbtn').addEventListener('click', () => { S.sheet = 'find'; S.q = ''; Shell.paint(); });
    el.querySelector('.grab').addEventListener('click', () => { S.sheet = 'closed'; Shell.paint(); });
  },
  vehicleSheet(el) {
    const S = Shell.S, st = Shell.st, V = VARIANTS[Shell.variant];
    const s = V.sheet(st, S.key) || { title: '—', status: '', kv: [] };
    el.innerHTML = `<div class="grab"></div><div class="head"><div><h2 class="vt">${s.title}</h2><div class="faint">${s.status}</div></div><button class="close" id="a-close" aria-label="Back">×</button></div>`
      + `<dl class="kv">${s.kv.map(([k, val]) => `<dt>${k}</dt><dd>${val}</dd>`).join('')}</dl>${s.note ? `<div class="faint note">${s.note}</div>` : ''}<div class="tail"></div>`;
    el.querySelector('#a-close').addEventListener('click', () => { S.sheet = S.back; Shell.drawPins(); Shell.paint(); });
    el.querySelector('.grab').addEventListener('click', () => { S.sheet = 'closed'; Shell.drawPins(); Shell.paint(); });
  },
  finder(el) {
    const S = Shell.S, st = Shell.st, today = [...new Set([...st.lines, ...st.soon, ...st.later.map(d => d.line)])];
    const ids = [...new Set(today.flatMap(l => LINES[l].visits.map(v => v.stop)))].sort((a, b) => stopName(a).localeCompare(stopName(b), 'tr'));
    el.innerHTML = `<div class="grab"></div><div class="picker"><div class="head"><input id="a-q" type="search" placeholder="Stop name" autocomplete="off" aria-label="Stop name"><button class="close" id="a-close" aria-label="Back">×</button></div><div class="opts" id="a-opts"></div></div><div class="tail"></div>`;
    const inp = el.querySelector('#a-q'), opts = el.querySelector('#a-opts');
    const list = () => {
      const q = fold(S.q.trim());
      const hits = ids.filter(id => !q || fold(stopName(id)).includes(q) || fold(DATA.stops[id].address || '').includes(q));
      opts.innerHTML = hits.map(id => `<button class="opt" data-stop="${id}"><span>${stopName(id)}</span><span class="sw">${Shell.swatches(id)}</span></button>`).join('') || '<div class="empty">No stop matches.</div>';
      opts.querySelectorAll('.opt').forEach(b => b.addEventListener('click', () => Shell.pick(b.dataset.stop)));
    };
    inp.value = S.q; list(); inp.focus();
    inp.addEventListener('input', () => { S.q = inp.value; list(); });
    el.querySelector('#a-close').addEventListener('click', () => { S.sheet = 'stop'; Shell.paint(); });
  },
};
// The stops around a ghost bus's likely stretch of route, for "probably between X and Y"
function nearStops(dep) {
  const V = dep.L.visits, lo = V.filter(v => v.dist <= dep.range[0]).pop() || V[0], hi = V.find(v => v.dist >= dep.range[1]) || V[V.length - 1];
  return [lo.name, hi.name];
}
