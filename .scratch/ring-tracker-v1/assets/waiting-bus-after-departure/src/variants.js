// PROTOTYPE variants (ticket 16, round 2): answers to "once a departure's time has passed and its expected bus hasn't departed,
// what do the pin and the stop row say?", plus what each does with a fresh ghost bus and with two pins for one bus.
// Before the departure time all of them read the same (shell.js: preSub), with the new continuing-bus wording.
//   A  Say it's late: the pin stays, the words soften. The map follows the rule; ghost buses from the departure time.
//   C  Grace, then ghost: every departure gets 3 min of "due" (no ghost pin). At +3 the map shows a ghost bus
//      whatever the rule says, and a bus that still hasn't departed turns into a grey "?".
//   D  By where the bus is (checks/out/rider_by_place.txt): a bus waiting at the first stop is late, not a ghost; a bus still
//      on its previous trip, in the garage or without signal is a ghost bus from the departure time; anywhere else gets the grace.
// Variant B (both stories in one row) was dropped after round 1; the letters are kept so round-1 notes still read.
const GRACE = 3; // round 3: the user picked C with 3 min (checks/out/departure_delay.txt)

// "not departed yet" row for an expected bus past its departure time; hedge adds A's "another bus may be driving it" from +3
function lateRow(st, v, repeat, hedge) {
  const d = st.dep, e = d.exp, eta = etaExpected(st, e, v), t = st.t;
  let sub = e.gone ? `Its bus has had no signal since ${e.gone}. ${cap(lateText(t))}.`
    : e.onTrip ? (t < 1 ? `The ${e.onTrip.dep} bus is on its way back, due to depart now.` : `The ${e.onTrip.dep} bus is on its way back, ${lateText(t)}.`)
    : `Bus is ${whereText(e, d)}, ${lateText(t)}.`;
  if (hedge && t >= CHECK) sub += ` Another bus may be driving the ${d.time} without signal.`;
  return { eta, group: 'now', html: rowHtml({ sec: sectionAt(d.line, v.dist), kind: 'waiting', main: fmtMin(eta), small: 'not departed yet', etaCls: 'dim', sub: repeat ? '' : sub }) };
}
function lateSheet(st) {
  const d = st.dep;
  return waitingSheet(st, `Not departed · due ${d.time}, ${lateText(st.t).replace('due to depart now', 'departs now')} · ${whereText(d.exp, d)}`);
}
// the grey "?" a variant draws for an expected bus it has stopped waiting on (hidden in the garage or without signal, like any unmatched vehicle)
function droppedPin(st) {
  const d = st.dep, e = d.exp;
  return e.onTrip || e.inGarage || e.gone ? [] : [unmatchedPin({ pos: e.pos, bearing: null }, `x:${d.plate}`)];
}
function droppedSheet(st) {
  const d = st.dep;
  return { ...unmatchedSheet({ plate: d.plate, listedAt: d.exp.listedAt }), status: `Listed, ${whereText(d.exp, d)}`,
    note: `No arrival estimate. It was due to drive the ${d.time} ${secName(d.L.sections[0])} and hasn't departed.` };
}

const VARIANTS = {
  A: {
    name: "Say it's late",
    rowD(st, v, repeat) {
      const r = baseRowD(st, v, repeat); if (r !== undefined) return r;
      return lateRow(st, v, repeat, true);
    },
    pinsD(st) { return st.dep.status === 'expected' && !st.dep.exp.onTrip ? [waitingPin(st.dep)] : basePinsD(st); },
    sheet(st, key) {
      const s = baseSheet(st, key); if (s !== undefined) return s;
      return lateSheet(st);
    },
  },

  C: {
    name: 'Grace, then ghost',
    // D is "due" from its departure time for GRACE minutes unless it has departed; after that it reads as a ghost bus.
    phase(st) { const d = st.dep; return d.status === 'tracked' || d.status === 'notyet' || st.t < 0 ? null : st.t < GRACE ? 'due' : 'ghost'; },
    rowD(st, v, repeat) {
      const d = st.dep, p = VARIANTS.C.phase(st);
      if (!p) return baseRowD(st, v, repeat);
      const sec = sectionAt(d.line, v.dist), as = asFirst(d.line, sec);
      if (p === 'due') {
        const eta = (d.depMin + LATE - st.now) + v.dist / SPEED, e = d.status === 'expected' ? d.exp : null;
        const sub = e ? (e.onTrip ? `The ${e.onTrip.dep} bus is on its way back, due to depart now.` : `Bus is ${whereText(e, d)}, due to depart now.`)
          : `Due to depart ${firstName(d)} at ${d.time}${as}.`;
        return { eta, group: 'now', html: rowHtml({ sec, kind: 'due', main: fmtMin(Math.max(eta, v.dist / SPEED)), small: `due ${d.time}${as}`, etaCls: 'dim', sub: repeat ? '' : sub }) };
      }
      return ghostRow(st, d, d.ghost, v);
    },
    pinsD(st) {
      const d = st.dep, p = VARIANTS.C.phase(st);
      if (p === 'due') return d.status === 'expected' && !d.exp.onTrip ? [waitingPin(d)] : [];
      if (p === 'ghost') return [ghostPin(d, d.ghost)];
      return basePinsD(st);
    },
    pinsU(st) { // after the grace a bus that was expected and hasn't departed reads as a grey "?"
      const d = st.dep, out = st.unmatched.map(u => unmatchedPin(u));
      if (VARIANTS.C.phase(st) === 'ghost' && d.status === 'expected') out.push(...droppedPin(st));
      return out;
    },
    sheet(st, key) {
      const d = st.dep, p = VARIANTS.C.phase(st);
      if (key === d.key && p === 'ghost') return ghostSheet(d, d.ghost);
      if (key === d.key && p === 'due' && d.status === 'expected') return waitingSheet(st, `Not departed · due ${d.time}, departs now · ${whereText(d.exp, d)}`);
      if (key === `x:${d.plate}` && d.status === 'expected') return droppedSheet(st);
      return baseSheet(st, key) ?? null;
    },
  },

  D: {
    name: 'By where the bus is',
    // Once D's time has passed, while the rule still expects a bus: 'late' keeps waiting on it, 'ghost' shows a ghost bus.
    // Share of such rows that turn out ghost buses (spring, +0:30 / +1:30 / +2:30): at the first stop 0% / 2% / 6%;
    // on its way back 51% / 71% / 79%; in the garage 51% / 83% / 88%; elsewhere within 1.5 km 16% / 37% / 67%.
    mode(st) {
      const d = st.dep; if (d.status !== 'expected' || st.t < 0) return null;
      const e = d.exp;
      if (e.onTrip || e.inGarage || e.gone) return 'ghost';
      if (e.at === d.first) return 'late';
      return st.t < GRACE ? 'late' : 'ghost';
    },
    rowD(st, v, repeat) {
      const m = VARIANTS.D.mode(st);
      if (!m) return baseRowD(st, v, repeat);
      return m === 'late' ? lateRow(st, v, repeat, false) : ghostRow(st, st.dep, st.dep.ghost, v);
    },
    pinsD(st) {
      const d = st.dep, m = VARIANTS.D.mode(st);
      if (m === 'late') return [waitingPin(d)];
      if (m === 'ghost') return [ghostPin(d, d.ghost)];
      return basePinsD(st);
    },
    pinsU(st) {
      const out = st.unmatched.map(u => unmatchedPin(u));
      if (VARIANTS.D.mode(st) === 'ghost') out.push(...droppedPin(st));
      return out;
    },
    sheet(st, key) {
      const d = st.dep, m = VARIANTS.D.mode(st);
      if (key === d.key && m === 'ghost') return ghostSheet(d, d.ghost);
      if (key === d.key && m === 'late') return lateSheet(st);
      if (key === `x:${d.plate}` && d.status === 'expected') return droppedSheet(st);
      return baseSheet(st, key) ?? null;
    },
  },
};
