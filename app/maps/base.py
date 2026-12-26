"""A small stand in for OpenFreeMap, from Natural Earth: roads, places and water with the same layer names. base.py MAPS_FOLDER"""
import sys, json, shapely
from osgeo import ogr
ogr.UseExceptions(); M = sys.argv[1]
def rows(n, cols):
    ds = ogr.Open(f'{M}/earth/{n}/{n}.shp')
    for f in ds.GetLayer():
        g = f.GetGeometryRef()
        if g is not None: yield [f.GetField(c) for c in cols], shapely.from_wkb(bytes(g.ExportToWkb()))
def put(F, g, p, z, layer): F.write(json.dumps({'type': 'Feature', 'tippecanoe': {'minzoom': z, 'layer': layer}, 'properties': p, 'geometry': json.loads(shapely.to_geojson(g))}, ensure_ascii=False) + '\n')
with open(f'{M}/base.geojsonl', 'w') as F:
    for (t, r), g in rows('ne_10m_roads', ['type', 'scalerank']):
        if t and 'Ferry' in t: continue
        c = 'motorway' if 'Major' in (t or '') or 'Beltway' in (t or '') else 'primary' if 'Secondary' in (t or '') else 'secondary'
        put(F, g, {'class': c}, max(4, min(9, int(r or 8))), 'transportation')
    for (n, r, pop, cap), g in rows('ne_10m_populated_places', ['NAME', 'SCALERANK', 'POP_MAX', 'FEATURECLA']):
        c = 'city' if (pop or 0) > 80000 else 'town' if (pop or 0) > 8000 else 'village'
        put(F, g, {'name': n, 'name:latin': n, 'class': c, 'rank': int(r) + 1}, max(3, min(9, int(r) + 1)), 'place')
    for (r,), g in rows('ne_10m_lakes', ['scalerank']): put(F, shapely.make_valid(g), {'class': 'lake'}, 0 if r is not None and r <= 1 else min(7, int(9 if r is None else r)), 'water')
