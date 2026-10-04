#!/usr/bin/env python3
"""What the basemap costs a phone: OpenFreeMap's tiles over the campus, zoom by zoom, plus the style's fonts and icons.

Sizes are bytes on the wire (gzip). Needs internet. Run: python3 tiles.py
"""
import gzip
import json
import math
import urllib.request

BOX = (32.755, 39.870, 32.805, 39.915)  # the campus, generously: west, south, east, north


def get(url):
    req = urllib.request.Request(url, headers={"Accept-Encoding": "gzip", "User-Agent": "curl/8"})
    with urllib.request.urlopen(req, timeout=30) as f:
        return f.read(), dict(f.headers)


def tile(lon, lat, z):
    n = 2**z
    x = int((lon + 180) / 360 * n)
    y = int((1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * n)
    return x, y


body, _ = get("https://tiles.openfreemap.org/planet")
try:
    body = gzip.decompress(body)
except OSError:
    pass
tilejson = json.loads(body)
template = tilejson["tiles"][0]
print("tiles:", template, "· max zoom", tilejson.get("maxzoom"))

total = count = 0
for z in range(0, 15):
    x0, y1 = tile(BOX[0], BOX[1], z)
    x1, y0 = tile(BOX[2], BOX[3], z)
    size = n = 0
    for x in range(x0, x1 + 1):
        for y in range(y0, y1 + 1):
            b, headers = get(template.format(z=z, x=x, y=y))
            size += len(b)
            n += 1
    print(f"z{z:<2} {n:>2} tiles {size / 1024:>5.0f} KB   {headers.get('Cache-Control')}")
    total += size
    count += n
print(f"all {count} tiles {total / 1024:.0f} KB")

print()
for url in [
    "https://tiles.openfreemap.org/fonts/Noto%20Sans%20Regular/0-255.pbf",
    "https://tiles.openfreemap.org/fonts/Noto%20Sans%20Regular/256-511.pbf",
    "https://tiles.openfreemap.org/fonts/Noto%20Sans%20Bold/0-255.pbf",
    "https://tiles.openfreemap.org/sprites/ofm_f384/ofm@2x.png",
    "https://tiles.openfreemap.org/sprites/ofm_f384/ofm@2x.json",
]:
    b, _ = get(url)
    print(f"{'/'.join(url.split('/')[-2:]):<40} {len(b) / 1024:>4.0f} KB")
