// PROTOTYPE shell: the map + stop sheet settled in ticket 07, mounted once per scenario and updated on every tick of the time bar.
// On a day without a timetable the variant (variants.js) decides every pin, the stop sheet's body, the vehicle sheet and where
// the day is announced. On the timetable day (the eve) everything reads as ticket 07 settled it, except the "finished" copy.

function rowHtml({ sec, name = secName(sec), kind, main, small, etaCls = '', sub = '', cls = '' }) {
  return `<div class="row ${cls}"><div class="title"><span class="swatch" style="background:${sec ? sec.color : 'var(--surface)'}"></span>${name}${iconHtml(kind, sec ? sec.color : '')}</div>`
    + `<div class="eta ${etaCls}">${main}<small>${small}</small></div>${sub ? `<div class="sub">${sub}</div>` : ''}</div>`;
}
function asFirst(line, sec) { const f = LINES[line].sections[0]; return sec === f ? '' : ` as ${secName(f)}`; }
function departedText(d, as = '') { return d.late >= 2 ? `departed ${clock(d.depMin + d.late)}${as}, ${Math.floor(d.late)} min late` : `departed ${d.time}${as}`; }
function stopsAway(d, from, v) { const n = d.L.visits.filter(x => x.dist > from + 30 && x.dist <= v.dist).length; return n === 1 ? 'At the previous stop' : `${n} stops away`; }
function trackedRow(st, d, v) {
  if (v.dist <= d.dist + 30) return null;
  const eta = (v.dist - d.dist) / SPEED, hw = 0.3 + 0.05 * eta, sec = sectionAt(d.line, v.dist);
  return { eta, group: 'now', html: rowHtml({ sec, kind: 'tracked', main: fmtMin(eta), small: `usually ${fmtRange(eta - hw, eta + hw)}`,
    sub: `${stopsAway(d, d.dist, v)} · ${departedText(d, asFirst(d.line, sec))}` }) };
}
function notyetRow(st, d, v) {
  const eta = (d.depMin + LATE - st.now) + v.dist / SPEED, sec = sectionAt(d.line, v.dist);
  return { eta, group: 'later', html: rowHtml({ sec, kind: 'notyet', cls: 'later', etaCls: 'dim',
    main: eta <= 60 ? fmtMin(eta) : `~${clock(st.now + eta)}`, small: `departs ${d.time}${asFirst(d.line, sec)}` }) };
}
function trackedPin(d) { return { key: d.key, pos: d.pos, html: pinHtml({ color: d.section.color, bearing: d.bearing }), z: 20, focus: { line: d.line, from: d.dist } }; }
function unknownPin(b) { return { key: b.key, pos: b.pos, html: pinHtml({ cls: 'unassigned', glyph: '?', bearing: b.bearing }), z: 14, focus: null }; }

function sheetTitle(sec, kind, text = secName(sec)) { return `<span class="swatch" style="background:${sec.color}"></span>${text}${iconHtml(kind, sec.color)}`; }
function plateHtml(p) { return p ? `<span class="plate">${p}</span>` : '—'; }
function busKv(d) { return [['Departure', d.time + asFirst(d.line, d.section)], ['Plate', plateHtml(d.plate)], ['Bus', busText(d.plate)], ['Doors', busDoors(d.plate)]]; }
function trackedSheet(d) { return { title: sheetTitle(d.section, 'tracked'), status: `Tracked · ${departedText(d, asFirst(d.line, d.section))}`, kv: busKv(d) }; }
function plateKv(b) { return [['Plate', plateHtml(b.plate)], ['Bus', busText(b.plate)], ['Doors', busDoors(b.plate)], ['Listed at', b.listedAt]]; }
function unknownSheet(b, status, note) { return { title: `${iconHtml('unidentified')}Unknown Ring`, status, kv: plateKv(b), note }; }
function cap(s) { return s[0].toUpperCase() + s.slice(1); }

// A line as riders see it at a point of it: the section ("Kırmızı Ring"), but just "Gri Ring" for either Gri, since on a day
// without a timetable nothing tells Gri Sabah from Gri Akşam but the hour.
function labelName(line, d) { return line.startsWith('gray') ? 'Gri Ring' : secName(sectionAt(line, d)); }
// "3 stops away": a named bus's next visit to the stop ahead of it (the last stop of the line doesn't count, nobody boards there)
function nextVisit(line, d, stop) { const L = LINES[line]; return L.visits.find(v => v.stop === stop && v.idx !== L.visits.length - 1 && v.dist > d + 30) || null; }
function stopsRow(line, d, stop, { kind = 'tracked', sub = '', here = '' } = {}) {
  const v = nextVisit(line, d, stop); if (!v) return null;
  const L = LINES[line], n = L.visits.filter(x => x.dist > d + 30 && x.dist <= v.dist).length, sec = sectionAt(line, v.dist);
  const [main, small] = here && v.idx === 0 ? ['here', here] : n === 1 ? ['next', 'stop'] : [`${n}`, 'stops away'];
  return { order: v.dist - d, html: rowHtml({ sec, name: labelName(line, v.dist), kind, main, small, sub }) };
}
function firstsText(k, stop, sep = ' · ') { return firstsAt(k, stop).map(f => `${f.name} first ${f.first}`).join(sep); }

// ---- the page ----
const Shell = {
  S: { stop: null, sheet: 'stop', q: '', key: null, back: 'stop' }, // sheet: 'stop' | 'find' | 'vehicle' | 'closed'
  mount(root, st) {
    const S = Shell.S; Object.assign(S, { stop: st.sc.rider, sheet: 'stop', key: null, back: 'stop' });
    root.innerHTML = `<div class="mapwrap"><div class="map" id="a-map"></div><div class="daybanner" id="a-banner" hidden></div><button class="findpill" id="a-find" hidden></button></div><div class="sheet" id="a-sheet"></div>`;
    Shell.root = root; Shell.st = st; Shell.map = null; Shell.layers = {};
    Shell.paint();
    const map = Shell.map = makeMap(root.querySelector('#a-map'));
    fitLines(map, Object.keys(LINES), [10, 10], [GARAGE]);
    if (!map._dead) map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
    root.querySelector('#a-find').addEventListener('click', () => { S.sheet = 'find'; S.q = ''; Shell.paint(); });
    Shell.update(st);
  },
  update(st) {
    Shell.st = st;
    const V = VARIANTS[Shell.variant];
    Shell.pins = st.kind.kind === 'timetable' ? st.running.map(trackedPin) : V.pins(st);
    Shell.drawStops(); Shell.drawPins(); Shell.paint();
  },
  drawStops() {
    const S = Shell.S, st = Shell.st, map = Shell.map; if (!map) return;
    const sig = `${st.lines.join()}|${S.stop}`;
    if (Shell.layers.stopsSig === sig) return;
    if (Shell.layers.stops) Shell.layers.stops.remove();
    Shell.layers.stops = drawStops(map, st.lines, S.stop, { onPick: Shell.pick }); Shell.layers.stopsSig = sig;
  },
  drawPins() {
    const map = Shell.map; if (!map) return;
    if (Shell.layers.pins) Shell.layers.pins.remove();
    const g = Shell.layers.pins = group(map), sel = Shell.S.sheet === 'vehicle' ? Shell.S.key : null;
    for (const p of Shell.pins) marker(map, g, p.pos, `<div class="pin-hit">${p.html.replace('class="pin ', `class="pin ${p.key === sel ? 'sel ' : ''}`)}</div>`, { z: p.z, onClick: () => Shell.pickPin(p) });
    const f = sel && Shell.pins.find(p => p.key === sel && p.focus), sig = f ? `${f.focus.line}|${Math.round(f.focus.from / 25)}` : '';
    if (Shell.layers.focusSig !== sig) { // what is left of the selected bus's route
      if (Shell.layers.focus) { Shell.layers.focus.remove(); Shell.layers.focus = null; }
      if (f) Shell.layers.focus = drawRoutes(map, [f.focus.line], { from: f.focus.from });
      Shell.layers.focusSig = sig;
    }
  },
  pick(stop) { Shell.S.stop = stop; Shell.S.sheet = 'stop'; Shell.drawStops(); Shell.paint(); },
  pickPin(p) {
    const S = Shell.S; if (S.sheet !== 'vehicle') S.back = S.sheet === 'closed' ? 'closed' : 'stop';
    S.key = p.key; S.sheet = 'vehicle'; Shell.drawPins(); Shell.paint();
  },
  paint() {
    const S = Shell.S, st = Shell.st, V = VARIANTS[Shell.variant], root = Shell.root, sheet = root.querySelector('#a-sheet'), pill = root.querySelector('#a-find'), banner = root.querySelector('#a-banner');
    if (S.sheet === 'vehicle' && !(Shell.pins || []).some(p => p.key === S.key)) { S.sheet = S.back; if (Shell.map) Shell.drawPins(); } // its pin went away
    const b = st.kind.kind === 'timetable' ? '' : V.banner(st);
    banner.hidden = !b; banner.innerHTML = b; root.querySelector('.mapwrap').classList.toggle('has-banner', !!b);
    pill.innerHTML = `🔍 Which stop are you at?${st.kind.kind !== 'timetable' && V.pillNote ? `<small>${V.pillNote(st)}</small>` : ''}`;
    pill.hidden = S.sheet !== 'closed'; sheet.hidden = S.sheet === 'closed'; sheet.classList.toggle('finding', S.sheet === 'find');
    if (S.sheet === 'find') { if (!sheet.querySelector('#a-q')) Shell.finder(sheet); }
    else if (S.sheet === 'stop') Shell.stopSheet(sheet);
    else if (S.sheet === 'vehicle') Shell.vehicleSheet(sheet);
    if (Shell.map && !Shell.map._dead) Shell.map.resize();
  },
  swatches(stopId) {
    const seen = new Map();
    for (const l of Object.keys(LINES)) for (const v of LINES[l].visits) if (v.stop === stopId) { const s = sectionAt(l, v.dist); seen.set(s.name, s); }
    return [...seen.values()].map(s => `<span class="swatch" style="background:${s.color}" title="${secName(s)}"></span>`).join('');
  },
  stopSheet(el) {
    const S = Shell.S, st = Shell.st, V = VARIANTS[Shell.variant];
    let html = `<div class="grab"></div><div class="head"><div><h2>${stopName(S.stop)}</h2>${st.kind.kind !== 'timetable' && V.strip ? V.strip(st) : ''}</div><button class="close" id="a-findbtn" aria-label="Find a stop" title="Find a stop">🔍</button><button class="close" id="a-close" aria-label="Close">×</button></div>`;
    html += st.kind.kind === 'timetable' ? Shell.timetableBody(st, S.stop, V) : V.stopBody(st, S.stop);
    const top = el.scrollTop; el.innerHTML = html + '<div class="tail"></div>'; el.scrollTop = top;
    el.querySelector('#a-close').addEventListener('click', () => { S.sheet = 'closed'; Shell.paint(); });
    el.querySelector('#a-findbtn').addEventListener('click', () => { S.sheet = 'find'; S.q = ''; Shell.paint(); });
    el.querySelector('.grab').addEventListener('click', () => { S.sheet = 'closed'; Shell.paint(); });
  },
  // ticket 07's stop sheet: tracked departures, "Not departed yet", then the lines finished for today in the variant's words
  timetableBody(st, stop, V) {
    const rows = [], at = d => d.L.visits.filter(v => v.stop === stop && v.idx !== d.L.visits.length - 1);
    for (const d of st.running) for (const v of at(d)) { const r = trackedRow(st, d, v); if (r) rows.push(r); }
    for (const d of st.later) for (const v of at(d)) rows.push(notyetRow(st, d, v));
    const now = rows.filter(r => r.group === 'now').sort((a, b) => a.eta - b.eta), later = rows.filter(r => r.group === 'later').sort((a, b) => a.eta - b.eta);
    let html = '';
    if (!rows.length) html += `<div class="empty">No more buses here today.</div>`;
    html += now.map(r => r.html).join('');
    if (later.length) html += `<div class="section-h">Not departed yet</div>` + later.map(r => r.html).join('');
    const done = st.finished.filter(l => LINES[l].visits.some(v => v.stop === stop)).map(l => `<div class="faint">${V.finished(st, l)}</div>`).join('') + (V.finishedNote ? V.finishedNote(st) : '');
    if (done) html += `<div class="row" style="display:block">${done}</div>`;
    return html + (V.eveNote ? V.eveNote(st, stop) : '');
  },
  vehicleSheet(el) {
    const S = Shell.S, st = Shell.st, V = VARIANTS[Shell.variant];
    const s = (st.kind.kind === 'timetable' ? (d => d && trackedSheet(d))(st.running.find(d => d.key === S.key)) : V.sheet(st, S.key)) || { title: '—', status: '', kv: [] };
    el.innerHTML = `<div class="grab"></div><div class="head"><div><h2 class="vt">${s.title}</h2><div class="faint">${s.status}</div></div><button class="close" id="a-close" aria-label="Back">×</button></div>`
      + `<dl class="kv">${s.kv.map(([k, val]) => `<dt>${k}</dt><dd>${val}</dd>`).join('')}</dl>${s.note ? `<div class="faint note">${s.note}</div>` : ''}<div class="tail"></div>`;
    el.querySelector('#a-close').addEventListener('click', () => { S.sheet = S.back; Shell.drawPins(); Shell.paint(); });
    el.querySelector('.grab').addEventListener('click', () => { S.sheet = 'closed'; Shell.drawPins(); Shell.paint(); });
  },
  finder(el) {
    const S = Shell.S;
    const ids = [...new Set(Object.keys(LINES).flatMap(l => LINES[l].visits.map(v => v.stop)))].sort((a, b) => stopName(a).localeCompare(stopName(b), 'tr'));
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
