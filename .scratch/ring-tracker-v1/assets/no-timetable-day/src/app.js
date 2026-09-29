// Prototype controls (not part of the design): ?variant=A|B|C&scenario=<id>&t=<HH:MM, past 24 for after midnight>.
// ← → cycle variants; the slider scrubs the service day in 10 s steps; ▶ plays it at 5 min a second.
const VKEYS = Object.keys(VARIANTS);
const P = new URLSearchParams(location.search);
const ctl = {
  variant: VKEYS.includes(P.get('variant')) ? P.get('variant') : 'A',
  scenario: SCENARIOS.some(s => s.id === P.get('scenario')) ? P.get('scenario') : SCENARIOS[0].id,
  t: /^\d\d?:\d\d$/.test(P.get('t') || '') ? svcAny(P.get('t')) : null, timer: null,
};
const $ = id => document.getElementById(id);
const sc = () => SCENARIOS.find(s => s.id === ctl.scenario);
const STEP = 1 / 6;

for (const s of SCENARIOS) $('scenario').insertAdjacentHTML('beforeend', `<option value="${s.id}">${s.label}</option>`);
function setSpan() {
  const [a, b] = sc().span;
  Object.assign($('time'), { min: a, max: b, step: STEP });
  if (ctl.t == null || ctl.t < a || ctl.t > b) ctl.t = sc().t;
  $('time').value = ctl.t;
}
function hhmm(t) { const m = Math.round(t); return `${String(Math.floor(m / 60) + 6).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`; }
function ruleText(st) {
  const k = st.kind, nx = st.next ? `next timetable ${dayLabel(st.next.day)}` : '';
  const day = k.kind === 'holiday' ? `holiday: ${k.name}` : k.kind === 'unknown' ? `temporary schedule ${k.name}, marked unknown` : `timetable day (${k.name})`;
  const tm = st.tomorrow.kind === 'holiday' ? `; tomorrow is a holiday: ${st.tomorrow.name}` : st.tomorrow.kind === 'unknown' ? '; tomorrow has no timetable' : '';
  let live;
  if (k.kind === 'timetable') live = st.running.length ? `Tracked: ${st.running.map(d => `${LINES[d.line].name} ${d.time}`).join(', ')}.` : 'Nothing running.';
  else {
    const shown = st.buses.filter(b => !b.hidden), hidden = st.buses.filter(b => b.hidden);
    live = shown.length ? `Really: ${shown.map(truthOf).join('; ')}.` : 'No listed bus on campus.';
    if (hidden.length) live += ` Not drawn: ${hidden.map(truthOf).join('; ')}.`;
  }
  return `<div>${st.day} ${dayLabel(st.day).slice(0, 3)} · ${day}${tm}${nx && k.kind !== 'timetable' ? ` · ${nx}` : ''}</div><div class="note">${live}</div>`;
}
function state() { return resolveAt(sc(), ctl.t); }
function url() {
  const p = new URLSearchParams({ variant: ctl.variant, scenario: ctl.scenario, t: hhmm(ctl.t) });
  try { history.replaceState(null, '', `${location.pathname}?${p}`); } catch (e) { /* sandboxed hosts refuse; keep going */ }
}
function bar(st) {
  $('vlabel').textContent = `${ctl.variant} · ${VARIANTS[ctl.variant].name}`;
  $('clock').textContent = clockS(st.t);
  $('rule').innerHTML = ruleText(st);
}
function tick() { const st = state(); Shell.variant = ctl.variant; Shell.update(st); bar(st); url(); }
function mount() { setSpan(); const st = state(); Shell.variant = ctl.variant; Shell.mount($('app'), st); bar(st); url(); }
function cycle(n) { const i = VKEYS.indexOf(ctl.variant); ctl.variant = VKEYS[(i + n + VKEYS.length) % VKEYS.length]; tick(); }
function stop() { clearInterval(ctl.timer); ctl.timer = null; $('play').textContent = '▶'; }

$('prev').addEventListener('click', () => cycle(-1));
$('next').addEventListener('click', () => cycle(1));
$('scenario').value = ctl.scenario;
$('scenario').addEventListener('change', () => { stop(); ctl.scenario = $('scenario').value; ctl.t = null; mount(); });
$('time').addEventListener('input', () => { ctl.t = Number($('time').value); tick(); });
$('play').addEventListener('click', () => {
  if (ctl.timer) return stop();
  const max = Number($('time').max);
  if (ctl.t >= max) ctl.t = Number($('time').min);
  $('play').textContent = '❚❚';
  ctl.timer = setInterval(() => { ctl.t = Math.min(max, ctl.t + 0.5); $('time').value = ctl.t; tick(); if (ctl.t >= max) stop(); }, 100);
});
document.addEventListener('keydown', e => {
  if (e.target.closest('input, textarea, select, [contenteditable]')) return;
  if (e.key === 'ArrowLeft') cycle(-1); else if (e.key === 'ArrowRight') cycle(1);
});
mount();
