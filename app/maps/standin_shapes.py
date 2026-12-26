"""Stand in shapes, step 3 of 3: writes the result with the same columns as HydroBASINS level 8 and HydroRIVERS."""
import os, sys, numpy as np
from osgeo import gdal, ogr, osr
gdal.UseExceptions(); ogr.UseExceptions()
M = sys.argv[1]; N = 8192; E = 20037508.342789244; D = f'{M}/standin'
basin = np.fromfile(f'{D}/basin.bin', '<i4').reshape(N, N); to = np.fromfile(f'{D}/to.bin', '<i4'); up = np.fromfile(f'{D}/up.bin', '<f4')
kind = np.fromfile(f'{D}/kinds.bin', np.uint8).reshape(N, N)
rows = np.arange(N); lat = np.degrees(2 * np.arctan(np.exp(np.pi * (1 - 2 * (rows + .5) / N))) - np.pi / 2); area = (40075.017 / N * np.cos(np.radians(lat))) ** 2
flat = basin.ravel(); ids, inv = np.unique(flat, return_inverse=True)
size = np.bincount(inv, weights=np.repeat(area, N))
closed = np.zeros(len(ids), bool)
o = ids[1:] - 1; closed[1:] = (kind.ravel()[o] & 2 > 0)
# a sink that is not at the sea is closed too
def coastal(i):
    r, c = divmod(int(i), N)
    return (kind[max(0, r - 1):r + 2, max(0, c - 1):c + 2] & 1 == 0).any()
closed[1:] |= ~np.array([coastal(i) for i in o])
big = size >= 10000
print('basins', len(ids) - 1, 'big', int(big[1:].sum()), 'closed', int(closed[1:].sum()))
# pieces, like the real level 8: a basin cut by a grid of about 100 km. Small basins share a five digit code with
# their neighbours on the same stretch of coast.
G = 24; gr, gc = np.meshgrid(rows // G, rows // G, indexing='ij'); cell = (gr * (N // G + 1) + gc).ravel()
P = 48; pf = (np.meshgrid(rows // P, rows // P, indexing='ij')); pf = (pf[0] * (N // P + 1) + pf[1]).ravel()
o_r, o_c = np.divmod(np.maximum(ids - 1, 0), N); home = (o_r // P) * (N // P + 1) + o_c // P    # a small basin's code comes from where it ends
key = inv.astype(np.int64) * 200000 + cell; key[flat == 0] = -1
pk, pinv = np.unique(key, return_inverse=True); lab = pinv.reshape(N, N).astype(np.int32)
ref = osr.SpatialReference(); ref.ImportFromEPSG(3857); ref.SetAxisMappingStrategy(osr.OAMS_TRADITIONAL_GIS_ORDER); ll = osr.SpatialReference(); ll.ImportFromEPSG(4326); ll.SetAxisMappingStrategy(osr.OAMS_TRADITIONAL_GIS_ORDER); tr = osr.CoordinateTransformation(ref, ll)
ras = gdal.GetDriverByName('MEM').Create('', N, N, 1, gdal.GDT_Int32); gt = (-E, 2 * E / N, 0, E, 0, -2 * E / N); ras.SetGeoTransform(gt); ras.SetProjection(ref.ExportToWkt()); ras.GetRasterBand(1).WriteArray(lab)
msk = gdal.GetDriverByName('MEM').Create('', N, N, 1, gdal.GDT_Byte); msk.GetRasterBand(1).WriteArray((basin > 0).astype(np.uint8))
mem = ogr.GetDriverByName('MEM').CreateDataSource('m'); ml = mem.CreateLayer('m', ref, ogr.wkbPolygon); ml.CreateField(ogr.FieldDefn('k', ogr.OFTInteger))
gdal.Polygonize(ras.GetRasterBand(1), msk.GetRasterBand(1), ml, 0, ['8CONNECTED=8'])
print('pieces', ml.GetFeatureCount())
upmax = np.zeros(len(pk)); np.maximum.at(upmax, pinv, up)
psize = np.bincount(pinv, weights=np.repeat(area, N))
drv = ogr.GetDriverByName('ESRI Shapefile'); os.makedirs(f'{D}/hybas', exist_ok=True); p = f'{D}/hybas/hybas_xx_lev08_v1c.shp'
if os.path.exists(p): drv.DeleteDataSource(p)
ds = drv.CreateDataSource(p); L = ds.CreateLayer('hybas_xx_lev08_v1c', ll, ogr.wkbMultiPolygon)
for n, t in [('HYBAS_ID', ogr.OFTInteger64), ('NEXT_DOWN', ogr.OFTInteger64), ('MAIN_BAS', ogr.OFTInteger64), ('SUB_AREA', ogr.OFTReal), ('UP_AREA', ogr.OFTReal), ('PFAF_ID', ogr.OFTInteger64), ('ENDO', ogr.OFTInteger), ('COAST', ogr.OFTInteger)]: L.CreateField(ogr.FieldDefn(n, t))
shapes = {}
for f in ml: shapes.setdefault(f.GetField(0), []).append(f.GetGeometryRef().Clone())
L.StartTransaction() if L.TestCapability(ogr.OLCTransactions) else None
for k, gs in shapes.items():
    b = int(pk[k] // 200000); g = ogr.Geometry(ogr.wkbMultiPolygon)
    for q in gs: g.AddGeometry(q)
    g.Transform(tr); f = ogr.Feature(L.GetLayerDefn())
    f['HYBAS_ID'] = 8000000000 + k; f['NEXT_DOWN'] = 0; f['MAIN_BAS'] = 7000000000 + b; f['SUB_AREA'] = float(psize[k]); f['UP_AREA'] = float(upmax[k])
    f['PFAF_ID'] = (10000 + int(home[b]) % 90000) * 1000 + k % 1000; f['ENDO'] = 2 if closed[b] else 0; f['COAST'] = 0 if closed[b] or big[b] else 1
    f.SetGeometry(g); L.CreateFeature(f)
ds = None
# rivers: every cell that drains 1,500 km2 or more, joined into lines from fork to fork
p = f'{D}/rivers/HydroRIVERS_v10.shp'; os.makedirs(f'{D}/rivers', exist_ok=True)
if os.path.exists(p): drv.DeleteDataSource(p)
ds = drv.CreateDataSource(p); L = ds.CreateLayer('HydroRIVERS_v10', ll, ogr.wkbLineString)
for n, t in [('HYRIV_ID', ogr.OFTInteger64), ('MAIN_BAS', ogr.OFTInteger64), ('LENGTH_KM', ogr.OFTReal), ('UPLAND_SKM', ogr.OFTReal), ('ORD_STRA', ogr.OFTInteger), ('DIS_AV_CMS', ogr.OFTReal), ('HYBAS_L12', ogr.OFTInteger64)]: L.CreateField(ogr.FieldDefn(n, t))
wet = np.where((up >= 1500) & (flat > 0))[0]; ws = np.zeros(N * N, bool); ws[wet] = True
kids = np.zeros(N * N, np.int32); t2 = to[wet]; ok = t2 >= 0; np.add.at(kids, t2[ok], 1)
heads = wet[kids[wet] != 1]
def xy(i): r, c = divmod(int(i), N); return (-E + (c + .5) * 2 * E / N, E - (r + .5) * 2 * E / N)
n = 0
for s in heads:
    pts = [s]; i = s; 
    while to[i] >= 0:
        i = to[i]; pts.append(i)
        if kids[i] != 1: break
    if len(pts) < 2: continue
    q = np.array([xy(i) for i in pts])
    for _ in range(2):                                              # corners become curves
        a = q[:-1] * .75 + q[1:] * .25; b2 = q[:-1] * .25 + q[1:] * .75; q = np.vstack([q[:1], np.stack([a, b2], 1).reshape(-1, 2), q[-1:]])
    g = ogr.Geometry(ogr.wkbLineString)
    for x, y in q: g.AddPoint_2D(float(x), float(y))
    g = g.Simplify(900); g.Transform(tr); f = ogr.Feature(L.GetLayerDefn()); big_up = float(up[pts[-2]]); b = int(inv[s])
    f['HYRIV_ID'] = n + 1; f['MAIN_BAS'] = 7000000000 + b; f['UPLAND_SKM'] = big_up; f['ORD_STRA'] = int(min(9, max(2, np.log2(big_up / 750)))) ; f['DIS_AV_CMS'] = big_up / 100; f['HYBAS_L12'] = 8000000000 + int(pinv[pts[0]])
    f.SetGeometry(g); L.CreateFeature(f); n += 1
ds = None; print('river lines', n)
