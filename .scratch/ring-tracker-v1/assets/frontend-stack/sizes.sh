#!/usr/bin/env bash
# Sizes behind ticket 32: libraries bundled and gzipped, Inter's files, and the newer browser features MapLibre 6 uses.
# Usage: sizes.sh [workdir]   installs into workdir (default: a temp dir); needs pnpm and internet.
set -euo pipefail
W=${1:-$(mktemp -d)}; mkdir -p "$W"; cd "$W"
echo '{"name":"size","private":true,"type":"module"}' > package.json
pnpm add --allow-build=esbuild react react-dom preact solid-js leaflet maplibre-gl react-map-gl @fontsource-variable/inter esbuild >/dev/null 2>&1

counter='function App(){ const [n,setN]=useState(0); useEffect(()=>{const t=setInterval(()=>setN(x=>x+1),1000);return()=>clearInterval(t)},[]); return <div onClick={()=>setN(0)}>{n}</div> }'
cat > react.jsx <<EOF
import { useState, useEffect } from 'react'; import { createRoot } from 'react-dom/client';
$counter
createRoot(document.body).render(<App/>);
EOF
cat > preact.jsx <<EOF
import { render } from 'preact'; import { useState, useEffect } from 'preact/hooks';
$counter
render(<App/>, document.body);
EOF
cat > solid.js <<'EOF'
import { createSignal, onCleanup } from 'solid-js'; import { render, template, insert, delegateEvents } from 'solid-js/web';
const t = template('<div></div>');
render(()=>{ const [n,setN]=createSignal(0); const i=setInterval(()=>setN(n()+1),1000); onCleanup(()=>clearInterval(i)); const el=t(); el.$$click=()=>setN(0); insert(el,n); return el }, document.body); delegateEvents(['click']);
EOF
cat > leaflet.js <<'EOF'
import L from 'leaflet'; const m=L.map('map'); L.tileLayer('x/{z}/{x}/{y}.png').addTo(m); L.marker([0,0]).addTo(m);
EOF
cat > rmg.jsx <<'EOF'
import { createRoot } from 'react-dom/client';
import { Map, Marker, GeolocateControl, NavigationControl } from 'react-map-gl/maplibre';
createRoot(document.body).render(<Map mapStyle={{version:8,sources:{},layers:[]}}><Marker longitude={0} latitude={0}><b>x</b></Marker><NavigationControl/><GeolocateControl/></Map>);
EOF

E=node_modules/.bin/esbuild
prod='--define:process.env.NODE_ENV="production"'
$E react.jsx  --bundle --minify --jsx=automatic $prod --outfile=out/react.js --log-level=error
$E preact.jsx --bundle --minify --jsx=automatic --jsx-import-source=preact --outfile=out/preact.js --log-level=error
$E solid.js   --bundle --minify --conditions=browser --outfile=out/solid.js --log-level=error
$E leaflet.js --bundle --minify --outfile=out/leaflet.js --log-level=error
gz() { gzip -9 -c "$1" | wc -c | tr -d ' '; }

echo "== versions"
for p in react preact solid-js leaflet maplibre-gl react-map-gl @fontsource-variable/inter; do
  printf "%-28s %s\n" "$p" "$(node -p "require('./node_modules/$p/package.json').version")"
done

echo; echo "== a one-counter app, bundled and minified (bytes: raw, gzip)"
for f in react preact solid leaflet; do printf "%-28s %8d %7d\n" "$f" "$(wc -c < out/$f.js)" "$(gz out/$f.js)"; done

echo; echo "== MapLibre GL's own files (bytes: raw, gzip)"
D=node_modules/maplibre-gl/dist
for f in maplibre-gl.mjs maplibre-gl-shared.mjs maplibre-gl-worker.mjs maplibre-gl.css; do printf "%-28s %8d %7d\n" "$f" "$(wc -c < $D/$f)" "$(gz $D/$f)"; done

echo; echo "== react-map-gl with MapLibre GL 6: does it bundle?"
$E rmg.jsx --bundle --minify --format=esm --splitting --jsx=automatic $prod --outdir=out/rmg --loader:.css=empty --log-level=error && echo "yes"

echo; echo "== Inter, variable weight (bytes)"
for s in latin latin-ext; do printf "%-28s %8d\n" "$s" "$(wc -c < node_modules/@fontsource-variable/inter/files/inter-$s-wght-normal.woff2)"; done

echo; echo "== newer browser features in MapLibre GL's files (occurrences: main, shared, worker)"
for pat in 'static\{' '\.at\(' 'Object\.hasOwn' 'structuredClone' 'OffscreenCanvas' 'findLast' 'toSorted|toReversed|toSpliced' 'AbortSignal\.(any|timeout)' 'Promise\.withResolvers' 'Object\.groupBy' 'new Worker'; do
  printf "%-28s" "$pat"
  for f in maplibre-gl.mjs maplibre-gl-shared.mjs maplibre-gl-worker.mjs; do printf " %4d" "$(grep -oE "$pat" $D/$f | wc -l)"; done; echo
done
