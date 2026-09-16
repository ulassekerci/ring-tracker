// Variant A — "Map first": full-screen map, tap a stop (or find it by name), read its arrivals in a bottom sheet.
// Tap a vehicle pin for the bus itself: plate, make and doors for a live bus; the p10–p90 spread for a ghost bus.
// Round 2 (2026-09-16): stop finder, closable sheet, status icons instead of pills, section names, every departure not departed yet.
// Round 3 (2026-09-16): plain words only, no smear (the dashed ghost pin alone), no labels under pins: they open a vehicle sheet.
// Round 4 (2026-09-16): no routes on the map; a vehicle sheet draws what is left of that bus's route. Confidence in statistics
// terms. "Departed" and "departs", never "left" or "leaves".
// Round 5 (2026-09-16): the arrows of round 4 are gone (hated), so the map is stop dots and pins until a pin is tapped. No top
// bar chips: the map gets the space. The ghost sheet keeps "p10–p90 ±1.4 min" and loses the sample size.
const VariantA = {
  name: 'Map + stop sheet',
  state: { stop: null, sheet: 'stop', q: '', vehicle: null, back: 'stop' }, // sheet: 'stop' | 'find' | 'vehicle' | 'closed'
  render(root, st) {
    const S = VariantA.state;
    const today = [...st.lines, ...st.soon, ...st.later];                 // lines with a departure still to come (or running)
    const serves = id => today.some(l => LINES[l].visits.some(v => v.stop === id));
    if (!S.stop || !serves(S.stop)) S.stop = st.rider;
    if (S.sheet === 'find') S.sheet = 'stop';
    const vehicleOf = key => [...st.deps, ...st.unassigned].find(o => hasPin(o) && vehicleKey(o) === key);
    if (S.sheet === 'vehicle' && !vehicleOf(S.vehicle)) S.sheet = S.back; // the scenario changed under an open vehicle sheet
    root.innerHTML = `
      <div class="mapwrap"><div class="map" id="a-map"></div><button class="findpill" id="a-find" hidden>🔍 Which stop are you at?</button></div>
      <div class="sheet" id="a-sheet"></div>`;

    let vehicles = null, map = null, focusLayer = null, stopsLayer = null;
    paint(); // fill the sheet first so the map gets its final height
    map = makeMap(root.querySelector('#a-map'));
    fitLines(map, [...st.lines, ...st.soon], [10, 10], st.deps.some(d => d.status === 'waiting') ? [GARAGE] : []); // the extent of what is on the road or about to be (routes aren't drawn), plus the garage while a bus waits there
    stops();
    vehicles = drawVehicles(map, st, { onPick: pickVehicle });
    focus();
    vehicles.select(S.sheet === 'vehicle' ? S.vehicle : null);
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
    root.querySelector('#a-find').addEventListener('click', () => { S.sheet = 'find'; S.q = ''; paint(); });

    function stops() { if (stopsLayer) stopsLayer.remove(); stopsLayer = drawStops(map, st.lines, S.stop, { onPick: pick, dimLines: st.soon }); } // dim: lines about to start
    function focus() { // a vehicle sheet draws what is left of that bus's route. The past isn't drawn; a waiting bus gets the whole line.
      if (focusLayer) { focusLayer.remove(); focusLayer = null; }
      const v = S.sheet === 'vehicle' ? vehicleOf(S.vehicle) : null;
      if (v) focusLayer = drawRoutes(map, [v.line], { from: v.dist || 0 });
    }
    function pick(stop) { S.stop = stop; S.sheet = 'stop'; stops(); paint(); }
    function pickVehicle(o) {
      if (S.sheet !== 'vehicle') S.back = S.sheet === 'closed' ? 'closed' : 'stop'; // × returns to whatever was open before the pin
      S.vehicle = vehicleKey(o); S.sheet = 'vehicle'; paint();
    }
    function paint() {
      const sheet = root.querySelector('#a-sheet'), pill = root.querySelector('#a-find');
      pill.hidden = S.sheet !== 'closed'; sheet.hidden = S.sheet === 'closed'; sheet.classList.toggle('finding', S.sheet === 'find');
      if (S.sheet === 'find') finder(sheet); else if (S.sheet === 'stop') stopSheet(sheet); else if (S.sheet === 'vehicle') vehicleSheet(sheet, vehicleOf(S.vehicle));
      if (vehicles) vehicles.select(S.sheet === 'vehicle' ? S.vehicle : null);
      if (map && !map._dead) { focus(); map.resize(); } // the sheet's height changed; MapLibre's own observer sometimes misses it mid-load
    }
    function swatches(stopId) { // one swatch per section that calls at this stop today
      const seen = new Map();
      for (const l of today) for (const v of LINES[l].visits) if (v.stop === stopId) { const s = sectionAt(l, v.dist); seen.set(s.name, s); }
      return [...seen.values()].map(s => `<span class="swatch" style="background:${s.color}" title="${secName(s)}"></span>`).join('');
    }

    function stopSheet(el) {
      const arr = arrivalsAt(st, S.stop);
      const now = arr.filter(a => a.kind !== 'notyet'), later = arr.filter(a => a.kind === 'notyet');
      let html = `<div class="grab"></div><div class="head"><div><h2>${stopName(S.stop)}</h2><div class="faint">${swatches(S.stop)} Next buses here</div></div><button class="close" id="a-findbtn" aria-label="Find a stop" title="Find a stop">🔍</button><button class="close" id="a-close" aria-label="Close">×</button></div>`;
      if (!arr.length) html += `<div class="empty">No more buses here today.</div>`;
      for (const a of now) html += row(a);
      if (later.length) { html += `<div class="section-h">Not departed yet</div>`; const said = new Set(); for (const a of later) { html += row(a, said.has(a.dep)); said.add(a.dep); } }
      const moving = st.unassigned.filter(u => u.pos);
      if (moving.length) html += `<div class="row" style="display:block"><div class="faint">${moving.map(u => `${iconHtml('unidentified')} <span class="plate">${u.plate}</span> is moving on ${LINES[u.line].name} without a departure to match. It gets no arrival estimate.`).join('<br>')}</div></div>`;
      const done = st.finished.filter(l => LINES[l].visits.some(v => v.stop === S.stop)).map(l => `<div class="faint">${st.next[l]}</div>`).join('');
      if (done) html += `<div class="row" style="display:block">${done}</div>`;
      el.innerHTML = html + '<div class="tail"></div>';
      el.querySelector('#a-close').addEventListener('click', () => { S.sheet = 'closed'; paint(); });
      el.querySelector('#a-findbtn').addEventListener('click', () => { S.sheet = 'find'; S.q = ''; paint(); });
      el.querySelector('.grab').addEventListener('click', () => { S.sheet = 'closed'; paint(); });
    }
    function row(a, repeat = false) {
      const L_ = a.dep.L, sec = sectionAt(L_.id, a.visit.dist), name = secName(sec);
      let eta, sub = '', cls = a.kind;
      if (a.kind === 'tracked') { eta = big(fmtMin(a.eta), `usually ${fmtRange(a.lo, a.hi)}`); sub = `${a.stopsLeft === 1 ? 'At the previous stop' : `${a.stopsLeft} stops away`} · departed ${a.dep.time}`; }
      else if (a.kind === 'stops') { eta = big(`${a.stopsLeft} stops away`, 'time not shown this far ahead', 'dim'); sub = `Departed ${a.dep.time}. Minutes aren't shown this far ahead on ${L_.name}.`; }
      else if (a.kind === 'ghost') { const [lo, hi] = nearStops(a.dep); eta = big(fmtRange(a.lo, a.hi), `most likely ${fmtMin(a.eta)}`, 'ghost'); sub = `Departed ${a.dep.time}, no signal since. Probably between ${lo} and ${hi}.`; }
      else if (a.kind === 'unknown') { eta = big('running', 'position unknown', 'dim'); sub = `Departed ${a.dep.time}, no signal. Estimates for ${L_.name} aren't reliable enough to show.`; }
      else if (a.kind === 'waiting') { eta = big(fmtMin(a.eta), `departs ${a.dep.time}`, 'dim'); sub = `Bus is at the garage, departs ${L_.visits[0].name} at ${a.dep.time}.`; }
      else { // notyet: minutes when close, clock time when far
        cls += ' later';
        eta = a.eta <= 60 ? big(fmtMin(a.eta), `departs ${a.dep.time}`, 'dim') : big(`~${fmtClock(st, a.eta)}`, `departs ${a.dep.time}`, 'dim');
        if (a.dep.expected && !repeat) sub = `The ${a.dep.expected.from} bus should be back by ${a.dep.expected.dueBack} to drive it.`;
      }
      return `<div class="row ${cls}"><div class="title"><span class="swatch" style="background:${sec.color}"></span>${name}${iconHtml(a.kind, sec.color)}</div>${eta}${sub ? `<div class="sub">${sub}</div>` : ''}</div>`;
    }
    function big(main, small, cls = '') { return `<div class="eta ${cls}">${main}<small>${small}</small></div>`; }

    // The bus behind a pin. A departure's bus: colour (section), departure, plate, make, doors; a ghost bus: colour,
    // departure, where it probably is, the p10–p90 spread.
    function vehicleSheet(el, v) {
      const plate = v.plate ? `<span class="plate">${v.plate}</span>` : '—';
      let title, status, note = '';
      const kv = [];
      if (v.time) {
        const sec = v.section;
        title = `<span class="swatch" style="background:${sec.color}"></span>${secName(sec)}${iconHtml(v.status, sec.color)}`;
        if (v.status === 'tracked') { status = `Tracked · departed ${v.time}`; kv.push(['Departure', v.time], ['Plate', plate], ['Bus', busText(v.plate)], ['Doors', busDoors(v.plate)]); }
        else if (v.status === 'ghost') { const [lo, hi] = nearStops(v); status = `Ghost bus · departed ${v.time}, no signal since`; kv.push(['Departure', v.time], ['Probably between', `${lo} and ${hi}`], ['Confidence', spreadText(v)]); }
        else { status = `Waiting at the garage · departs ${v.L.visits[0].name} at ${v.time}`; kv.push(['Departure', v.time], ['Plate', plate], ['Bus', busText(v.plate)], ['Doors', busDoors(v.plate)], ['Listed at', v.listedAt || '—']); }
      } else { // a listed vehicle moving on no departure
        title = `${iconHtml('unidentified')}Unidentified trip`;
        status = `Moving on ${LINES[v.line].name} since ${v.since}, on no departure`;
        kv.push(['Departure', 'none matched'], ['Plate', plate], ['Bus', busText(v.plate)], ['Doors', busDoors(v.plate)]);
        note = `No arrival estimate: it isn't on a departure.`;
      }
      el.innerHTML = `<div class="grab"></div><div class="head"><div><h2 class="vt">${title}</h2><div class="faint">${status}</div></div><button class="close" id="a-close" aria-label="Back">×</button></div>`
        + `<dl class="kv">${kv.map(([k, val]) => `<dt>${k}</dt><dd>${val}</dd>`).join('')}</dl>${note ? `<div class="faint" style="margin-top:10px">${note}</div>` : ''}<div class="tail"></div>`;
      el.querySelector('#a-close').addEventListener('click', () => { S.sheet = S.back; paint(); });
      el.querySelector('.grab').addEventListener('click', () => { S.sheet = 'closed'; paint(); });
    }

    function finder(el) {
      const ids = [...new Set(today.flatMap(l => LINES[l].visits.map(v => v.stop)))].sort((a, b) => stopName(a).localeCompare(stopName(b), 'tr'));
      el.innerHTML = `<div class="grab"></div><div class="picker"><div class="head"><input id="a-q" type="search" placeholder="Stop name" autocomplete="off" aria-label="Stop name"><button class="close" id="a-close" aria-label="Back">×</button></div><div class="opts" id="a-opts"></div></div><div class="tail"></div>`;
      const inp = el.querySelector('#a-q'), opts = el.querySelector('#a-opts');
      const list = () => {
        const q = fold(S.q.trim());
        const hits = ids.filter(id => !q || fold(stopName(id)).includes(q) || fold(DATA.stops[id].address || '').includes(q));
        opts.innerHTML = hits.map(id => `<button class="opt" data-stop="${id}"><span>${stopName(id)}</span><span class="sw">${swatches(id)}</span></button>`).join('') || '<div class="empty">No stop matches.</div>';
        opts.querySelectorAll('.opt').forEach(b => b.addEventListener('click', () => pick(b.dataset.stop)));
      };
      inp.value = S.q; list(); inp.focus();
      inp.addEventListener('input', () => { S.q = inp.value; list(); });
      el.querySelector('#a-close').addEventListener('click', () => { S.sheet = 'stop'; paint(); });
    }
  },
};
// The stops around a ghost bus's likely stretch of route, for "probably between X and Y"
function nearStops(dep) {
  const V = dep.L.visits, lo = V.filter(v => v.dist <= dep.range[0]).pop() || V[0], hi = V.find(v => v.dist >= dep.range[1]) || V[V.length - 1];
  return [lo.name, hi.name];
}
