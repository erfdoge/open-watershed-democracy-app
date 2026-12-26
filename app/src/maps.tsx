// Every map in the app is this one piece: a real topographic map in our colors, with our own watersheds and rivers.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Map as Globe, Marker, addProtocol, setWorkerUrl, type StyleSpecification, type LngLatBounds } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import contour from 'maplibre-contour';
import Supercluster from 'supercluster';
import { W } from './words';
import { Icon, open_, picture, toast, Btn } from './mapbits';
import type { ChartProps, Pin, View, Square } from './chart';
import { refreshMe } from './store';
declare const __LOCAL__: boolean, __MAP_WORKER__: string, __CONTOUR_WORKER__: string;
setWorkerUrl(__MAP_WORKER__); contour.workerUrl = __CONTOUR_WORKER__;
const COLORS = ['#38d6c4', '#4c98ff', '#9a84ff', '#e070d6', '#ff8466', '#f4c45a', '#7ed86a', '#47c8ee'], own = location.origin, col: any = ['match', ['get', 'c'], ...COLORS.flatMap((c, i) => [i, c]), COLORS[0]];
const heights = new contour.DemSource({ url: `${own}/map/t/{z}/{x}/{y}`, encoding: 'terrarium', maxzoom: 13, worker: true, cacheSize: 80, timeoutMs: 12000 }); heights.setupMaplibre({ addProtocol } as any);
const z = (...a: any[]): any => ['interpolate', ['linear'], ['zoom'], ...a];

const FADE = z(9.6, 0.95, 10.4, 0), GLOW = z(6, 0, 8, 0.14, 9.6, 0.14, 10.4, 0);

// One style. Far away: every watershed in its own color. Close by: hills, contour lines and mint rivers. Never a country border.
const style: StyleSpecification = {
  version: 8, name: 'Watersheds', projection: { type: 'mercator' }, transition: { duration: 200, delay: 0 },
  sources: {
    w: { type: 'vector', tiles: [`${own}/map/w/{z}/{x}/{y}`], minzoom: 0, maxzoom: 9 }, r: { type: 'vector', tiles: [`${own}/map/w/{z}/{x}/{y}`], minzoom: 0, maxzoom: 11 },
    dem: { type: 'raster-dem', tiles: [heights.sharedDemProtocolUrl], encoding: 'terrarium', tileSize: 256, maxzoom: 13 },
    lines: { type: 'vector', tiles: [heights.contourProtocolUrl({ thresholds: { 7: [500, 2500], 8: [200, 1000], 9: [100, 500], 10: [80, 400], 11: [40, 200], 12: [20, 100], 13: [20, 100], 14: [10, 50] }, elevationKey: 'h', levelKey: 'l', contourLayer: 'lines', overzoom: 1 })], minzoom: 7, maxzoom: 14 },
    b: { type: 'vector', tiles: [`${own}/map/b/{z}/{x}/{y}`], minzoom: 0, maxzoom: 14 },
  },
  layers: [
    { id: 'sea', type: 'background', paint: { 'background-color': '#0A1218' } },
    { id: 'ground', type: 'fill', source: 'w', 'source-layer': 'land', paint: { 'fill-color': '#14262E', 'fill-antialias': false, 'fill-opacity': z(5, 0, 7.5, 1) } },
    { id: 'height', type: 'color-relief', source: 'dem', minzoom: 5, paint: { 'color-relief-color': ['interpolate', ['linear'], ['elevation'], -20, 'rgba(10,18,24,0)', 2, '#10212A', 300, '#142A33', 900, '#1A3640', 1700, '#21454F', 2700, '#2B5963', 4500, '#3A6E77'], 'color-relief-opacity': z(5, 0, 7.5, 0.95) } as any },
    { id: 'hills', type: 'hillshade', source: 'dem', minzoom: 5, paint: { 'hillshade-exaggeration': z(5, 0, 7, 0.42, 12, 0.3), 'hillshade-shadow-color': '#050B0F', 'hillshade-highlight-color': '#3E737A', 'hillshade-accent-color': '#0C1A20', 'hillshade-illumination-direction': 315 } },
    { id: 'land', type: 'fill', source: 'w', 'source-layer': 'land', maxzoom: 8.5, paint: { 'fill-color': col, 'fill-opacity': z(0, 0.36, 4.5, 0.34, 6.5, 0.16, 8.4, 0), 'fill-antialias': false } },
    { id: 'edge', type: 'line', source: 'w', 'source-layer': 'land', minzoom: 5, paint: { 'line-color': '#9EE1D8', 'line-width': 0.7, 'line-opacity': z(5, 0, 7, 0.16, 11, 0.1) } },
    { id: 'contours', type: 'line', source: 'lines', 'source-layer': 'lines', minzoom: 7, paint: { 'line-color': ['match', ['get', 'l'], 1, '#4C7A7E', '#355C62'], 'line-width': ['match', ['get', 'l'], 1, 1.1, 0.7], 'line-opacity': z(7, 0, 8.5, 0.5, 11, 0.75) } },
    // close by, the true rivers of the street map take over from our own, which are drawn for the far view
    { id: 'streams', type: 'line', source: 'b', 'source-layer': 'waterway', minzoom: 9, filter: ['!=', ['get', 'brunnel'], 'tunnel'], layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#8FD8CC', 'line-width': z(10, ['match', ['get', 'class'], 'river', 1.3, 0.5], 14, ['match', ['get', 'class'], 'river', 3.2, 1.5]), 'line-opacity': z(9.5, 0, 10.3, 0.9) } },
    { id: 'water', type: 'fill', source: 'b', 'source-layer': 'water', minzoom: 9, filter: ['==', ['get', 'class'], 'river'], paint: { 'fill-color': '#306F6B', 'fill-opacity': z(9.4, 0, 10.2, 1) } },
    { id: 'roads', type: 'line', source: 'b', 'source-layer': 'transportation', minzoom: 9, filter: ['match', ['get', 'class'], ['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'minor'], true, false], paint: { 'line-color': '#5A6F73', 'line-width': z(9, 0.4, 14, 1.4), 'line-opacity': z(9, 0, 11, 0.35, 14, 0.6) } },
    { id: 'glow', type: 'line', source: 'r', 'source-layer': 'rivers', minzoom: 6, layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#9EE1D8', 'line-blur': 5, 'line-width': ['interpolate', ['linear'], ['zoom'], 6, ['interpolate', ['linear'], ['ln', ['max', ['get', 'u'], 1]], 4, 0.6, 14, 6], 12, ['interpolate', ['linear'], ['ln', ['max', ['get', 'u'], 1]], 4, 4, 14, 15]], 'line-opacity': GLOW } },
    { id: 'rivers', type: 'line', source: 'r', 'source-layer': 'rivers', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': z(5.2, col, 7.2, '#8FD8CC'), 'line-opacity': FADE, 'line-width': ['interpolate', ['exponential', 1.35], ['zoom'], 0, ['interpolate', ['linear'], ['ln', ['max', ['get', 'u'], 1]], 8, 0.4, 15.5, 1.5], 4, ['interpolate', ['linear'], ['ln', ['max', ['get', 'u'], 1]], 6, 0.5, 15.5, 2.8], 8, ['interpolate', ['linear'], ['ln', ['max', ['get', 'u'], 1]], 4, 0.7, 14, 4], 12, ['interpolate', ['linear'], ['ln', ['max', ['get', 'u'], 1]], 3, 1.4, 14, 7]] } },
    // lakes lie on top of the rivers, so no river line runs through a lake
    { id: 'lakes', type: 'fill', source: 'w', 'source-layer': 'lakes', maxzoom: 9, paint: { 'fill-color': '#0A1218', 'fill-antialias': false, 'fill-opacity': z(8, 1, 9, 0) } },
    { id: 'lakes-near', type: 'fill', source: 'b', 'source-layer': 'water', minzoom: 7, filter: ['match', ['get', 'class'], ['ocean', 'river', 'swimming_pool'], false, true], paint: { 'fill-color': '#0B1A21', 'fill-outline-color': z(8, 'rgba(94,158,155,.2)', 12, 'rgba(94,158,155,.8)') } },
    { id: 'towns', type: 'symbol', source: 'w', 'source-layer': 'towns', minzoom: 4.5, maxzoom: 9.5, layout: { 'text-field': ['get', 'name'], 'text-font': ['Manrope'], 'text-size': z(5, 10.5, 9, 12.5), 'symbol-sort-key': ['get', 'rank'], 'text-padding': 16, 'text-max-width': 8 }, paint: { 'text-color': '#B4C3C6', 'text-halo-color': 'rgba(10,18,24,.85)', 'text-halo-width': 1.2, 'text-opacity': z(4.5, 0, 5.5, 0.75) } },
    { id: 'places', type: 'symbol', source: 'b', 'source-layer': 'place', minzoom: 9.5, filter: ['match', ['get', 'class'], ['city', 'town', 'village', 'suburb', 'hamlet'], true, false], layout: { 'text-field': ['coalesce', ['get', 'name:latin'], ['get', 'name']], 'text-font': ['Manrope'], 'text-size': 12.5, 'symbol-sort-key': ['coalesce', ['get', 'rank'], 20], 'text-padding': 18, 'text-max-width': 8 }, paint: { 'text-color': '#B4C3C6', 'text-halo-color': 'rgba(10,18,24,.85)', 'text-halo-width': 1.2, 'text-opacity': 0.8 } },
  ],
} as any;

// the same map with one watershed lit up
const litUp = (id: number): StyleSpecification => { const one = { source: 'w', 'source-layer': 'land', filter: ['==', ['get', 'i'], id] }, at = style.layers.findIndex((l) => l.id === 'towns'); return { ...style, layers: [...style.layers.slice(0, at), { id: 'lit', type: 'fill', ...one, paint: { 'fill-color': '#9EE1D8', 'fill-opacity': 0.14 } }, { id: 'litline', type: 'line', ...one, layout: { 'line-join': 'round' }, paint: { 'line-color': '#9EE1D8', 'line-width': z(0, 1, 6, 2.4) } }, ...style.layers.slice(at)] as any }; };

// ---- the whole map squares the phone asks for, never where it is or what is in the middle
const tx = (lng: number, n: number) => Math.floor(((lng + 180) / 360) * n), ty = (lat: number, n: number) => { const r = (Math.max(-85, Math.min(85, lat)) * Math.PI) / 180; return Math.floor(((1 - Math.asinh(Math.tan(r)) / Math.PI) / 2) * n); };
export function squares(b: { w: number; s: number; e: number; n: number }, zoom: number): Square[] {
  for (let q = Math.max(0, Math.min(9, Math.floor(zoom))); q >= 0; q--) { const n = 2 ** q, a = tx(b.w, n), c = Math.min(tx(b.e, n), a + n - 1), t = Math.max(0, ty(b.n, n)), d = Math.min(n - 1, ty(b.s, n)); if (q && (c - a + 1) * (d - t + 1) > 6) continue; const out: Square[] = []; for (let x = a; x <= c; x++) for (let y = t; y <= d; y++) out.push({ z: q, x: ((x % n) + n) % n, y }); return out; } return [{ z: 0, x: 0, y: 0 }];
}
const view = (m: Globe): View => { const b: LngLatBounds = m.getBounds(), c = m.getCenter(), q = m.getZoom(), box = { w: b.getWest(), s: b.getSouth(), e: b.getEast(), n: b.getNorth() }; return { box, at: [((c.lng + 540) % 360) - 180, c.lat], zoom: q, squares: squares(box, q) }; };
const ring = ([lng, lat]: [number, number], km: number) => ({ type: 'Feature' as const, properties: {}, geometry: { type: 'Polygon' as const, coordinates: [Array.from({ length: 65 }, (_, i) => { const a = (i / 64) * 2 * Math.PI; return [lng + ((km / 111.32) * Math.cos(a)) / Math.cos((lat * Math.PI) / 180), lat + (km / 110.57) * Math.sin(a)]; })] } });

// ---- the marks on the map, drawn once and only moved after that
const STAR = 'M12 2.5l2.9 6.1 6.6.9-4.8 4.6 1.2 6.600L12 17.500l-5.900 3.200 1.200-6.600L2.500 9.500l6.600-.9z';
const svg = (w: number, h: number, box: string, d: string, sw: number) => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), p = document.createElementNS('http://www.w3.org/2000/svg', 'path'); s.setAttribute('width', String(w)); s.setAttribute('height', String(h)); s.setAttribute('viewBox', box); p.setAttribute('d', d); p.setAttribute('fill', '#152128'); p.setAttribute('stroke', '#E3C383'); p.setAttribute('stroke-width', String(sw)); p.setAttribute('stroke-linejoin', 'round'); s.append(p); return s; };
const img = (e: string, s: number) => { const i = document.createElement('img'); i.src = picture(e) || picture('🌊'); i.width = i.height = s; i.alt = ''; i.draggable = false; i.className = 'emo'; return i; };
function draw(p: Pin, on: boolean) {
  const b = document.createElement('button'); b.type = 'button'; b.className = `mk ${p.k}${on ? ' on' : ''}${p.mine ? ' my' : ''}`; b.setAttribute('aria-label', p.label + (p.cost ? ', ' + p.cost : '')); if (on) b.setAttribute('aria-pressed', 'true');
  if (p.k === 't') b.append(img(p.e || '🌊', 24)); if (p.k === 's') b.append(svg(52, 58, '0 0 52 58', 'M3 5h46v26c0 14-11 21-23 25C14 52 3 45 3 31z', 2), img(p.e || '🌊', 27)); if (p.k === 'g') b.append(svg(52, 52, '0 0 24 24', STAR, 1.5));
  if (p.k === 'i') { const q = document.createElement('span'), c = document.createElement('span'); q.className = 'q'; c.className = 'c cut'; q.append(img(p.e || '🌊', 25)); c.textContent = p.cost || ''; b.append(q, c); } return b;
}
function drawMany(n: number, sq: boolean) { const b = document.createElement('button'); b.type = 'button'; b.className = 'mk n' + (sq ? ' sq' : ''); b.textContent = n > 999 ? Math.floor(n / 1000) + 'k' : String(n); b.setAttribute('aria-label', W.map.zoom(n)); return b; }

export default function Chart(p: ChartProps) {
  const el = useRef<HTMLDivElement>(null), map = useRef<Globe | null>(null), P = useRef(p), marks = useRef(new Map<string, { m: Marker; sig: string }>()), index = useRef<Supercluster | null>(null), dot = useRef<Marker | null>(null), pick = useRef<Marker | null>(null), [bad, fail] = useState(false), [lift, raise] = useState(false), [seeking, seek] = useState(false); P.current = p;
  const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  useLayoutEffect(() => {
    let m: Globe; const s = p.start, box = s.box;
    try { m = new Globe({ container: el.current!, style: p.lit ? litUp(p.lit) : style, attributionControl: false, minZoom: -0.6, maxZoom: 15, dragRotate: false, pitchWithRotate: false, touchPitch: false, maxPitch: 0, renderWorldCopies: true, fadeDuration: 150, interactive: !p.still, cancelPendingTileRequestsWhileZooming: true, pixelRatio: Math.min(devicePixelRatio, 2), localIdeographFontFamily: 'sans-serif', ...(box ? { bounds: [[box[0], box[1]], [box[2], box[3]]] as any, fitBoundsOptions: { padding: p.still ? 10 : 34, maxZoom: 10.5 } } : { center: s.at || [0, 20], zoom: s.zoom ?? 1 }) } as any); } catch { fail(true); return; }
    map.current = m; m.touchZoomRotate.disableRotation(); m.keyboard.disableRotation(); m.getCanvas().setAttribute('aria-label', W.map.topo); if (p.still) m.getCanvas().tabIndex = -1;
    let asked = 0; m.on('error', (e: any) => { if (__LOCAL__) console.warn('map', e?.error?.message || e); if ([401, 403].includes(e?.error?.status) && Date.now() - asked > 60000) { asked = Date.now(); void refreshMe().then(() => { for (const id of ['w', 'r', 'b']) (m.getSource(id) as any)?.setTiles?.((m.getSource(id) as any).tiles); }, () => {}); } });
    // where the street map has no rivers, or cannot load, ours stay
    let fade = true; m.on('idle', () => { const f = m.getZoom() < 10 || !m.getLayer('streams') || m.querySourceFeatures('b', { sourceLayer: 'waterway' }).length > 0; if (f !== fade) { fade = f; m.setPaintProperty('rivers', 'line-opacity', f ? FADE : 0.95); m.setPaintProperty('glow', 'line-opacity', f ? GLOW : z(6, 0, 8, 0.14)); } });
    m.on('movestart', () => raise(true)); m.on('moveend', (e: any) => { raise(false); place(); const v = view(m); P.current.onView?.(v); if (P.current.onChoose && !e.fit) { if (ready) P.current.onChoose(v.at); else early = true; } }); let step = -9; m.on('zoom', () => { const q = Math.round(m.getZoom()); if (q !== step) { step = q; place(); } }); let ready = false, early = false; m.on('load', () => { ready = true; drawRing(); place(); P.current.onView?.(view(m)); if (P.current.onChoose && (P.current.chosen || early)) P.current.onChoose(view(m).at); });
    m.on('click', (e) => { if (P.current.onChoose) m.easeTo({ center: e.lngLat, duration: calm() ? 0 : 350 }); else P.current.onNothing?.(); });
    const size = new ResizeObserver(() => m.resize({ fit: true }));     // the map fitting its box is not someone choosing a spot
    size.observe(el.current!); return () => { size.disconnect(); marks.current.clear(); m.remove(); map.current = null; };
  }, []);
  // a new starting place, or somewhere to go
  useEffect(() => { const m = map.current, s = p.start; if (!m || !p.startKey) return; if (first.current) { first.current = false; return; } s.box ? m.fitBounds([[s.box[0], s.box[1]], [s.box[2], s.box[3]]], { padding: 34, maxZoom: 10.5, duration: 0 }) : m.jumpTo({ center: s.at || [0, 20], zoom: s.zoom ?? 1 }); }, [p.startKey]); const first = useRef(true);
  useEffect(() => { const m = map.current, t = p.to, duration = calm() ? 0 : t?.slow ? 2600 : 700; if (!m || !t) return; t.box ? m.fitBounds([[t.box[0], t.box[1]], [t.box[2], t.box[3]]], { padding: 34, maxZoom: 10.5, duration }) : m.easeTo({ center: t.at, zoom: t.zoom ?? Math.max(m.getZoom(), 9), duration }); }, [p.to]);

  function drawRing() { const m = map.current, c = P.current.circle; if (!m?.isStyleLoaded() && !m?.loaded() && !m?.getStyle()) return; const old = m!.getSource('ring') as any; if (!c) { if (old) old.setData({ type: 'FeatureCollection', features: [] }); return; } const d = ring(c, 2); if (old) return old.setData(d); m!.addSource('ring', { type: 'geojson', data: d }); m!.addLayer({ id: 'ring', type: 'fill', source: 'ring', paint: { 'fill-color': '#9EE1D8', 'fill-opacity': 0.16 } }); m!.addLayer({ id: 'ringline', type: 'line', source: 'ring', paint: { 'line-color': '#9EE1D8', 'line-width': 2 } }); }
  useEffect(() => { if (map.current?.loaded()) drawRing(); }, [p.circle?.[0], p.circle?.[1]]);
  useEffect(() => { const m = map.current; pick.current?.remove(); pick.current = null; if (!m || !p.spot) return; const d = document.createElement('div'); d.className = 'mk p'; d.innerHTML = '<svg width="34" height="46" viewBox="0 0 34 46" aria-hidden="true"><path d="M17 44C11 32 3 26 3 16a14 14 0 0 1 28 0c0 10-8 16-14 28z" fill="#9EE1D8" stroke="#0A1218" stroke-width="2"/><circle cx="17" cy="16" r="5" fill="#0A1218"/></svg>'; pick.current = new Marker({ element: d, anchor: 'bottom' }).setLngLat(p.spot).addTo(m); }, [p.spot?.[0], p.spot?.[1]]);

  // many close together become one number. What is chosen, and my own tribe, always stand alone.
  useEffect(() => { const s = new Supercluster<any, any>({ radius: p.square ? 58 : 46, maxZoom: 13, extent: 512, map: (x: any) => ({ n: x.n || 1 }), reduce: (a: any, b: any) => { a.n += b.n; } }); s.load((p.pins || []).filter((x) => x.id !== p.picked && !x.mine).map((x) => ({ type: 'Feature', properties: { p: x, n: x.n || 1 }, geometry: { type: 'Point', coordinates: x.at } })) as any); index.current = s; place(); }, [p.pins, p.picked]);
  function place() {
    const m = map.current, s = index.current; if (!m || !s) return; const b = m.getBounds(), q = Math.max(0, Math.min(16, Math.round(m.getZoom()))), want = new Map<string, { at: [number, number]; sig: string; make: () => HTMLElement }>(), pad = (b.getEast() - b.getWest()) * 0.12, pv = (b.getNorth() - b.getSouth()) * 0.12;
    const single = (x: Pin, on: boolean) => want.set('p' + x.id, { at: x.at, sig: `${x.k}|${x.e}|${x.cost}|${x.label}|${on}|${x.mine}`, make: () => { const e = draw(x, on); e.addEventListener('click', (ev) => { ev.stopPropagation(); P.current.onPick?.(x); }); return e; } });
    for (const f of s.getClusters([Math.max(-540, b.getWest() - pad), Math.max(-89, b.getSouth() - pv), Math.min(540, b.getEast() + pad), Math.min(89, b.getNorth() + pv)], q) as any[]) {
      const at = f.geometry.coordinates as [number, number], c = f.properties; if (!c.cluster && !c.p.n) { single(c.p, false); continue; } const n = c.n as number;
      want.set(c.cluster ? `c${at[0].toFixed(3)},${at[1].toFixed(3)},${n}` : 'm' + c.p.id, { at, sig: String(n), make: () => { const e = drawMany(n, !!P.current.square); e.addEventListener('click', (ev) => { ev.stopPropagation(); if (!c.cluster) return void m.easeTo({ center: at, zoom: m.getZoom() + 2.2, duration: calm() ? 0 : 450 }); const all = s.getLeaves(c.cluster_id, 1000).map((l: any) => l.properties.p as Pin), to = s.getClusterExpansionZoom(c.cluster_id); if (to > 13 && !all.some((l) => l.n)) P.current.onPile?.(all); else m.easeTo({ center: at, zoom: Math.max(to, m.getZoom() + 1), duration: calm() ? 0 : 450 }); }); return e; } });
    }
    for (const x of P.current.pins || []) if (P.current.picked === x.id || x.mine) single(x, P.current.picked === x.id);
    for (const [k, v] of marks.current) if (want.get(k)?.sig !== v.sig) { v.m.remove(); marks.current.delete(k); }
    // a mark that would hide under my own tribe, or under the chosen one, steps aside so a thumb can reach both
    const tops = (P.current.pins || []).filter((x) => P.current.picked === x.id || x.mine).map((x) => ({ k: 'p' + x.id, q: m.project(x.at) }));
    for (const [k, v] of want) {
      let off: [number, number] = [0, 0]; if (tops.length && !tops.some((t) => t.k === k)) { const q = m.project(v.at); for (const t of tops) { const dx = q.x + off[0] - t.q.x, dy = q.y + off[1] - t.q.y, far = Math.hypot(dx, dy); if (far < 50) { const a = far < 1 ? 0.6 : Math.atan2(dy, dx); off = [off[0] + Math.cos(a) * 50 - (far < 1 ? 0 : dx), off[1] + Math.sin(a) * 50 - (far < 1 ? 0 : dy)]; } } }
      const have = marks.current.get(k); if (have) { have.m.setLngLat(v.at).setOffset(off); continue; } marks.current.set(k, { m: new Marker({ element: v.make(), anchor: 'center', offset: off }).setLngLat(v.at).addTo(m), sig: v.sig });
    }
  }
  // Find me shows the spot on this screen only. It is never sent and never kept.
  function find() {
    if (seeking) return; if (!navigator.geolocation) return toast(W.where.no); seek(true);
    navigator.geolocation.getCurrentPosition((g) => { seek(false); const at: [number, number] = [g.coords.longitude, g.coords.latitude], m = map.current; if (!m) return P.current.onChoose?.(at); dot.current?.remove(); if (!P.current.onChoose) { const d = document.createElement('div'); d.className = 'mk me'; dot.current = new Marker({ element: d }).setLngLat(at).addTo(m); } m.easeTo({ center: at, zoom: Math.max(m.getZoom(), P.current.findZoom || 9), duration: calm() ? 0 : 800 }); }, (e) => { seek(false); toast(e.code === 1 ? W.where.blocked : W.where.no); }, { enableHighAccuracy: !!P.current.findZoom, timeout: 12000, maximumAge: 300000 });
  }
  if (bad) return <><div className="nomap"><p>{p.onChoose ? W.where.nomap : W.map.none}</p></div>{p.find && <button type="button" className="findme" onClick={find}><Icon n="locate" s={20} />{W.where.find}{seeking && <i className="dots"><i /><i /><i /></i>}</button>}</>;
  return <><div className="ml" ref={el} />{p.onChoose && <div className={'center' + (lift ? ' lift' : '')} role="img" aria-label={W.where.pin}><svg width="54" height="70" viewBox="0 0 54 70"><path d="M27 67C22 54 6 42 6 26a21 21 0 0 1 42 0c0 16-16 28-21 41z" fill="#8ED8CB" stroke="#0A1218" strokeWidth="3" /><circle cx="27" cy="26" r="7.5" fill="#0A1218" /></svg></div>}
    {p.find === 'words' && <button type="button" className="findme" onClick={find} aria-busy={seeking}><Icon n="locate" s={20} />{W.where.find}{seeking && <i className="dots"><i /><i /><i /></i>}</button>}{p.find === 'round' && <button type="button" className={'ib round on find' + (seeking ? ' busy' : '')} aria-label={p.findLabel || W.map.findMe} onClick={find}><Icon n="me_" /></button>}
    {!p.still && <button type="button" className="credit" onClick={() => open_(<div className="ask"><h2>{W.map.credit}</h2>{W.map.credits.map((c) => <p key={c}>{c}</p>)}<div className="two"><Btn kind="line" onClick={() => history.back()}>{W.close}</Btn></div></div>)}>{W.map.credit}</button>}</>;
}
