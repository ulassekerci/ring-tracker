// Prototype controls: ?scenario=<id> and the scenario select in the yellow bar. Only Variant A is built since round 4.
const params = new URLSearchParams(location.search);
let scenarioId = SCENARIOS.some(s => s.id === params.get('scenario')) ? params.get('scenario') : SCENARIOS[0].id;

const sel = document.getElementById('scenario');
for (const s of SCENARIOS) sel.insertAdjacentHTML('beforeend', `<option value="${s.id}">${s.label}</option>`);
sel.value = scenarioId;
sel.addEventListener('change', () => { scenarioId = sel.value; go(); });
function go() {
  const p = new URLSearchParams(location.search); p.set('scenario', scenarioId); p.delete('variant'); p.delete('wording');
  try { history.replaceState(null, '', `${location.pathname}?${p}`); } catch (e) { /* data: or sandboxed hosts refuse; keep going */ }
  const st = resolve(SCENARIOS.find(s => s.id === scenarioId));
  const root = document.getElementById('app'); root.innerHTML = '';
  VariantA.render(root, st);
}
go();
