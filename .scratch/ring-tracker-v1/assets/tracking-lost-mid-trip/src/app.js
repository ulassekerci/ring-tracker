// Prototype controls (not part of the design): ?variant=A|B|C|D&scenario=<id>&outcome=<id>&t=<minutes from the departure time>.
// ← → cycle variants; the slider scrubs time in 10 s steps; ▶ plays it.
const VKEYS = Object.keys(VARIANTS);
const P = new URLSearchParams(location.search);
const ctl = {
  variant: VKEYS.includes(P.get('variant')) ? P.get('variant') : 'D',
  scenario: SCENARIOS.some(s => s.id === P.get('scenario')) ? P.get('scenario') : SCENARIOS[0].id,
  outcome: P.get('outcome'), t: P.has('t') ? Number(P.get('t')) : null, timer: null,
};
const $ = id => document.getElementById(id);
const sc = () => SCENARIOS.find(s => s.id === ctl.scenario);
const oc = () => sc().outcomes.find(o => o.id === ctl.outcome) || sc().outcomes[0];
const STEP = 1 / 6;

for (const s of SCENARIOS) $('scenario').insertAdjacentHTML('beforeend', `<option value="${s.id}">${s.label}</option>`);
function fillOutcomes() {
  $('outcome').innerHTML = sc().outcomes.map(o => `<option value="${o.id}">${o.label}</option>`).join('');
  if (!sc().outcomes.some(o => o.id === ctl.outcome)) ctl.outcome = sc().outcomes[0].id;
  $('outcome').value = ctl.outcome;
  setSpan();
}
function setSpan() { // the slider runs from 2 min before the bus reaches the loss stop to past its arrival, in 10 s steps
  const p = plan(sc(), oc()), [a, b] = p.span.map(x => Math.round(x / STEP) * STEP);
  Object.assign($('time'), { min: a, max: b, step: STEP });
  if (ctl.t == null || ctl.t < a || ctl.t > b) ctl.t = Math.round((p.tL - 1) / STEP) * STEP;
  $('time').value = ctl.t;
}
function ruleText(st) {
  const tr = st.dep.trip, D = st.D;
  let live = tr.listed ? `listed, latest fix ${clockS(D + tr.fix.t)} (${fmtAge(tr.age)} old)` : `unlisted since ${clockS(D + tr.unlistedAt)}, last fix ${clockS(D + tr.fix.t)}`;
  if (tr.relistedAt != null) live += `, listed again ${clockS(D + tr.relistedAt)}: ${tr.back === 'resumed' ? 'resumed (on the route ahead within 15 min)' : 'trip over'}`;
  const ph = phase(VARIANTS[ctl.variant], st);
  return `Live: ${live} → ${ph === 'lost' ? 'no signal' : ph}. Really: ${truthText(st)}, tracker ${st.truth.alive ? 'working' : 'dead'}.`;
}
function state() { return resolveAt(sc(), oc(), ctl.t); }
function url() {
  const p = new URLSearchParams({ variant: ctl.variant, scenario: ctl.scenario, outcome: ctl.outcome, t: +ctl.t.toFixed(3) });
  try { history.replaceState(null, '', `${location.pathname}?${p}`); } catch (e) { /* sandboxed hosts refuse; keep going */ }
}
function bar(st) {
  $('vlabel').textContent = `${ctl.variant} · ${VARIANTS[ctl.variant].name}`;
  $('clock').textContent = `${st.sc.day} ${clockS(st.now)}`;
  $('rule').innerHTML = `<div>${ruleText(st)}</div><div class="note">${oc().note}</div>`;
}
function tick() { const st = state(); Shell.variant = ctl.variant; Shell.update(st); bar(st); url(); }
function mount() { fillOutcomes(); const st = state(); Shell.variant = ctl.variant; Shell.mount($('app'), st); bar(st); url(); }
function cycle(n) { const i = VKEYS.indexOf(ctl.variant); ctl.variant = VKEYS[(i + n + VKEYS.length) % VKEYS.length]; tick(); }
function stop() { clearInterval(ctl.timer); ctl.timer = null; $('play').textContent = '▶'; }

$('prev').addEventListener('click', () => cycle(-1));
$('next').addEventListener('click', () => cycle(1));
$('scenario').value = ctl.scenario;
$('scenario').addEventListener('change', () => { stop(); ctl.scenario = $('scenario').value; ctl.outcome = null; ctl.t = null; mount(); });
$('outcome').addEventListener('change', () => { ctl.outcome = $('outcome').value; setSpan(); tick(); });
$('time').addEventListener('input', () => { ctl.t = Number($('time').value); tick(); });
$('play').addEventListener('click', () => {
  if (ctl.timer) return stop();
  const max = Number($('time').max);
  if (ctl.t >= max) ctl.t = Number($('time').min);
  $('play').textContent = '❚❚';
  ctl.timer = setInterval(() => { ctl.t = Math.min(max, ctl.t + STEP); $('time').value = ctl.t; tick(); if (ctl.t >= max) stop(); }, 300);
});
document.addEventListener('keydown', e => {
  if (e.target.closest('input, textarea, select, [contenteditable]')) return;
  if (e.key === 'ArrowLeft') cycle(-1); else if (e.key === 'ArrowRight') cycle(1);
});
mount();
