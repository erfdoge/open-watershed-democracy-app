"""Stand in shapes, step 1 of 3: heights, land, closed lakes and rivers on one world grid.
Only used until the real HydroBASINS can be downloaded. Run by app/maps/standin.mjs."""
import os, sys, numpy as np
from PIL import Image
from osgeo import gdal, ogr
gdal.UseExceptions(); ogr.UseExceptions()
M = sys.argv[1]; Z = 5; N = 256 * 2 ** Z; E = 20037508.342789244
out = os.path.join(M, 'standin'); os.makedirs(out, exist_ok=True)
h = np.zeros((N, N), np.float32)
for x in range(2 ** Z):
    for y in range(2 ** Z):
        a = np.asarray(Image.open(f'{M}/heights/{Z}/{x}/{y}.png').convert('RGB'), np.float32)
        h[y * 256:(y + 1) * 256, x * 256:(x + 1) * 256] = a[..., 0] * 256 + a[..., 1] + a[..., 2] / 256 - 32768

def burn(files, where=None, touched=True):
    d = gdal.GetDriverByName('MEM').Create('', N, N, 1, gdal.GDT_Byte); d.SetGeoTransform((-E, 2 * E / N, 0, E, 0, -2 * E / N))
    sr = ogr.osr.SpatialReference(); sr.ImportFromEPSG(3857); d.SetProjection(sr.ExportToWkt())
    for f in files:
        v = gdal.VectorTranslate('', f'{M}/earth/{f}/{f}.shp', format='MEM', dstSRS='EPSG:3857', where=where, clipSrc=[-179.999, -84.9, 179.999, 84.9])
        gdal.RasterizeLayer(d, [1], v.GetLayer(), burn_values=[1], options=['ALL_TOUCHED=TRUE'] if touched else [])
    return d.ReadAsArray()

land = burn(['ne_10m_land', 'ne_10m_minor_islands'])
closed = ['Caspian Sea', 'Aral Sea', 'South Aral Sea', 'North Aral Sea', 'Great Salt Lake', 'Lake Balkhash', 'Lago Poopó', 'Lago Poopo', 'Lake Eyre', 'Lake Eyre North', 'Lake Eyre South', 'Lake Chad', 'Lake Turkana', 'Van Gölü', 'Lake Van', 'Orūmīyeh', 'Lake Urmia', 'Issyk Kul', 'Qinghai Hu', 'Dead Sea', 'Tuz Gölü', 'Lake Tuz', 'Laguna Mar Chiquita', 'Mar Chiquita', 'Etosha Pan', 'Sarygamysh Köli', 'Sarygamysh', 'Uvs Nuur', 'Hyargas', 'Pyramid Lake', 'Salton Sea', 'Lake Torrens', 'Lake Gairdner', 'Lake Frome', 'Lake Rukwa', 'Lake Natron', 'Lake Eyasi', 'Lake Helmand', 'Hamun', 'Lop Nur', 'Nam Co', 'Siling Co', 'Alakol', 'Lake Abaya', 'Chott el Djerid', 'Lake Mackay', 'Makgadikgadi']
q = ' OR '.join("name = '%s'" % c.replace("'", "''") for c in closed)
sink = burn(['ne_10m_lakes'], q)
ds = ogr.Open(f'{M}/earth/ne_10m_lakes/ne_10m_lakes.shp'); g = ds.GetLayer()
print('closed lakes found:', sorted({f['name'] for f in g if f['name'] in closed}))
# places people know are closed even though the lake is dry most of the time
def point(lon, lat): return int((1 - np.log(np.tan(np.pi / 4 + np.radians(lat) / 2)) / np.pi) / 2 * N), int((lon + 180) / 360 * N)
for lon, lat in [(90.3, 40.2), (-116.85, 36.25), (89.2, 42.65), (25.5, -20.7), (23.3, -20.0), (61.3, 30.9), (-67.0, -18.8), (43.0, 11.7), (14.2, 13.2), (137.3, -28.5), (-118.7, 38.7), (-112.5, 41.1), (103.7, 42.3), (59.0, 45.0), (74.0, 46.2), (57.5, 41.9), (100.2, 36.9), (45.5, 37.6), (50.5, 41.5)]:
    r, c = point(lon, lat); sink[r - 1:r + 2, c - 1:c + 2] = 1; land[r - 1:r + 2, c - 1:c + 2] = 1
river = burn(['ne_10m_rivers_lake_centerlines', 'ne_10m_rivers_europe', 'ne_10m_rivers_north_america', 'ne_10m_rivers_australia'], "featurecla NOT LIKE '%Canal%'")
north = np.arange(N)[:, None] ; lat = np.degrees(2 * np.arctan(np.exp(np.pi * (1 - 2 * (north + .5) / N))) - np.pi / 2)
land[(lat < -60).ravel()] = 0
# low ground where two great rivers nearly touch, or a canal joins them. On a coarse grid the water would cross; in truth it does not:
# Chicago, Akron, Fort Wayne and Portage (Great Lakes and Mississippi), Brest (Vistula and Dnieper)
for w, n2, e, s in [(-88.15, 42.35, -87.95, 41.35), (-81.75, 41.12, -81.25, 40.98), (-85.35, 41.25, -85.2, 40.85), (-89.52, 43.75, -89.38, 43.45), (24.2, 52.45, 24.5, 51.9), (-88.4, 41.6, -87.6, 41.45)]:
    r0, c0 = point(w, n2); r1, c1 = point(e, s); river[r0:r1 + 1, c0:c1 + 1] = 0; h[r0:r1 + 1, c0:c1 + 1] = np.maximum(h[r0:r1 + 1, c0:c1 + 1], 420)
np.clip(h, -500, 8900).astype('<f4').tofile(f'{out}/heights.bin')
(land | (sink << 1) | (river << 2)).astype(np.uint8).tofile(f'{out}/kinds.bin')
print('land', int((land > 0).sum()), 'rivers', int((river & land).sum()))
