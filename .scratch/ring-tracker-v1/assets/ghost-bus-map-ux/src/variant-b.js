// Variant B — "Board first": the stop is the unit. A departure board with the time RANGE as the headline,
// status in plain sentences, and a horizontal strip of the line under each row. The map is a peek panel.
const VariantB = {
  name: 'Arrivals board',
  state: { stop: null, open: null, mapOpen: false },
  render(root, st) {
    const S = VariantB.state; if (!S.stop || !st.lines.some(l => LINES[l].visits.some(v => v.stop === S.stop))) S.stop = st.rider;
    const stopIds = [...new Set(st.lines.flatMap(l => LINES[l].visits.map(v => v.stop)))].sort((a, b) => stopName(a).localeCompare(stopName(b), 'tr'));
    root.innerHTML = `
      <style>
        .b-top { display:flex; flex-direction:column; gap:4px; padding:12px 16px 8px; background:var(--surface); border-bottom:1px solid var(--line); }
        .b-top .eyebrow { font-size:11px; font-weight:600; letter-spacing:.06em; text-transform:uppercase; color:var(--ink-3); display:flex; justify-content:space-between; }
        .b-top select { font:inherit; font-size:20px; font-weight:700; color:var(--ink); background:var(--surface); border:0; border-bottom:2px solid var(--accent); padding:2px 0; width:100%; }
        .b-mapwrap { flex:0 0 auto; height:140px; position:relative; transition:height .25s; }
        .b-mapwrap.open { height:46%; }
        .b-mapwrap .toggle { position:absolute; right:10px; bottom:8px; z-index:600; background:var(--surface); color:var(--ink); border:1px solid var(--line); border-radius:999px; padding:4px 10px; font-size:12px; font-weight:600; box-shadow:var(--shadow); }
        .b-board { flex:1 1 auto; overflow-y:auto; background:var(--bg); padding:8px 12px 80px; display:flex; flex-direction:column; gap:8px; }
        .b-row { background:var(--surface); border-radius:12px; display:grid; grid-template-columns:6px 1fr auto; overflow:hidden; border:1px solid var(--line); }
        .b-row .bar { background:var(--c); }
        .b-row.ghost .bar { background:repeating-linear-gradient(180deg, var(--c) 0 6px, transparent 6px 10px); }
        .b-row .main { padding:10px 12px; min-width:0; }
        .b-row .line { font-weight:700; font-size:14px; display:flex; gap:8px; align-items:center; }
        .b-row .say { font-size:13px; color:var(--ink-2); margin-top:2px; }
        .b-row .when { padding:10px 14px 10px 0; text-align:right; align-self:center; }
        .b-row .big { font-size:26px; font-weight:700; line-height:1; letter-spacing:-.01em; }
        .b-row .big.range { font-size:22px; }
        .b-row .big.ghost { color:var(--ghost); }
        .b-row .big.dim { color:var(--ink-3); font-size:16px; }
        .b-row .unit { font-size:11px; color:var(--ink-3); font-weight:500; }
        .b-strip { grid-column:1 / -1; padding:6px 12px 10px; border-top:1px dashed var(--line); background:var(--surface-2); }
        .b-strip svg { width:100%; height:44px; display:block; overflow:visible; }
        .b-later { margin-top:8px; font-size:12.5px; color:var(--ink-3); display:flex; flex-direction:column; gap:4px; padding:0 4px; }
        .b-later b { color:var(--ink-2); font-weight:600; }
      </style>
      <div class="b-top">
        <div class="eyebrow"><span>Next buses at</span><span class="mono">${st.day.slice(0, 3)} ${st.time}</span></div>
        <select id="b-stop" aria-label="Stop">${stopIds.map(id => `<option value="${id}" ${id === S.stop ? 'selected' : ''}>${stopName(id)}</option>`).join('')}</select>
      </div>
      <div class="b-mapwrap ${S.mapOpen ? 'open' : ''}"><div class="map" id="b-map" style="height:100%"></div><button class="toggle" id="b-toggle">${S.mapOpen ? 'Hide map' : 'Show map'}</button></div>
      <div class="b-board" id="b-board"></div>`;
    root.querySelector('#b-stop').addEventListener('change', e => { S.stop = e.target.value; S.open = null; VariantB.render(root, st); });
    root.querySelector('#b-toggle').addEventListener('click', () => { S.mapOpen = !S.mapOpen; VariantB.render(root, st); });
    const map = makeMap(root.querySelector('#b-map'), { interactive: S.mapOpen });
    drawRoutes(map, st.lines, { weight: 3 });
    drawStops(map, st.lines, S.stop);
    drawVehicles(map, st, { tag: S.mapOpen ? 'section' : '' });
    const s = DATA.stops[S.stop];
    if (S.mapOpen) fitLines(map, st.lines); else map.jumpTo({ center: [s.lng, s.lat], zoom: 14.6 });

    const board = root.querySelector('#b-board');
    const arr = arrivalsAt(st, S.stop);
    if (!arr.length) board.innerHTML = `<div class="empty">Nothing is heading to ${stopName(S.stop)} right now.</div>`;
    arr.forEach((a, i) => {
      const Ln = a.dep.L, c = (a.dep.section || Ln.sections[0]).color;
      let big, say;
      if (a.kind === 'tracked') { big = `<div class="big num">${Math.round(a.eta)}</div><div class="unit">min · ${fmtRange(a.lo, a.hi)}</div>`; say = `Bus ${a.dep.plate} is on its way, ${a.stopsLeft} ${a.stopsLeft === 1 ? 'stop' : 'stops'} before here.`; }
      else if (a.kind === 'stops') { big = `<div class="big dim">${a.stopsLeft} stops</div><div class="unit">no time yet for this line</div>`; say = `Bus ${a.dep.plate} is on its way. Minutes aren't shown this far ahead on ${Ln.name} yet.`; }
      else if (a.kind === 'ghost') { big = `<div class="big range ghost num">${Math.max(0, Math.round(a.lo))}–${Math.round(a.hi)}</div><div class="unit">min · 9 in 10 buses</div>`; say = `The ${a.dep.time} left, no signal since. Guess from ${a.dep.trips.toLocaleString('en')} past trips${a.dep.fallback ? ' (' + a.dep.fallback.toLowerCase() + ')' : ''}.`; }
      else if (a.kind === 'unknown') { big = `<div class="big dim">?</div><div class="unit">running</div>`; say = `The ${a.dep.time} left, no signal, and guesses for ${Ln.name} aren't reliable enough to show.`; }
      else if (a.kind === 'waiting') { big = `<div class="big dim num">${Math.round(a.eta)}</div><div class="unit">min · leaves ${a.dep.time}</div>`; say = `Bus ${a.dep.plate} is at the garage, due to leave ${Ln.visits[0].name} at ${a.dep.time}.`; }
      else { big = `<div class="big dim num">${Math.round(a.eta)}</div><div class="unit">min · leaves ${a.dep.time}</div>`; say = a.dep.expected ? `Leaves ${a.dep.time}. The ${a.dep.expected.from} bus (${a.dep.expected.plate}) should be back in time.` : `Leaves ${Ln.visits[0].name} at ${a.dep.time}. No bus listed for it yet.`; }
      const open = S.open === i;
      board.insertAdjacentHTML('beforeend', `<div class="b-row ${a.kind === 'ghost' ? 'ghost' : ''}" style="--c:${c}" data-i="${i}" role="button" tabindex="0">
        <div class="bar"></div><div class="main"><div class="line">${Ln.name}${a.visit.idx > 0 && Ln.visits.filter(v => v.stop === S.stop).length > 1 ? `<span class="faint">${a.visit.idx < Ln.visits.length / 2 ? 'outbound' : 'inbound'}</span>` : ''}</div><div class="say">${say}</div></div>
        <div class="when">${big}</div>${open ? `<div class="b-strip">${strip(a)}</div>` : ''}</div>`);
    });
    board.querySelectorAll('.b-row').forEach(el => el.addEventListener('click', () => { const i = +el.dataset.i; S.open = S.open === i ? null : i; VariantB.render(root, st); }));
    const later = [...Object.values(st.next || {}), ...st.unassigned.map(u => `<b>${u.plate}</b> is listed by upstream but isn't on any departure (since ${u.since}).`)];
    if (later.length) board.insertAdjacentHTML('beforeend', `<div class="b-later">${later.map(t => `<div>${t}</div>`).join('')}</div>`);

    function strip(a) { // horizontal line diagram: stops as ticks, rider stop big, vehicle as dot or band
      const Ln = a.dep.L, W = 320, x = d => 8 + (d / Ln.length) * (W - 16);
      let svg = `<svg viewBox="0 0 ${W} 44">`;
      for (const sct of Ln.sections) svg += `<line x1="${x(sct.start)}" x2="${x(sct.end)}" y1="26" y2="26" stroke="${sct.color}" stroke-width="5" stroke-linecap="round"/>`;
      if (a.kind === 'ghost') svg += `<rect x="${x(a.dep.range[0])}" y="16" width="${x(a.dep.range[1]) - x(a.dep.range[0])}" height="20" rx="10" fill="${a.dep.section.color}" opacity=".35"/>`;
      for (const v of Ln.visits) svg += `<circle cx="${x(v.dist)}" cy="26" r="${v.stop === S.stop ? 6 : 2.5}" fill="var(--surface)" stroke="${v.stop === S.stop ? 'var(--accent)' : 'var(--ink-2)'}" stroke-width="${v.stop === S.stop ? 3 : 1.5}"/>`;
      if (a.kind === 'tracked' || a.kind === 'stops') svg += `<circle cx="${x(a.dep.dist)}" cy="26" r="7" fill="${a.dep.section.color}" stroke="var(--ink)" stroke-width="2"/>`;
      if (a.kind === 'ghost') svg += `<circle cx="${x(a.dep.dist)}" cy="26" r="7" fill="none" stroke="var(--ghost)" stroke-width="2" stroke-dasharray="3 2"/>`;
      if (a.kind === 'waiting' || a.kind === 'notyet') svg += `<text x="${x(0)}" y="10" font-size="9" fill="var(--ink-3)">${a.kind === 'waiting' ? '⏱ at garage' : 'leaves ' + a.dep.time}</text>`;
      svg += `<text x="${x(0)}" y="42" font-size="9" fill="var(--ink-3)">${Ln.visits[0].name}</text><text x="${x(Ln.length)}" y="42" font-size="9" fill="var(--ink-3)" text-anchor="end">${Ln.visits[Ln.visits.length - 1].name}</text>`;
      return svg + '</svg>';
    }
  },
};
