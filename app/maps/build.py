"""The one script that turns HydroBASINS and HydroRIVERS into the app's watersheds. Run by app/maps/build.mjs.
   build.py MAPS_FOLDER real|standin
Rules:
  a main basin of 10,000 square kilometers or more is one watershed;
  smaller ones are grouped by the first five digits of PFAF_ID, small inland ones apart from coastal ones.
What the data itself gets wrong or leaves out, found by looking at the result:
  three pieces near Fiji carry an area that is up to 8,000 times too big, so every area is checked against its shape;
  some groups hold islands on two sides of an ocean, so a gap of more than 300 kilometers makes two watersheds;
  Hawaii, Mauritius, Tahiti, Samoa, the Azores and about 1,800 other islands are missing, so they come from Natural Earth."""
import sys, os, glob, json, re, time, unicodedata, collections, numpy as np, shapely
T0 = time.time()
def say(*a): print(f'{time.time() - T0:5.0f}s', *a, flush=True)
from shapely.strtree import STRtree
from scipy.spatial import cKDTree
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components
from osgeo import ogr
ogr.UseExceptions()
M, KIND = sys.argv[1], sys.argv[2]; OUT = f'{M}/out-{KIND}'; os.makedirs(OUT, exist_ok=True)
BIG = 10000
R = {'real': (sorted(glob.glob(f'{M}/hydro/hybas_*/hybas_*_lev08_v1c.shp')), glob.glob(f'{M}/hydro/rivers/**/HydroRIVERS_v10.shp', recursive=True)),
     'standin': ([f'{M}/standin/hybas/hybas_xx_lev08_v1c.shp'], [f'{M}/standin/rivers/HydroRIVERS_v10.shp'])}[KIND]
FINE = 0.0009 if KIND == 'real' else 0.02      # degrees: how much borders may be smoothed

def read(path, cols, where=None):
    ds = ogr.Open(path); l = ds.GetLayer(); l.SetAttributeFilter(where) if where else None
    rows, geo = [], []
    for f in l:
        g = f.GetGeometryRef()
        if g is None: continue
        rows.append([f.GetField(c) for c in cols]); geo.append(bytes(g.ExportToWkb()))
    return rows, shapely.from_wkb(geo)

# 1. every piece of land goes to its watershed
rows, geo = [], []
for p in R[0]:
    a, g = read(p, ['MAIN_BAS', 'SUB_AREA', 'UP_AREA', 'PFAF_ID', 'ENDO', 'HYBAS_ID']); rows += a; geo.append(g); say(os.path.basename(p), len(a))
geo = np.concatenate(geo); a = np.array(rows, float); main, sub, upa, pf, endo, own_id = a.T
def km2(g): return shapely.area(g) * 111.195 ** 2 * np.cos(np.radians(shapely.get_y(shapely.centroid(g))))
def globe(xy): x, y = np.radians(xy).T; return np.c_[np.cos(y) * np.cos(x), np.cos(y) * np.sin(x), np.sin(y)] * 6371
def apart(parts, km):
    "which parts belong together when a gap of more than so many kilometers divides them"
    if len(parts) < 2: return np.zeros(len(parts), int)
    xy, own = shapely.get_coordinates(parts, return_index=True); cell, of = np.unique(np.round(globe(xy) / 20), axis=0, return_inverse=True); of = of.ravel()      # squares of 20 kilometers, so a coast with thousands of islands stays quick
    pr = cKDTree(cell * 20).query_pairs(km, output_type='ndarray'); same = np.diff(own) == 0; a, b = np.r_[pr[:, 0], of[:-1][same]], np.r_[pr[:, 1], of[1:][same]]
    lab = connected_components(coo_matrix((np.ones(len(a)), (a, b)), shape=(len(cell), len(cell))), directed=False)[1][of[np.r_[0, np.where(~same)[0] + 1]]]; return np.unique(lab, return_inverse=True)[1].ravel()
true = km2(geo); wrong = (np.abs(sub - true) > 200) & ((sub > 1.25 * true) | (true > 1.25 * sub)) & (KIND == 'real'); sub = np.where(wrong, true, sub); say('areas that did not fit their shape:', int(wrong.sum()))
ids, inv = np.unique(main, return_inverse=True); total = np.bincount(inv, weights=sub)[inv]
# a basin is closed when its last piece is a sink. Rivers like the Nile hold small closed parts and still reach the sea
tail = own_id == main; tail |= not tail.any()                                # the stand in shapes have no such numbers
dry = np.bincount(inv, weights=tail & (endo > 0))[inv] > 0
key = [('B', int(m)) if t >= BIG else ('E' if d else 'C', int(str(int(p))[:5])) for m, t, d, p in zip(main, total, dry, pf)]
groups = collections.OrderedDict()
for i, k in enumerate(key): groups.setdefault(k, []).append(i)
say('watersheds', len(groups), 'big', sum(k[0] == 'B' for k in groups))
# 2. one shape each
shapes, info, slow = [], [], 0; neat = shapely.transform(geo, lambda c: np.round(c, 7))
for k, ix in groups.items():
    try: g = shapely.coverage_union_all(neat[ix])                          # neighbours share the same corners, so this only drops the lines between them
    except shapely.errors.GEOSException: slow += 1; g = shapely.union_all(shapely.make_valid(geo[ix]), grid_size=1e-7)
    name = f'{k[0]}{k[1]}'; ix = np.array(ix); part = shapely.get_parts(g); lab = apart(part, 300) if k[0] != 'B' else np.zeros(len(part), int)
    if lab.max(initial=0) == 0: shapes.append(g); info.append({'key': name, 'kind': k[0], 'area': float(sub[ix].sum()), 'ix': ix}); continue
    size = np.bincount(lab, weights=km2(part)); at = shapely.point_on_surface(neat[ix])
    for j, c in enumerate(np.argsort(-size)): h = shapely.multipolygons(part[lab == c]); shapes.append(h); info.append({'key': name + (f'-{j}' if j else ''), 'kind': k[0], 'area': float(size[c]), 'ix': ix[shapely.intersects(h, at)]})
shapes = np.array(shapes, object); say('one shape each, joined the slow way:', slow, 'watersheds now', len(shapes))
def E(name): return f'{M}/earth/{name}/{name}.shp'
if KIND == 'real':
    part, whose = shapely.get_parts(shapes, return_index=True); t = STRtree(part)
    land = np.concatenate([shapely.get_parts(shapely.make_valid(read(E(f), [])[1])) for f in ('ne_10m_land', 'ne_10m_minor_islands')]); land = shapely.get_parts(shapely.union_all([p for p in land if p.geom_type == 'Polygon' and p.bounds[1] > -60]))      # some islands stand in both files
    land = land[np.setdiff1d(np.arange(len(land)), t.query(land, 'intersects')[0])]; to, gap = t.query_nearest(land, return_distance=True, all_matches=False); near = gap < 0.25
    extra = collections.defaultdict(list)
    for q, p in zip(np.where(near)[0], to[1][near]): extra[whose[p]].append(land[q])           # a small island close to a watershed is part of it
    for w, l in extra.items(): shapes[w] = shapely.multipolygons([*shapely.get_parts(shapes[w]), *l])
    far = land[~near]; size = km2(far); lab = np.full(len(far), -1); big = np.where(size >= 1000)[0]; lab[big] = np.arange(len(big))       # a big island is a watershed of its own, small ones go with a big one or with each other
    c = [shapely.get_coordinates(p) for p in far]; own = np.repeat(np.arange(len(c)), [len(q) for q in c]); xy = globe(np.concatenate(c)); of = np.isin(own, big); kt = cKDTree(xy[of])
    for i in np.where(lab < 0)[0]:
        d, j = kt.query(xy[own == i]); j = j[d.argmin()]
        if d.min() < 100: lab[i] = lab[own[of][j]]
    rest = np.where(lab < 0)[0]; lab[rest] = len(big) + apart(far[rest], 100); new = []
    for c in np.unique(lab): h = far[lab == c]; b = shapely.point_on_surface(max(h, key=lambda p: p.area)); new.append(shapely.multipolygons(h)); info.append({'key': f'I{round(b.x * 10)}_{round(b.y * 10)}', 'kind': 'C', 'area': float(size[lab == c].sum()), 'ix': np.array([], int)})
    shapes = np.array([*shapes, *new], object); say('islands that were missing:', len(far), 'in', len(new), 'watersheds, and small ones next to a watershed:', int(near.sum()))
def polys(g): return shapely.multipolygons([p for p in shapely.get_parts(shapely.get_parts(shapely.make_valid(g))) if p.geom_type == 'Polygon' and p.area > 0]) if g.geom_type not in ('Polygon', 'MultiPolygon') else g
shapes = np.array([polys(g) for g in shapely.coverage_simplify(shapes, FINE)], object)
tree = STRtree(shapes); n = len(shapes); say('borders are smooth')

# 3. names, from Natural Earth
def clean(s):
    s = (s or '').split(';')[0].split('/')[0]; p = [q.strip() for q in s.split(',')]
    if len(p) == 2 and p[1] in ('Rio', 'Río', 'Lake', 'Oued', 'Wadi'): p = [p[1] + ' ' + p[0]]        # "Grande, Rio" is the Rio Grande
    return re.sub(r'\s+', ' ', FIX.get(p[0], p[0])).strip()
FIX = {'Syr Dar': 'Syr Darya', 'Syr': 'Syr Darya', 'Grande': 'Rio Grande', 'Amazonas': 'Amazon', 'Amu Dar': 'Amu Darya', 'Red of the South': 'Red'}
def ascii_key(s): return re.sub(r'[^a-z0-9]', '', unicodedata.normalize('NFKD', s).encode('ascii', 'ignore').decode().lower())
rv, rg = [], []
for f in ('ne_10m_rivers_lake_centerlines', 'ne_10m_rivers_europe', 'ne_10m_rivers_north_america', 'ne_10m_rivers_australia'):
    ds = ogr.Open(E(f)); d = ds.GetLayer().GetLayerDefn(); cols = [d.GetFieldDefn(i).GetName() for i in range(d.GetFieldCount())]
    A, G = read(E(f), ['name', 'name_en' if 'name_en' in cols else 'name', 'featurecla', 'scalerank'])
    for x, g in zip(A, G):
        nm = clean(x[1]) or clean(x[0])
        if nm and 'Canal' not in (x[2] or '') and 'Canal' not in nm and 'Aqueduct' not in nm: rv.append((nm, x[3] or 9)); rg.append(g)
ptree = STRtree(geo)                                                       # the small pieces know how much land drains through them
best = collections.defaultdict(lambda: collections.defaultdict(lambda: [0.0, 0.0, 99]))   # watershed, name: length where more than half of the land drains through it, whole length, rank
piece_of = np.empty(len(key), int)
for w, x in enumerate(info): piece_of[x['ix']] = w
pts, own = [], []
for i, g in enumerate(rg):
    L = shapely.length(g); m = max(2, int(L / 0.12)); d = np.linspace(0, 1, m); q = shapely.line_interpolate_point(shapely.line_merge(g), d, normalized=True) if g.geom_type != 'MultiLineString' or shapely.line_merge(g).geom_type == 'LineString' else np.concatenate([shapely.line_interpolate_point(s, np.linspace(0, 1, max(2, int(s.length / 0.12))), normalized=True) for s in shapely.get_parts(g)])
    pts.append(q); own += [i] * len(q)
pts = np.concatenate(pts); own = np.array(own); hit = ptree.query(pts, 'intersects'); lat = np.radians(shapely.get_y(pts)); seen = set()
for q, p in zip(*hit):
    if q in seen: continue
    seen.add(q); b = best[piece_of[p]][rv[own[q]][0]]; km = 0.12 * 111 * max(0.3, np.cos(lat[q])); b[0] += km * (upa[p] >= 0.55 * total[p]); b[1] += km; b[2] = min(b[2], rv[own[q]][1])
WATER = re.compile(r'\b(River|Creek|Rio|Río|Wadi|Oued|Brook|Bayou|Slough|Kill|Fork|Lake|Sea|Rivière|Fleuve|Darya|Shatt)\b', re.I)
TA, TG = read(E('ne_10m_populated_places'), ['NAME', 'POP_MAX', 'ADM0NAME', 'ADM1NAME', 'SCALERANK', 'NAMEASCII'])
# the biggest town, where a suburb that is listed with the people of its whole county does not win from the city people know
def town(t): return ((t[1] or 0) * 0.7 ** (t[4] or 0), clean(t[0]), t[2] or '', t[3] or '')
towns = collections.defaultdict(list); th = tree.query(TG, 'intersects'); placed = set()
for q, p in zip(*th):
    if q not in placed: placed.add(q); towns[p].append(town(TA[q]))
near = tree.query_nearest(TG[[i for i in range(len(TG)) if i not in placed]], max_distance=0.12) if len(placed) < len(TG) else [[], []]
left = [i for i in range(len(TG)) if i not in placed]
for q, p in zip(*near): towns[p].append(town(TA[left[q]]))
LA, LG = read(E('ne_10m_lakes'), ['name', 'name_en', 'scalerank', 'featurecla']); lakes = collections.defaultdict(list)
c = shapely.point_on_surface(LG)
for q, p in zip(*tree.query(c, 'intersects')):
    if 'Reservoir' not in (LA[q][3] or ''): nm = clean(LA[q][0]) if WATER.search(LA[q][0] or '') else clean(LA[q][1]) or clean(LA[q][0]); lakes[p].append((shapely.area(LG[q]), nm if not nm or WATER.search(nm) else 'Lake ' + nm))
def river(s): return s if WATER.search(s) else s + ' River'
cen = np.array([[p.x, p.y] for p in shapely.point_on_surface(shapes)]); ttree = STRtree(TG)
def side(w, t):
    dx, dy = cen[w][0] - TG[t].x, cen[w][1] - TG[t].y; return ('East' if dx > 0 else 'West') if abs(dx) * np.cos(np.radians(cen[w][1])) > abs(dy) else ('North' if dy > 0 else 'South')
WIDE = {'United States of America', 'Canada', 'Australia', 'Brazil', 'Russia', 'China', 'India'}      # their states say more than their name
def where(t): return [q for q in ((t[3], t[2]) if t[2] in WIDE else (t[2], t[3])) if q]
# watersheds whose best known name is not on their main river in the source. Richmond would have been in the Cowpasture River watershed
KNOWN = {'B4080050210': 'Tarim River', 'B2080073570': 'Tigris and Euphrates Rivers', 'B1080040190': 'Lake Chad', 'B4080033430': 'Ghaggar River', 'B2080085500': 'Karakum Basin', 'B1080040240': 'Etosha Basin', 'B7080049990': 'Pánuco River', 'B4080050250': 'Turgay River', 'B7080028670': 'Koksoak River', 'B7080041900': 'James River', 'B7080043160': 'Santee River', 'B7080044770': 'Kissimmee River', 'B2080033490': 'Glomma River', 'B2080033670': 'Drammen River', 'B2080009900': 'Vardar River', 'B2080027290': 'Lielupe River', 'B2080026740': 'Pregolya River', 'B2080003240': 'Susurluk River', 'B7080007000': 'Culiacán River', 'B7080046900': 'Lake Pontchartrain', 'B2080017480': 'Júcar River', 'B7080073650': 'Sevier River'}
def options(w):
    x = info[w]
    if x['key'] in KNOWN: yield KNOWN[x['key']]
    T = sorted(towns.get(w, []), reverse=True); inland = x['kind'] == 'E'; end = 'Basin' if inland else 'Coast'
    if x['kind'] == 'B':
        r = [(v[0], v[1], k) for k, v in best[w].items() if v[0] >= 40]
        shut = dry[x['ix'][0]]; lk = sorted(lakes.get(w, []), reverse=True)
        # the best known river among those that really carry the water here, and the longest of them
        if r: far = max(r)[0]; nm = river(min((best[w][k][2], -(a + 0.3 * b), k) for a, b, k in r if a >= 0.25 * far)[2]); yield nm; yield from (f'{q} {nm}' for t in T[:1] for q in where(t))
        if shut and lk and lk[0][0] > 0.02 and lk[0][1]: yield re.sub(r' (North|South)$', '', lk[0][1])
        if best[w] and not r and not shut: nm = river(max((v[0], v[1], k) for k, v in best[w].items())[2]); yield nm; yield from (f'{q} {nm}' for t in T[:1] for q in where(t))
        end = 'Basin'
    for t in T[:1]: yield f'{t[1]} {end}'
    for t in T[:1]: yield from (f'{q} {t[1]} {end}' for q in where(t))
    for t in T[1:4]: yield f'{T[0][1]} and {t[1]} {end}'
    d = shapely.distance(TG, shapely.points(*cen[w])); idx = np.argsort(d)[:12]
    for t in idx: yield f'{clean(TA[t][0])} {side(w, t)} {end}'
    for t in idx: yield f'Far {clean(TA[t][0])} {side(w, t)} {end}'
    for i in range(2, 99): yield f'{clean(TA[idx[0]][0])} {side(w, idx[0])} {end} {i}'
used = set()
for w in sorted(range(n), key=lambda w: (info[w]['kind'] != 'B', -info[w]['area'])):
    for nm in options(w):
        k = ascii_key(nm)
        if nm and len(k) > 3 and k not in used: used.add(k); info[w]['name'] = nm; break

say('names')
# 4. eight colors, never the same next to each other; the great rivers keep the colors of the design
COL = {'mint': 0, 'blue': 1, 'purple': 2, 'pink': 3, 'orange': 4, 'gold': 5, 'green': 6, 'sky': 7}
WANT = {'Mississippi River': 'purple', 'Amazon River': 'mint', 'Nile River': 'green', 'Congo River': 'blue', 'Danube River': 'sky', 'Paraná River': 'pink', 'Orinoco River': 'pink', 'Tocantins River': 'gold', 'São Francisco River': 'sky', 'Magdalena River': 'gold', 'Mackenzie River': 'gold', 'Nelson River': 'mint', 'Yukon River': 'purple', 'Columbia River': 'green', 'Colorado River': 'orange', 'Rio Grande': 'green', 'Saint Lawrence River': 'orange', 'St. Lawrence River': 'orange', 'Volga River': 'green', 'Dnieper River': 'orange', 'Don River': 'orange', 'Rhine River': 'orange', 'Vistula River': 'purple', 'Ob River': 'pink', 'Yenisei River': 'green', 'Yenisey River': 'green', 'Lena River': 'purple', 'Kolyma River': 'gold', 'Amur River': 'orange', 'Yellow River': 'orange', 'Yangtze River': 'sky', 'Xi River': 'orange', 'Mekong River': 'orange', 'Salween River': 'pink', 'Irrawaddy River': 'green', 'Ganges River': 'blue', 'Indus River': 'green', 'Godavari River': 'green', 'Krishna River': 'pink', 'Euphrates River': 'orange', 'Tigris River': 'orange', 'Niger River': 'orange', 'Volta River': 'blue', 'Senegal River': 'blue', 'Lake Chad': 'pink', 'Chari River': 'pink', 'Zambezi River': 'green', 'Orange River': 'sky', 'Limpopo River': 'pink', 'Okavango River': 'orange', 'Jubba River': 'blue', 'Murray River': 'gold', 'Murray-Darling River': 'gold', 'Darling River': 'gold', 'Amu Darya River': 'orange', 'Syr Darya River': 'sky', 'Tarim River': 'gold', 'Rhône River': 'purple', 'Rhone River': 'purple', 'Loire River': 'blue', 'Seine River': 'mint', 'Po River': 'orange'}
adj = [set() for _ in range(n)]; grown = shapely.buffer(shapely.simplify(shapes, 0.02), 0.06, quad_segs=1)
for p, q in zip(*STRtree(grown).query(grown, 'intersects')):
    if p != q: adj[p].add(q); adj[q].add(p)
color = np.full(n, -1)
# a watershed keeps its number and its color when the map is built again, on any computer: people live there. The file is saved in Git
NUMBERS = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'numbers.json') if KIND == 'real' else f'{OUT}/numbers.json'
kept = json.load(open(NUMBERS)) if os.path.exists(NUMBERS) else {}
for w in range(n):
    c0 = kept.get(info[w]['key'], [0, -1])[1]
    if c0 >= 0 and c0 not in {color[q] for q in adj[w]}: color[w] = c0
for w in sorted(range(n), key=lambda w: -info[w]['area']):
    if color[w] < 0 and info[w]['name'] in WANT:
        c0 = COL[WANT[info[w]['name']]]
        if c0 not in {color[q] for q in adj[w]}: color[w] = c0
todo = {w for w in range(n) if color[w] < 0}; clash = 0; load = np.bincount(color[color >= 0], minlength=8).astype(float)
while todo:
    w = max(todo, key=lambda w: (len({color[q] for q in adj[w]} - {-1}), len(adj[w]))); todo.remove(w); bad = collections.Counter(color[q] for q in adj[w] if color[q] >= 0)
    free = [c for c in range(8) if c not in bad]
    if not free: clash += 1; free = [min(range(8), key=lambda c: bad[c])]
    color[w] = min(free, key=lambda c: load[c]); load[color[w]] += 1
say('neighbours with the same color:', clash)

# 5. out it goes: shapes and rivers for the tiles, the lookup for the database
def feat(g, p, tip=None): return json.dumps({'type': 'Feature', 'properties': p, **({'tippecanoe': tip} if tip else {}), 'geometry': json.loads(shapely.to_geojson(g))}, separators=(',', ':'), ensure_ascii=False)
old = {k: v[0] for k, v in kept.items()}
nxt = max(old.values(), default=0) + 1
with open(f'{OUT}/watersheds.geojsonl', 'w') as F, open(f'{OUT}/watersheds.jsonl', 'w') as J:
    for w in range(n):
        x = info[w]; i = old.get(x['key'])
        if not i: i = nxt; nxt += 1; old[x['key']] = i
        x['id'] = i; b = shapely.bounds(shapes[w]); wide = b[2] - b[0] > 300 and x['kind'] != 'B'
        if wide: b = shapely.bounds(max(shapely.get_parts(shapes[w]), key=lambda p: p.area))
        F.write(feat(shapely.set_precision(shapes[w], 1e-5), {'i': i, 'c': int(color[w])}) + '\n')
        J.write(json.dumps({'id': i, 'key': x['key'], 'name': x['name'], 'color': int(color[w]), 'area': round(x['area']), 'box': [round(float(v), 3) for v in b], 'at': [round(float(v), 4) for v in cen[w]], 'geom': shapely.to_wkb(shapely.set_precision(shapes[w], 1e-5), hex=True)}, ensure_ascii=False) + '\n')
kept.update({info[w]['key']: [info[w]['id'], int(color[w])] for w in range(n)})
open(NUMBERS, 'w').write('{\n' + ',\n'.join(f'{json.dumps(k)}: [{v[0]}, {v[1]}]' for k, v in sorted(kept.items(), key=lambda x: x[1][0])) + '\n}\n')
say('shapes are saved'); least = 60 if KIND == 'real' else 0; total = 0; small = STRtree(neat); whose = np.full(len(neat), -1)      # asking the many small pieces is much faster than asking the big watersheds
for w in range(n): whose[info[w]['ix']] = w
with open(f'{OUT}/rivers.geojsonl', 'w') as F:
    for p in R[1]:
        ds = ogr.Open(p); l = ds.GetLayer(); l.SetAttributeFilter(f'UPLAND_SKM >= {least}'); buf = []
        def flush():
            global total
            if not buf: return
            g = shapely.from_wkb([b[1] for b in buf]); mid = shapely.line_interpolate_point(g, .5, normalized=True); own = np.full(len(g), -1); q = small.query(mid, 'intersects'); own[q[0]] = whose[q[1]]; miss = np.where(own < 0)[0]
            if len(miss): r = tree.query_nearest(mid[miss], max_distance=0.3, all_matches=False); own[miss[r[0]]] = r[1]
            for (u, _), line, o in zip(buf, shapely.to_geojson(shapely.transform(g, lambda c: np.round(c, 5))), own):
                if o < 0: continue
                # a river shows from the zoom where it is worth a line
                z = 0 if u >= 90000 else 1 if u >= 28000 else 2 if u >= 9000 else 3 if u >= 3500 else 4 if u >= 1500 else 5 if u >= 700 else 6 if u >= 350 else 7 if u >= 200 else 8 if u >= 120 else 9
                F.write(f'{{"type":"Feature","properties":{{"c":{color[o]},"u":{int(u)}}},"tippecanoe":{{"minzoom":{z}}},"geometry":{line}}}\n'); total += 1
            buf.clear(); say('rivers so far', total)
        for f in l:
            buf.append((f.GetField('UPLAND_SKM') or 0, bytes(f.GetGeometryRef().ExportToWkb())))
            if len(buf) >= 200000: flush()
        flush()
say('rivers', total)
with open(f'{OUT}/towns.geojsonl', 'w') as F:
    for x, g in zip(TA, TG): F.write(feat(g, {'name': clean(x[0]), 'rank': x[4]}, {'minzoom': max(3, min(9, int(x[4]) + 1))}) + '\n')
with open(f'{OUT}/lakes.geojsonl', 'w') as F:
    for x, g in zip(LA, LG):
        r = int(9 if x[2] is None else x[2]); F.write(feat(shapely.make_valid(g), {'r': r}, {'minzoom': 0 if r <= 1 else min(7, r)}) + '\n')
cur = json.load(open(f'{M}/currency.json')); CA, CG = read(E('ne_50m_admin_0_countries'), ['ISO_A2_EH', 'NAME'])
with open(f'{OUT}/countries.jsonl', 'w') as F:
    for x, g in zip(CA, CG): F.write(json.dumps({'code': x[0], 'currency': cur.get(x[0], 'USD'), 'geom': shapely.to_wkb(shapely.set_precision(shapely.make_valid(g), 1e-4), hex=True)}) + '\n')
