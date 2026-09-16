// Variant C — "Line ladder": pick a line, see its route as a vertical ladder of stops with the buses slotted in
// between them. A ghost bus is a shaded band over the stops it is probably between. The map shows only that line.
const VariantC = {
  name: 'Line ladder',
  state: { line: null, stop: null },
  render(root, st) {
    const S = VariantC.state;
    if (!S.line || !st.lines.includes(S.line) && !st.next?.[S.line]) S.line = st.lines[0];
    if (!S.stop || !LINES[S.line].visits.some(v => v.stop === S.stop)) S.stop = LINES[S.line].visits.some(v => v.stop === st.rider) ? st.rider : LINES[S.line].visits[1].stop;
    const Ln = LINES[S.line], deps = st.deps.filter(d => d.line === S.line), active = st.lines.includes(S.line);
    root.innerHTML = `
      <style>
        .c-ladder { flex:1 1 auto; overflow-y:auto; background:var(--surface); padding:6px 0 80px; }
        .c-row { display:grid; grid-template-columns:44px 1fr auto; align-items:center; min-height:34px; padding-right:14px; position:relative; }
        .c-row .rail { position:relative; height:100%; min-height:34px; }
        .c-row .rail::before { content:""; position:absolute; left:20px; top:0; bottom:0; width:6px; background:var(--c); }
        .c-row.first .rail::before { top:50%; } .c-row.last .rail::before { bottom:50%; }
        .c-row .rail .dot { position:absolute; left:16px; top:50%; width:14px; height:14px; margin-top:-7px; border-radius:50%; background:var(--surface); border:3px solid var(--ink-2); }
        .c-row.mine .rail .dot { width:20px; height:20px; left:13px; margin-top:-10px; border-color:var(--accent); box-shadow:0 0 0 3px color-mix(in srgb, var(--accent) 25%, transparent); }
        .c-row .name { font-size:14px; padding:6px 0; color:var(--ink-2); }
        .c-row.mine { background:color-mix(in srgb, var(--accent) 8%, transparent); }
        .c-row.mine .name { color:var(--ink); font-weight:700; }
        .c-row.inrange { background:color-mix(in srgb, var(--c) 14%, transparent); }
        .c-row.inrange .rail::after { content:""; position:absolute; left:14px; top:0; bottom:0; width:18px; background:var(--c); opacity:.28; }
        .c-veh { display:grid; grid-template-columns:44px 1fr; align-items:center; min-height:40px; position:relative; }
        .c-veh .rail { position:relative; height:100%; min-height:40px; }
        .c-veh .rail::before { content:""; position:absolute; left:20px; top:0; bottom:0; width:6px; background:var(--c); }
        .c-veh .bus { position:absolute; left:8px; top:50%; width:30px; height:30px; margin-top:-15px; border-radius:50%; display:grid; place-items:center; background:var(--c); color:#fff; border:3px solid var(--surface); box-shadow:0 2px 6px rgba(0,0,0,.3); font-size:14px; }
        .c-veh.ghost .bus { background:var(--surface); border:3px dashed var(--ghost); color:var(--ghost); box-shadow:none; }
        .c-veh.ghost .rail::after { content:""; position:absolute; left:14px; top:0; bottom:0; width:18px; background:var(--c); opacity:.28; }
        .c-veh.waiting .bus, .c-veh.notyet .bus { background:var(--surface); color:var(--ink-2); border:3px solid var(--ink-3); box-shadow:none; }
        .c-veh.notyet .bus { border-style:dotted; }
        .c-veh .txt { font-size:13px; padding:6px 14px 6px 0; }
        .c-veh .txt b { font-weight:700; }
        .c-veh .txt .sub { color:var(--ink-2); font-size:12px; }
        .c-eta { display:flex; gap:10px; align-items:baseline; font-variant-numeric:tabular-nums; }
        .c-eta .e { font-weight:700; font-size:18px; } .c-eta .e small { font-weight:500; font-size:11px; color:var(--ink-3); margin-left:2px; }
        .c-eta .e.ghost { color:var(--ghost); } .c-eta .e.dim { color:var(--ink-3); font-size:13px; font-weight:600; }
        .c-banner { margin:8px 14px; padding:10px 12px; border-radius:10px; background:var(--surface-2); border:1px dashed var(--ghost); font-size:13px; color:var(--ink-2); }
        .c-banner.warn { border-color:var(--warn); }
        .c-idle { padding:28px 20px; text-align:center; color:var(--ink-2); font-size:14px; }
      </style>
      <div class="topbar"><div class="tabs" id="c-tabs"></div><div class="clock">${st.day.slice(0, 3)} ${st.time}</div></div>
      <div class="map" id="c-map" style="flex:0 0 38%"></div>
      <div class="c-ladder" id="c-ladder"></div>`;
    const tabs = root.querySelector('#c-tabs');
    for (const id of [...st.lines, ...Object.keys(st.next || {})]) {
      const n = st.deps.filter(d => d.line === id && (d.status === 'tracked' || d.status === 'ghost')).length;
      tabs.insertAdjacentHTML('beforeend', `<button class="tab ${id === S.line ? 'on' : ''}" data-line="${id}"><span class="swatch" style="background:${LINES[id].color}"></span>${LINES[id].name}<span class="n">${st.lines.includes(id) ? n : '–'}</span></button>`);
    }
    tabs.querySelectorAll('.tab').forEach(b => b.addEventListener('click', () => { S.line = b.dataset.line; S.stop = null; VariantC.render(root, st); }));

    const map = makeMap(root.querySelector('#c-map'));
    fitLines(map, [S.line], [6, 6]);
    drawRoutes(map, [S.line], { faint: !active });
    drawStops(map, [S.line], S.stop, { onPick: id => { S.stop = id; VariantC.render(root, st); } });
    drawVehicles(map, st, { lineIds: [S.line], tag: 'time' });

    const lad = root.querySelector('#c-ladder');
    if (!active) { lad.innerHTML = `<div class="c-idle">No ${Ln.name} on the road.<br><b>${st.next[S.line]}</b></div>`; return; }
    const arr = arrivalsAt(st, S.stop);
    let html = '';
    for (const d of deps) if (d.status === 'ghost' && d.hiddenGhost) html += `<div class="c-banner warn">The <b>${d.time}</b> is running with no signal, and ${Ln.name} guesses aren't reliable enough to show. It will appear when its tracker comes back.</div>`;
    // pre-start rows: not yet + waiting, above the first stop
    for (const d of deps.filter(d => d.status === 'notyet').reverse()) html += veh(d, `<b>${d.time}</b> not left yet`, d.expected ? `The ${d.expected.from} bus should be back by ${d.expected.dueBack}` : 'No bus listed for it yet');
    for (const d of deps.filter(d => d.status === 'waiting')) html += veh(d, `<span class="plate">${d.plate}</span> waiting at the garage`, `Leaves ${Ln.visits[0].name} at ${d.time}`);
    const moving = deps.filter(d => d.status === 'tracked' || (d.status === 'ghost' && !d.hiddenGhost));
    Ln.visits.forEach((v, i) => {
      // vehicles between previous visit and this one, furthest along first
      const prev = i ? Ln.visits[i - 1].dist : -1;
      for (const d of moving.filter(d => d.dist > prev && d.dist <= v.dist).sort((a, b) => b.dist - a.dist)) {
        if (d.status === 'tracked') html += veh(d, `<span class="plate">${d.plate}</span> heading to ${v.name}`, `Departed ${d.time}`);
        else html += veh(d, `<b>${d.time}</b> ghost bus, probably here`, `No signal · guess from ${d.trips.toLocaleString('en')} past trips${d.fallback ? ' · ' + d.fallback : ''}`);
      }
      const inRange = moving.some(d => d.status === 'ghost' && v.dist >= d.range[0] && v.dist <= d.range[1]);
      const mine = v.stop === S.stop;
      const etas = mine ? arr.filter(a => a.visit === v).map(a => a.kind === 'tracked' ? `<span class="e">${fmtMin(a.eta)}<small>${fmtRange(a.lo, a.hi)}</small></span>` : a.kind === 'stops' ? `<span class="e dim">${a.stopsLeft} stops</span>` : a.kind === 'ghost' ? `<span class="e ghost">~${fmtMin(a.eta)}<small>${fmtRange(a.lo, a.hi)}</small></span>` : a.kind === 'unknown' ? `<span class="e dim">?</span>` : `<span class="e dim">${fmtMin(a.eta)}</span>`).join('') : '';
      html += `<div class="c-row ${i === 0 ? 'first' : ''} ${i === Ln.visits.length - 1 ? 'last' : ''} ${mine ? 'mine' : ''} ${inRange ? 'inrange' : ''}" style="--c:${sectionAt(S.line, v.dist).color}" data-stop="${v.stop}" role="button" tabindex="0"><div class="rail"><div class="dot"></div></div><div class="name">${v.name}</div><div class="c-eta">${etas}</div></div>`;
    });
    if (st.unassigned.length && (S.line === 'yellow-red')) html += `<div class="c-banner">${st.unassigned.map(u => `<span class="plate">${u.plate}</span> shows up in upstream's list with this line's color but isn't on any departure.`).join('<br>')}</div>`;
    lad.innerHTML = html;
    lad.querySelectorAll('.c-row').forEach(r => r.addEventListener('click', () => { S.stop = r.dataset.stop; VariantC.render(root, st); }));
    const mine = lad.querySelector('.c-row.mine'); if (mine) mine.scrollIntoView({ block: 'center' });
    function veh(d, main, sub) { const c = (d.section || Ln.sections[0]).color; return `<div class="c-veh ${d.status}" style="--c:${c}"><div class="rail"><div class="bus">${{ tracked: '🚌', ghost: '👻', waiting: '⏱', notyet: '·' }[d.status]}</div></div><div class="txt">${main}<div class="sub">${sub}</div></div></div>`; }
  },
};
