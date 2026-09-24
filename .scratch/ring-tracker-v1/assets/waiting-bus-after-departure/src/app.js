// Prototype controls (not part of the design): ?variant=A|C|D&scenario=<id>&outcome=<id>&t=<minutes from the departure time>.
// ← → cycle variants; the slider scrubs time; ▶ plays it at 30 s per step.
const VKEYS = Object.keys(VARIANTS);
const P = new URLSearchParams(location.search);
const ctl = {
  variant: VKEYS.includes(P.get('variant')) ? P.get('variant') : 'A',
  scenario: SCENARIOS.some(s => s.id === P.get('scenario')) ? P.get('scenario') : SCENARIOS[0].id,
  outcome: P.get('outcome'), t: P.has('t') ? Number(P.get('t')) : null, timer: null,
};
const $ = id => document.getElementById(id);
const sc = () => SCENARIOS.find(s => s.id === ctl.scenario);
const oc = () => sc().outcomes.find(o => o.id === ctl.outcome) || sc().outcomes[0];

for (const s of SCENARIOS) $('scenario').insertAdjacentHTML('beforeend', `<option value="${s.id}">${s.label}</option>`);
function fillOutcomes() {
  $('outcome').innerHTML = sc().outcomes.map(o => `<option value="${o.id}">${o.label}</option>`).join('');
  if (!sc().outcomes.some(o => o.id === ctl.outcome)) ctl.outcome = sc().outcomes[0].id;
  $('outcome').value = ctl.outcome;
  const [a, b] = sc().span; Object.assign($('time'), { min: a, max: b, step: 0.5 });
  if (ctl.t == null || ctl.t < a || ctl.t > b) ctl.t = sc().t;
  $('time').value = ctl.t;
}
function ruleText(st) {
  const r = st.rule, d = st.dep, o = st.oc, v = o.v, kind = v.kind === 'assigned' ? 'assigned bus' : 'continuing bus';
  let s;
  if (r.phase === 'tracked') s = `tracked: ${v.plate} departed at ${fmtT(r.since)}`;
  else if (r.phase === 'expected') s = `expects ${v.plate} (${kind}${d.exp.onTrip ? `, on its ${d.exp.onTrip.dep} trip` : `, ${whereText(d.exp, d)}`})`;
  else if (r.phase === 'lost') s = `${v.plate} lost it at ${fmtT(r.lostAt)}: ${r.lostWhy}`;
  else if (r.phase === 'waiting') s = `nobody expected yet (${v.plate} is expected from ${fmtT(r.from)})`;
  else s = `nobody expected (${v.plate}'s listing at ${clock(st.D + v.listed)} assigns nothing)`;
  if (r.phase !== 'tracked' && st.t >= 0) s += ` → ${r.phase === 'expected' ? 'still waiting on it' : 'ghost bus from ' + d.time}`;
  if (o.rejected && st.t >= o.start) s += ` · its start was rejected (first fix 250 m out)`;
  if (st.unmatched.length) s += ` · "?" ${st.unmatched[0].plate}`;
  return s;
}
function state() { return resolveAt(sc(), oc(), ctl.t); }
function url() {
  const p = new URLSearchParams({ variant: ctl.variant, scenario: ctl.scenario, outcome: ctl.outcome, t: ctl.t });
  try { history.replaceState(null, '', `${location.pathname}?${p}`); } catch (e) { /* sandboxed hosts refuse; keep going */ }
}
function bar(st) {
  $('vlabel').textContent = `${ctl.variant} · ${VARIANTS[ctl.variant].name}`;
  $('clock').textContent = `${st.sc.day} ${clock(st.now)} (${fmtT(ctl.t)})`;
  $('rule').textContent = `Rule: ${ruleText(st)}`;
}
function tick() { const st = state(); Shell.variant = ctl.variant; Shell.update(st); bar(st); url(); }
function mount() { fillOutcomes(); const st = state(); Shell.variant = ctl.variant; Shell.mount($('app'), st); bar(st); url(); }
function cycle(n) { const i = VKEYS.indexOf(ctl.variant); ctl.variant = VKEYS[(i + n + VKEYS.length) % VKEYS.length]; tick(); }
function stop() { clearInterval(ctl.timer); ctl.timer = null; $('play').textContent = '▶'; }

$('prev').addEventListener('click', () => cycle(-1));
$('next').addEventListener('click', () => cycle(1));
$('scenario').value = ctl.scenario;
$('scenario').addEventListener('change', () => { stop(); ctl.scenario = $('scenario').value; ctl.t = null; mount(); });
$('outcome').addEventListener('change', () => { ctl.outcome = $('outcome').value; tick(); });
$('time').addEventListener('input', () => { ctl.t = Number($('time').value); tick(); });
$('play').addEventListener('click', () => {
  if (ctl.timer) return stop();
  if (ctl.t >= sc().span[1]) ctl.t = sc().span[0];
  $('play').textContent = '❚❚';
  ctl.timer = setInterval(() => { ctl.t = Math.min(sc().span[1], ctl.t + 0.5); $('time').value = ctl.t; tick(); if (ctl.t >= sc().span[1]) stop(); }, 700);
});
document.addEventListener('keydown', e => {
  if (e.target.closest('input, textarea, select, [contenteditable]')) return;
  if (e.key === 'ArrowLeft') cycle(-1); else if (e.key === 'ArrowRight') cycle(1);
});
mount();
