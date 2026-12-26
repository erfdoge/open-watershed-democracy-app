// The door to the map. The map itself is big, so it loads only when a screen first needs one.
import { Suspense, lazy, Component, type ReactNode } from 'react';
import { W } from './words';
export type Square = { z: number; x: number; y: number };
export type View = { box: { w: number; s: number; e: number; n: number }; at: [number, number]; zoom: number; squares: Square[] };
export type Pin = { id: string; at: [number, number]; k: 't' | 's' | 'g' | 'i'; e?: string | null; label: string; cost?: string; mine?: boolean; n?: number; more?: any };
export type Place = { box?: [number, number, number, number]; at?: [number, number]; zoom?: number; slow?: boolean };
export type ChartProps = { start: Place; startKey?: string; to?: Place | null; pins?: Pin[]; picked?: string | null; onPick?: (p: Pin) => void; onPile?: (p: Pin[]) => void; onView?: (v: View) => void; onNothing?: () => void; onChoose?: (at: [number, number]) => void; chosen?: boolean; circle?: [number, number] | null; spot?: [number, number] | null; find?: 'words' | 'round'; findLabel?: string; findZoom?: number; still?: boolean; square?: boolean; lit?: number };
const Real = lazy(() => import('./maps'));
class Safe extends Component<{ children: ReactNode }, { bad: boolean }> { state = { bad: false }; static getDerivedStateFromError() { return { bad: true }; } render() { return this.state.bad ? <div className="nomap"><p>{W.map.none}</p></div> : this.props.children; } }
export const Chart = ({ children, className = '', ...p }: ChartProps & { children?: ReactNode; className?: string }) => <div className={'map ' + className}><Safe><Suspense fallback={null}><Real {...p} /></Suspense></Safe>{children}</div>;
export const loadMaps = () => { void import('./maps').catch(() => {}); };
export const inside = (v: View, at: [number, number]) => { const { w, s, e, n } = v.box; if (at[1] < s || at[1] > n) return false; if (e - w >= 360) return true; const x = ((((at[0] - w) % 360) + 360) % 360) + w; return x <= e; };
/** Straight across the Earth, on this phone only. */
export function km(a: [number, number], b: [number, number]) { const r = Math.PI / 180, d = Math.sin(((b[1] - a[1]) * r) / 2) ** 2 + Math.cos(a[1] * r) * Math.cos(b[1] * r) * Math.sin(((b[0] - a[0]) * r) / 2) ** 2; return 12742 * Math.asin(Math.sqrt(d)); }
export const mapsLink = ([lng, lat]: [number, number], name = '') => /iPhone|iPad|Mac OS/.test(navigator.userAgent) ? `https://maps.apple.com/?ll=${lat},${lng}&q=${encodeURIComponent(name || `${lat},${lng}`)}` : /Android/.test(navigator.userAgent) ? `geo:${lat},${lng}?q=${lat},${lng}${name ? `(${encodeURIComponent(name)})` : ''}` : `https://www.google.com/maps/search/?api=1&query=${lat}%2C${lng}`;
