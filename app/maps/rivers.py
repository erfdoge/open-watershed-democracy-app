"""Joins the small pieces of each river into long lines and takes out the stair steps of the source, which works in squares of 500 meters. So rivers look like rivers, and the world opens fast on a weak signal. Run by app/maps/build.mjs."""
import sys, re, bisect, collections, numpy as np, shapely
OUT = sys.argv[1]; P = re.compile(r'"c":(\d+),"u":(\d+)\}'); G = collections.defaultdict(list)
# how much land in square kilometers a river must drain, and the zoom from where it shows
EDGES = [0, 120, 200, 350, 700, 1200, 2500, 6000, 20000, 60000, 200000, 700000, 2000000]; FAR = [None, None, None, 4, 3, 2, 1, 0, 0, 0, 0, 0, 0]; NEAR = [9, 8, 7, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6]
SIZE = [80, 155, 265, 495, 915, 1730, 3870, 10950, 34600, 109500, 374000, 1183000, 4000000]
def round_off(lines):
    "cuts every corner twice, and never moves the ends, so rivers still meet"
    lines = shapely.simplify(lines, 0.003, preserve_topology=False)
    for _ in range(2):
        xy, own = shapely.get_coordinates(lines, return_index=True); s = np.where(own[:-1] == own[1:])[0]; a, b, o = xy[s], xy[s + 1], own[s]
        new = np.stack([.75 * a + .25 * b, .25 * a + .75 * b], 1); first, last = np.r_[True, o[1:] != o[:-1]], np.r_[o[1:] != o[:-1], True]; new[first, 0] = a[first]; new[last, 1] = b[last]
        lines = shapely.linestrings(new.reshape(-1, 2), indices=np.unique(np.repeat(o, 2), return_inverse=True)[1])
    return lines
for line in open(f'{OUT}/rivers.geojsonl'):
    m = P.search(line, 0, 90); G[int(m[1]), bisect.bisect_right(EDGES, int(m[2])) - 1].append(line[line.index('"geometry":') + 11:-2])
n = 0
with open(f'{OUT}/rivers-far.geojsonl', 'w') as F, open(f'{OUT}/rivers-near.geojsonl', 'w') as N:
    for c, k in sorted(G):
        g = shapely.get_parts(shapely.line_merge(shapely.multilinestrings(shapely.get_parts(shapely.from_geojson(G.pop((c, k))))))); g = round_off(g[shapely.length(g) > 0]); n += len(g)
        for f, zoom in ((F, FAR[k]), (N, NEAR[k])):
            if zoom is not None: f.writelines(f'{{"type":"Feature","properties":{{"c":{c},"u":{SIZE[k]}}},"tippecanoe":{{"minzoom":{zoom}}},"geometry":{j}}}\n' for j in shapely.to_geojson(shapely.transform(g, lambda x: np.round(x, 5))))
print('   rivers joined into', n, 'lines', flush=True)
