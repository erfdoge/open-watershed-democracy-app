"""The table of test cities: where each one lands. cities.py OUT_FOLDER REPORT.json"""
import sys, json, shapely
from shapely.strtree import STRtree
W = [json.loads(l) for l in open(sys.argv[1] + '/watersheds.jsonl')]; G = shapely.from_wkb([w['geom'] for w in W]); T = STRtree(G)
C = {'Denver': (-104.99, 39.74), 'New Orleans': (-90.07, 29.95), 'Grand Junction': (-108.55, 39.06), 'Salt Lake City': (-111.89, 40.76), 'San Diego': (-117.16, 32.72), 'Tijuana': (-117.04, 32.51), 'Boquete': (-82.44, 8.78), 'Bocas del Toro': (-82.25, 9.34), 'Manaus': (-60.02, -3.1), 'Cairo': (31.24, 30.04), 'Vienna': (16.37, 48.21), 'New Delhi': (77.21, 28.61), 'Honolulu': (-157.86, 21.31), 'Auckland': (174.76, -36.85), 'Reykjavik': (-21.94, 64.15), 'Basel': (7.59, 47.56), 'Lyon': (4.84, 45.76), 'Orléans': (1.9, 47.9), 'Khartoum': (32.55, 15.6), 'Iquitos': (-73.25, -3.75)}
out = {}
for n, p in C.items():
    q = shapely.points(*p); h = T.query(q, 'intersects'); w = W[h[0]] if len(h) else W[T.nearest(q)]; out[n] = {'watershed': w['name'], 'id': w['id'], 'color': w['color'], 'area_km2': w['area'], 'inside': bool(len(h))}
    print(f"{n:16} {w['name']:34} {w['area']:>9,} km2  color {w['color']}")
if len(sys.argv) > 2: json.dump(out, open(sys.argv[2], 'w'), indent=1, ensure_ascii=False)
