// PROTOTYPE engine: real route geometry + a toy speed. Numbers are illustrative, not the predictor's.
/*__DATA__*/

const SPEED = 280;   // m per minute, dwell included
const LATE = 1.2;    // usual late start, minutes (profiles run from departure time)
const SOON = 60;     // a line whose next departure is within this many minutes shows faintly on the map
const R = 6371000;
function hav(a, b) { // [lng,lat]
  const toR = Math.PI / 180, dLat = (b[1] - a[1]) * toR, dLng = (b[0] - a[0]) * toR;
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(a[1] * toR) * Math.cos(b[1] * toR) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
}
function svc(hhmm) { const [h, m] = hhmm.split(':').map(Number); return ((h < 6 ? h + 24 : h) - 6) * 60 + m; }
function clock(mins) { let h = Math.floor(mins / 60) + 6, m = Math.round(mins % 60); if (m === 60) { m = 0; h++; } h %= 24; return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`; }

// Build routes: concatenated section paths with cumulative distance, and each stop visit's distance along the line.
const LINES = {};
for (const line of DATA.lines) {
  const pts = [], cum = [0], sections = [];
  let stopSeq = [];
  for (const sec of line.sections) {
    const start = cum[cum.length - 1];
    const path = sec.path;
    for (let i = 0; i < path.length; i++) {
      if (pts.length) cum.push(cum[cum.length - 1] + hav(pts[pts.length - 1], path[i]));
      pts.push(path[i]);
    }
    sections.push({ name: sec.name, color: sec.color, start, end: cum[cum.length - 1] });
    const stops = stopSeq.length && stopSeq[stopSeq.length - 1] === sec.stops[0] ? sec.stops.slice(1) : sec.stops;
    stopSeq = stopSeq.concat(stops);
  }
  const length = cum[cum.length - 1];
  // project each visit onto the path, searching forward from the previous visit
  const visits = []; let from = 0;
  stopSeq.forEach((sid, idx) => {
    const s = DATA.stops[sid], p = [s.lng, s.lat];
    let best = -1, bd = Infinity;
    for (let i = 0; i < pts.length; i++) {
      if (cum[i] < from - 40) continue;
      const d = hav(pts[i], p);
      if (d < bd) { bd = d; best = i; }
      if (d < 25 && cum[i] > from + 100) break; // first good match ahead wins (repeated stops)
    }
    let dist = idx === 0 ? 0 : cum[best];
    if (idx === stopSeq.length - 1) dist = length;
    visits.push({ stop: sid, name: s.name, dist, idx });
    from = dist;
  });
  LINES[line.id] = { id: line.id, name: line.name, pts, cum, length, sections, visits, color: line.sections[0].color };
}
function pointAt(line, d) {
  const L = LINES[line]; d = Math.max(0, Math.min(L.length, d));
  let i = 1; while (i < L.cum.length && L.cum[i] < d) i++;
  if (i >= L.cum.length) return L.pts[L.pts.length - 1];
  const a = L.pts[i - 1], b = L.pts[i], t = (d - L.cum[i - 1]) / Math.max(1e-6, L.cum[i] - L.cum[i - 1]);
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
}
function slice(line, d0, d1) {
  const L = LINES[line]; d0 = Math.max(0, d0); d1 = Math.min(L.length, d1);
  const out = [pointAt(line, d0)];
  for (let i = 0; i < L.pts.length; i++) if (L.cum[i] > d0 && L.cum[i] < d1) out.push(L.pts[i]);
  out.push(pointAt(line, d1)); return out;
}
function sectionAt(line, d) { const L = LINES[line]; return L.sections.find(s => d <= s.end) || L.sections[L.sections.length - 1]; }
function bearing(line, d) {
  const a = pointAt(line, Math.max(0, d - 20)), b = pointAt(line, d + 20), toR = Math.PI / 180;
  const y = Math.sin((b[0] - a[0]) * toR) * Math.cos(b[1] * toR);
  const x = Math.cos(a[1] * toR) * Math.sin(b[1] * toR) - Math.sin(a[1] * toR) * Math.cos(b[1] * toR) * Math.cos((b[0] - a[0]) * toR);
  return (Math.atan2(y, x) * 180 / Math.PI + 360) % 360;
}
function distBetween(line, a, b, frac) { // frac of the way from visit a to the next visit b
  const V = LINES[line].visits;
  for (let i = 0; i < V.length - 1; i++) if (V[i].stop === a && V[i + 1].stop === b) return V[i].dist + (V[i + 1].dist - V[i].dist) * frac;
  throw new Error(`no ${a}->${b} on ${line}`);
}
const GARAGE = [32.7695, 39.9058]; // inside the Yapı İşleri yard (no polygon drawn any more)

// Names. A section is what riders see on the road ("Kırmızı Ring"); the line is the timetable's unit ("Sarı-Kırmızı Ring").
function secName(sec) { return /Ring/.test(sec.name) ? sec.name : `${sec.name} Ring`; }
function shortName(sec) { return sec.name.replace(' Ring ', ' ').replace(' Ring', ''); }

function finishedText(sc, line) {
  const L = LINES[line], tmr = DATA.schedule[sc.tomorrow]?.[line];
  if (tmr) return `${L.name} finished for today · first tomorrow ${tmr[0]}`;
  const other = sc.tomorrow === 'weekdays' ? 'weekends' : 'weekdays', t = DATA.schedule[other]?.[line];
  return `${L.name} finished for today · next ${other === 'weekdays' ? 'weekday' : 'weekend'}${t ? ' ' + t[0] : ''}`;
}

function fmtMin(m) { return m < 0.75 ? 'now' : `${Math.round(m)} min`; }
function fmtRange(lo, hi) { const a = Math.max(0, Math.round(lo)), b = Math.round(hi); return a === b ? `${b} min` : `${a}–${b} min`; }
function fmtClock(st, eta) { return clock(st.now + eta); }
// Vehicle facts from data/vehicles.json, by plate
function busText(plate) { const v = DATA.vehicles?.[plate]; return v ? `${v.brand} ${v.model}` : 'not in the vehicle list'; }
function busDoors(plate) { const v = DATA.vehicles?.[plate]; return v ? `${v.doors}` : '?'; }
function stopName(id) { return DATA.stops[id].name; }
function statusLabel(kind) { return { tracked: 'Tracked', nosignal: 'No signal', ghost: 'Ghost bus', unknown: 'Position unknown', waiting: 'Waiting', due: 'Due now', notyet: 'Not departed yet', stops: 'Tracked', unidentified: 'Unknown Ring' }[kind]; }
// Status as a small icon that matches the map pin (replaces the text pills)
function iconHtml(kind, color) {
  const g = { tracked: '🚌', stops: '🚌', nosignal: '🚌', ghost: '👻', unknown: '?', waiting: '⏱', due: '⏱', notyet: '', unidentified: '?' }[kind];
  return `<span class="sicon ${kind}" style="--c:${color}" role="img" aria-label="${statusLabel(kind)}" title="${statusLabel(kind)}">${g}</span>`;
}
// Turkish-insensitive matching for the stop finder ("yuksel" finds Yüksel)
function fold(s) { return s.toLocaleLowerCase('tr').replace(/ı/g, 'i').normalize('NFD').replace(/[̀-ͯ]/g, ''); }
// ---- MapLibre helpers shared by the variants (basemap: the user's OpenFreeMap style, inlined as BASEMAP_STYLE) ----
function cssVar(name) { return getComputedStyle(document.documentElement).getPropertyValue(name).trim(); }
function polyFeature(rings) { return { type: 'Feature', geometry: { type: 'Polygon', coordinates: rings }, properties: {} }; }
function lineFeature(coords, props = {}) { return { type: 'Feature', geometry: { type: 'LineString', coordinates: coords }, properties: props }; }
let _uid = 0;
function makeMap(el, opts = {}) {
  try { return realMap(el, opts); } catch (err) { // no WebGL / worker blocked (e.g. some sandboxes): keep the page usable without a map
    console.warn('map unavailable', err);
    el.innerHTML = '<div class="map-unavailable">The map can\'t load here. Open prototype.html locally to see the basemap.</div>';
    const noop = () => {}; return { whenReady: noop, on: noop, fitBounds: noop, jumpTo: noop, addControl: noop, addSource: noop, addLayer: noop, getLayer: () => null, getSource: () => null, removeLayer: noop, removeSource: noop, setPaintProperty: noop, resize: noop, touchZoomRotate: { disableRotation: noop }, _dead: true };
  }
}
function realMap(el, opts) {
  const map = new maplibregl.Map({
    container: el, style: BASEMAP_STYLE, center: [32.778, 39.894], zoom: 13.6, minZoom: 11, maxZoom: 18,
    attributionControl: false, interactive: opts.interactive !== false, dragRotate: false, pitchWithRotate: false, touchPitch: false, fadeDuration: 0,
  });
  map.touchZoomRotate.disableRotation();
  (window._maps = window._maps || []).push(map); // debug handle
  const q = []; let ready = false;
  map.whenReady = fn => ready ? fn() : q.push(fn);
  map.on('style.load', () => {
    // Nothing of our own on the basemap. The campus fill stays invisible unless the basemap can't load (tiles blocked in a sandbox).
    map.addSource('campus', { type: 'geojson', data: polyFeature(DATA.campus) });
    map.addLayer({ id: 'campus-fill', type: 'fill', source: 'campus', paint: { 'fill-color': cssVar('--map-campus'), 'fill-opacity': 0 } });
    ready = true; q.splice(0).forEach(fn => fn());
  });
  map.on('error', e => { // basemap unreachable: fall back to a filled campus outline so the overlays still read
    const msg = String(e?.error?.message || '');
    console.warn('map error:', msg, e?.sourceId || '', e?.tile?.tileID?.canonical ? 'tile' : '');
    if (/tile|source|sprite|glyph|Failed to fetch|NetworkError/i.test(msg) && ready && map.getLayer('campus-fill')) map.setPaintProperty('campus-fill', 'fill-opacity', 0.9);
  });
  return map;
}
function group(map) { // a removable bundle of markers, layers and sources
  const g = { markers: [], layers: [], sources: [], remove() {
    g.markers.forEach(m => m.remove());
    map.whenReady(() => { g.layers.forEach(id => map.getLayer(id) && map.removeLayer(id)); g.sources.forEach(id => map.getSource(id) && map.removeSource(id)); });
  } };
  return g;
}
function marker(map, g, lngLat, html, { anchor = 'center', offset = [0, 0], z = 0, onClick = null } = {}) {
  const el = document.createElement('div'); el.innerHTML = html; el.style.zIndex = z;
  if (onClick) { el.style.cursor = 'pointer'; el.addEventListener('click', ev => { ev.stopPropagation(); onClick(); }); }
  if (map._dead) return null;
  const m = new maplibregl.Marker({ element: el, anchor, offset }).setLngLat(lngLat).addTo(map);
  g.markers.push(m); return m;
}
function labelMarker(map, lngLat, text, anchor = 'left') { return marker(map, group(map), lngLat, `<div class="stop-label">${text}</div>`, { anchor, offset: anchor === 'left' ? [8, -8] : [0, 0] }); }
function bounds(lineIds, extra = []) { // extra: points to keep in view too (the garage while a bus waits there)
  let w = 180, s = 90, e = -180, n = -90;
  for (const p of [...lineIds.flatMap(id => LINES[id].pts), ...extra]) { w = Math.min(w, p[0]); e = Math.max(e, p[0]); s = Math.min(s, p[1]); n = Math.max(n, p[1]); }
  return [[w, s], [e, n]];
}
function fitLines(map, lineIds, pad = [10, 10], extra = []) {
  if (!lineIds.length) lineIds = Object.keys(LINES);
  const b = bounds(lineIds, extra), padding = { top: pad[1] + 8, bottom: pad[1] + 8, left: pad[0] + 8, right: pad[0] + 8 };
  const fit = () => map.fitBounds(b, { padding, animate: false });
  fit();
  map.on('resize', fit); // the container settles after the sheet/board fills in, and on rotation
}
// Route lines in section colours. from: only what is left of each line from that distance along it (the past isn't drawn).
// Since round 5 A draws a route only while a vehicle sheet is open: that bus's, from the bus to the end of the line.
function drawRoutes(map, lineIds, { faint = false, weight = 4, from = 0 } = {}) {
  const g = group(map), id = `routes-${++_uid}`, features = [];
  for (const lid of lineIds) for (const s of LINES[lid].sections) if (s.end > from + 1) features.push(lineFeature(slice(lid, Math.max(from, s.start), s.end), { color: s.color }));
  if (!features.length) return g;
  map.whenReady(() => {
    map.addSource(id, { type: 'geojson', data: { type: 'FeatureCollection', features } }); g.sources.push(id);
    map.addLayer({ id: `${id}-casing`, type: 'line', source: id, layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': cssVar('--ink'), 'line-width': weight + 2.5, 'line-opacity': faint ? 0.15 : 0.55 } });
    map.addLayer({ id: `${id}-line`, type: 'line', source: id, layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': ['get', 'color'], 'line-width': weight, 'line-opacity': faint ? 0.35 : 1 } });
    g.layers.push(`${id}-casing`, `${id}-line`);
  });
  return g;
}
// Stops of lineIds as dots (dimLines: dots of lines only about to start). The rider's stop is always drawn, even off those lines.
function drawStops(map, lineIds, riderStop, { onPick, labels = 'mine', dimLines = [] } = {}) {
  const g = group(map), dim = new Map();
  for (const id of lineIds) for (const v of LINES[id].visits) dim.set(v.stop, false);
  for (const id of dimLines) for (const v of LINES[id].visits) if (!dim.has(v.stop)) dim.set(v.stop, true);
  if (riderStop && !dim.has(riderStop)) dim.set(riderStop, false);
  for (const [stop, isDim] of dim) {
    const s = DATA.stops[stop], mine = stop === riderStop, at = [s.lng, s.lat];
    marker(map, g, at, `<div class="stop-hit"><div class="stop-dot ${mine ? 'mine' : ''} ${isDim ? 'dim' : ''}"></div></div>`, { z: mine ? 5 : 1, onClick: onPick ? () => onPick(stop) : null });
    if (labels === 'all' || (labels === 'mine' && mine)) marker(map, g, at, `<div class="stop-label">${s.name}</div>`, { anchor: 'left', offset: [12, -10], z: 6 });
  }
  return g;
}
function pinHtml({ cls = '', color = '#333', glyph = '🚌', tag = '', bearing = null, border = '' }) {
  const head = bearing == null ? '' : `<div class="heading" style="transform: rotate(${bearing}deg)"></div>`;
  return `<div class="pin ${cls}">${head}<div class="body" style="background:${color};${border ? `border-color:${border}` : ''}">${glyph}</div>${tag ? `<div class="tag">${tag}</div>` : ''}</div>`;
}
