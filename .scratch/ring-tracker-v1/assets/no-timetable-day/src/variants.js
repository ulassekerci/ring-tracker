// PROTOTYPE variants (ticket 27, round 2): answers to "what does the map show on a holiday or a day with no known timetable?"
// All three show live positions only: no ghost buses, no arrival minutes. Listed buses in the garage or off campus aren't drawn.
//   A  Grey and quiet (the rules as they stand): with no departure to match, every bus is a grey "?" Unknown Ring. A banner
//      on the map names the holiday, or says "Timetable unavailable". The stop sheet lists no buses: a note, and when the
//      timetable is back. On the eve, finished lines say only that, and one line under them says there is no timetable
//      tomorrow (round 2: round 1 repeated it on every finished line).
//   B  The color names the line: on these days upstream's color stands in for the timetable window in ticket 18's start
//      rule. A bus leaving a first stop of its color's line is on that line at once, and a bus parked at one waits for it.
//      The route overrules the color when it names another line (the 30 Aug Gri bus in Sarı-Kırmızı colors), and a bus
//      over 150 m off the color's route turns back into "?". Stop rows count stops, no minutes. The sheet says "No
//      timetable today" under the stop name, without naming the holiday. On the eve a finished line skips to the next
//      timetable day's first departure.
//   C  The route names the line: no color at all. A bus is "?" until its route tells the lines starting at its stop apart
//      (days.py: Lacivert at once, Mor ~3 min, Kahverengi ~4 min, Sarı-Kırmızı ~12 min, Gri ~20 min). Until then its row
//      says which lines it can be. A section at the foot of the stop sheet names the holiday, or says the timetable is
//      unknown, and when it is back. On the eve a finished line says tomorrow is the holiday.
// Each variant's labels come from checks/replay.py, fix by fix.

function dayName(st) { return st.kind.kind === 'holiday' ? st.kind.name : 'Timetable unknown'; }
function candidates(stop) { return [...new Set(startsAt(stop).map(l => GROUP_OF[l]))].map(g => GROUP_NAME[g]).join(' or '); }
function onCandidate(stop, rider) { return startsAt(stop).some(l => nextVisit(l, -100, rider)); }
function backText(st, stop, lead = 'Timetable back') {
  if (!st.next) return '';
  const f = firstsText(st.next, stop, '<br>');
  return `<div class="faint dayback">${lead} ${whenText(st.day, st.next.day)}${st.next.day === addDays(st.day, 1) ? ` (${dayLabel(st.next.day)})` : ''}${f ? `:<br>${f}` : ', no line stops here.'}</div>`;
}
// the eve: how a finished line reads when tomorrow has no timetable
function nextFirst(st, line) { // the first departure of a line on the next timetable day that runs it
  for (let i = 1; i < 90; i++) { const d = addDays(st.day, i), k = dayKind(d); if (k.kind === 'timetable' && k.block[line]) return { day: d, first: k.block[line][0] }; }
  return null;
}
function normalFinished(st, line) {
  const L = LINES[line], n = nextFirst(st, line);
  return n ? `${L.name} finished for today · ${n.day === addDays(st.day, 1) ? 'first tomorrow' : `next ${dayLabel(n.day)}`} ${n.first}` : `${L.name} finished for today`;
}

// B's and C's pins and rows for one replayed bus
function labelled(b, which) {
  if (b.m) { const lab = labelAt(b.m, b.i, which); return lab.line ? { ...lab, d: distOn(b, lab.line), moving: true } : null; }
  if (which === 'b' && b.at) { // parked at a first stop: its color's line, if that line starts here
    const line = FAMILY_LINE[b.family], ok = line && startsAt(b.at).some(l => GROUP_OF[l] === GROUP_OF[line]);
    if (ok) { const ls = startsAt(b.at).filter(l => GROUP_OF[l] === GROUP_OF[line]); return { line: ls.length > 1 ? (b.l.fixes[b.i][0] < svc('19:00') ? 'gray-day' : 'gray-night') : ls[0], d: 0, moving: false }; }
  }
  return null;
}
function namedPins(st, which) {
  return st.buses.filter(b => !b.hidden).map(b => {
    const lab = labelled(b, which);
    if (!lab) return unknownPin(b);
    const sec = sectionAt(lab.line, lab.d);
    if (!lab.moving) return { key: b.key, pos: b.pos, html: pinHtml({ cls: 'waiting', color: 'var(--surface)', glyph: '⏱' }), z: 16, focus: { line: lab.line, from: 0 } };
    return { key: b.key, pos: b.pos, html: pinHtml({ color: sec.color, bearing: b.bearing }), z: 20, focus: { line: lab.line, from: lab.d } };
  });
}
function colorSaid(b) { const f = b.l.fixes[b.m.i0 + 1]; return FAMILY[DATA.replay.colors[f[3]]] || '?'; }
function howB(b, lab) {
  if (!b.m) return 'line from its color';
  if (lab.prev && lab.prev !== lab.line) return `line from its route: its color said ${colorSaid(b)}`;
  return lab.since === b.m.i0 + 1 && FAMILY_LINE[colorSaid(b)] && GROUP_OF[FAMILY_LINE[colorSaid(b)]] === GROUP_OF[lab.line] ? 'line from its color' : `line from its route: its color says ${b.family}`;
}
function routeSaid(b, lab) { // C: how the route named it
  if (lab.since === b.m.i0 + 1 && new Set(startsAt(b.m.s).map(l => GROUP_OF[l])).size === 1) return `line from its route: the only one starting at ${stopName(b.m.s)}`;
  const f = b.l.fixes[lab.since]; return `line from its route since ${stopName(nearestStop([f[2], f[1]]).id)}`;
}

const VARIANTS = {
  A: {
    name: 'Grey and quiet',
    banner(st) {
      return st.kind.kind === 'holiday'
        ? `<b>${st.kind.name}</b> · no timetable today. Buses are shown live, without their line or arrival times.`
        : `<b>Timetable unavailable</b> today. Buses are shown live, without their line or arrival times.`;
    },
    pins(st) { return st.buses.filter(b => !b.hidden).map(unknownPin); },
    stopBody(st, stop) { return `<div class="empty">No timetable today, so no arrival times here.</div>${backText(st, stop)}`; },
    sheet(st, key) {
      const b = st.buses.find(x => x.key === key); if (!b) return null;
      return unknownSheet(b, `Line unknown · ${st.kind.kind === 'holiday' ? st.kind.name : 'timetable unavailable'}`, 'No timetable today, so no line and no arrival estimate.');
    },
    finished(st, line) { return st.tomorrow.kind === 'timetable' ? normalFinished(st, line) : `${LINES[line].name} finished for today`; },
    finishedNote(st) {
      const k = st.tomorrow; if (k.kind === 'timetable') return '';
      return `<div class="muted">${k.kind === 'holiday' ? `No timetable tomorrow (${k.name})` : 'Timetable unavailable tomorrow'}</div>`;
    },
  },
  B: {
    name: 'The color names the line',
    banner() { return ''; },
    strip() { return `<div class="daystrip">No timetable today · lines from bus colors, no arrival times</div>`; },
    pillNote() { return 'No timetable today'; },
    pins(st) { return namedPins(st, 'b'); },
    stopBody(st, stop) {
      const rows = [];
      for (const b of st.buses) {
        if (b.hidden) continue;
        const lab = labelled(b, 'b'); if (!lab) continue;
        const r = lab.moving
          ? stopsRow(lab.line, lab.d, stop, { sub: `Departed ${stopName(b.m.s)} ${b.departed} · ${howB(b, lab)}` })
          : stopsRow(lab.line, 0, stop, { kind: 'waiting', here: 'waiting', sub: `Waiting at ${stopName(b.at)} · line from its color` });
        if (r) rows.push(r);
      }
      rows.sort((a, b) => a.order - b.order);
      let html = rows.length ? rows.map(r => r.html).join('') : `<div class="empty">No bus heading here right now.</div>`;
      if (st.next) html += `<div class="row" style="display:block">${firstsAt(st.next, stop).map(f => `<div class="faint">${f.name} · first ${whenText(st.day, st.next.day)} ${f.first}</div>`).join('')}</div>`;
      return html;
    },
    sheet(st, key) {
      const b = st.buses.find(x => x.key === key); if (!b) return null;
      const lab = labelled(b, 'b');
      if (!lab) return unknownSheet(b, b.m ? `Departed ${stopName(b.m.s)} ${b.departed} · its color (${b.family}) names no line starting there` : `Its color is ${b.family}`, 'No timetable today, so no arrival estimate.');
      const sec = sectionAt(lab.line, lab.d), name = labelName(lab.line, lab.d);
      if (!lab.moving) return { title: sheetTitle(sec, 'waiting', name), status: `Waiting at ${stopName(b.at)} · line from its color`, kv: [['Line', `${name} (its color: ${b.family})`], ...plateKv(b)], note: 'No timetable today, so no departure time and no arrival estimate.' };
      return { title: sheetTitle(sec, 'tracked', name), status: `Departed ${stopName(b.m.s)} ${b.departed} · ${howB(b, lab)}`, kv: [['Line', name], ...plateKv(b)], note: 'No timetable today, so no arrival estimate.' };
    },
    finished(st, line) { return normalFinished(st, line); },
  },
  C: {
    name: 'The route names the line',
    banner() { return ''; },
    pins(st) { return namedPins(st, 'c'); },
    stopBody(st, stop) {
      const rows = [], unknown = [];
      for (const b of st.buses) {
        if (b.hidden) continue;
        const lab = labelled(b, 'c');
        if (lab) { const r = stopsRow(lab.line, lab.d, stop, { sub: `Departed ${stopName(b.m.s)} ${b.departed} · ${routeSaid(b, lab)}` }); if (r) rows.push(r); continue; }
        const from = b.m ? b.m.s : b.at; if (!from || !onCandidate(from, stop)) continue;
        if (b.m && labelAt(b.m, b.i, 'c').since != null) continue; // named once, then off that route: not heading anywhere known
        unknown.push(rowHtml({ sec: null, name: 'Unknown Ring', kind: 'unidentified', main: '?', small: 'line unknown', etaCls: 'ghost',
          sub: b.m ? `Could be ${candidates(from)} · departed ${stopName(from)} ${b.departed}. Its route tells a few minutes after it departs.` : `Could be ${candidates(from)} · at ${stopName(from)}` }));
      }
      rows.sort((a, b) => a.order - b.order);
      let html = rows.map(r => r.html).join('') + unknown.join('');
      if (!html) html = `<div class="empty">No bus heading here right now.</div>`;
      html += `<div class="section-h day">${dayName(st)}</div><div class="muted dayinfo">${st.kind.kind === 'holiday' ? 'Holiday service' : `${st.kind.name} runs on a timetable nobody has`}, so no arrival times today. A bus shows its line once its route tells, a few minutes after it departs.</div>`;
      return html + backText(st, stop);
    },
    sheet(st, key) {
      const b = st.buses.find(x => x.key === key); if (!b) return null;
      const lab = labelled(b, 'c');
      if (!lab) {
        const from = b.m ? b.m.s : b.at, gone = b.m && labelAt(b.m, b.i, 'c').since != null;
        return unknownSheet(b, b.m ? `Departed ${stopName(b.m.s)} ${b.departed}${gone ? ' · off its route' : ` · could be ${candidates(from)}`}` : from ? `At ${stopName(from)} · could be ${candidates(from)}` : 'Not on a route',
          b.m && !gone ? 'Its route tells its line a few minutes after it departs. No arrival estimate today.' : 'No arrival estimate today.');
      }
      const sec = sectionAt(lab.line, lab.d), name = labelName(lab.line, lab.d);
      return { title: sheetTitle(sec, 'tracked', name), status: `Departed ${stopName(b.m.s)} ${b.departed} · ${routeSaid(b, lab)}`, kv: [['Line', name], ...plateKv(b)], note: 'No timetable today, so no arrival estimate.' };
    },
    finished(st, line) {
      const k = st.tomorrow;
      if (k.kind === 'timetable') return normalFinished(st, line);
      return `${LINES[line].name} finished for today · tomorrow is ${k.kind === 'holiday' ? k.name : 'a day without a timetable'}`;
    },
    eveNote(st, stop) {
      const k = st.tomorrow; if (k.kind === 'timetable') return '';
      const span = k.start === k.end ? dayLabel(k.start) : `${dayLabel(k.start)} – ${dayLabel(k.end)}`;
      return `<div class="section-h day">Tomorrow: ${k.kind === 'holiday' ? k.name : 'timetable unknown'}</div><div class="muted dayinfo">${k.kind === 'holiday' ? `Holiday service ${span}` : `${k.name} runs on a timetable nobody has`}: live buses only, no arrival times.</div>${backText(st, stop)}`;
    },
  },
};
