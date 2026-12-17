import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useCountUp } from './terminal-hooks'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { dateTime, isFresh, type Bus, type Place, type Position } from './terminal-data'

const paths = {
  bus: 'M5 17v2m14-2v2M4 11h16M4 7h16M7 14h.01M17 14h.01M7 3h10a3 3 0 0 1 3 3v9a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a3 3 0 0 1 3-3Z',
  pin: 'M20 10c0 5-8 11-8 11S4 15 4 10a8 8 0 1 1 16 0Zm-5 0a3 3 0 1 0-6 0 3 3 0 0 0 6 0Z',
  arrow: 'M4 12h15m-6-6 6 6-6 6',
  swap: 'M3 8h17l-4-4m5 12H4l4 4',
  search: 'm20 20-4-4m2-5a7 7 0 1 1-14 0 7 7 0 0 1 14 0Z',
  radio: 'M12 12h.01M8.5 8.5a5 5 0 0 0 0 7m7 0a5 5 0 0 0 0-7M5.5 5.5a9 9 0 0 0 0 13m13 0a9 9 0 0 0 0-13',
  terminal: 'M3 21h18M5 21V9l7-6 7 6v12M9 21v-6h6v6M9 10h.01m6 0h.01',
  clock: 'M12 7v5l3 2m6-2a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z',
  locate: 'M21 3 3 10l8 3 3 8 7-18Z',
  bell: 'M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9m-8 12a2 2 0 0 0 4 0',
  account: 'M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2m12-14a4 4 0 1 1-8 0 4 4 0 1 1 8 0Z',
  menu: 'M4 6h16M4 12h16M4 18h16',
  close: 'm5 5 14 14M19 5 5 19',
  chevron: 'm9 5 7 7-7 7',
  calendar: 'M8 3v4m8-4v4M4 10h16M6 5h12a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2Z',
  home: 'M4 11.5 12 4l8 7.5M6 10v10h5v-6h2v6h5V10',
}
export const BUS_ART = '<svg viewBox="0 0 48 48" aria-hidden="true"><rect x="6" y="8" width="36" height="29" rx="8" fill="#f59e0b"/><rect x="10" y="13" width="28" height="12" rx="3.5" fill="#fff"/><path d="M24 13v12" stroke="#f59e0b" stroke-width="2"/><circle cx="14.5" cy="31" r="2.4" fill="#fff"/><circle cx="33.5" cy="31" r="2.4" fill="#fff"/><rect x="11" y="36" width="7" height="6" rx="2.5" fill="#1f2937"/><rect x="30" y="36" width="7" height="6" rx="2.5" fill="#1f2937"/></svg>'
export const TERMINAL_ART = '<svg viewBox="0 0 48 48" aria-hidden="true"><path d="M4 21 24 6l20 15z" fill="#1d4ed8"/><rect x="9" y="21" width="30" height="19" fill="#fff"/><rect x="12" y="25" width="6" height="15" fill="#93c5fd"/><rect x="21" y="25" width="6" height="15" fill="#1d4ed8"/><rect x="30" y="25" width="6" height="15" fill="#93c5fd"/><rect x="3" y="40" width="42" height="4" rx="2" fill="#1e3a8a"/></svg>'
export function Art({ kind, size = 28 }: { kind: 'bus' | 'terminal'; size?: number }) {
  return <span aria-hidden="true" className="inline-block shrink-0" style={{ width: size, height: size }} dangerouslySetInnerHTML={{ __html: kind === 'bus' ? BUS_ART : TERMINAL_ART }} />
}
export type IconName = keyof typeof paths
export function Icon({ name, size = 20, className = '' }: { name: IconName; size?: number; className?: string }) {
  return <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" className={`shrink-0 ${className}`}><path d={paths[name]} /></svg>
}
export function Photo({ src, alt, className = '' }: { src: string; alt: string; className?: string }) {
  const [failed, setFailed] = useState(false)
  return failed ? <div role={alt ? 'img' : undefined} aria-label={alt || undefined} className={`grid place-items-center bg-[#dce8fa] text-[#31558b] ${className}`}><Icon name="bus" size={24}/></div> : <img src={src} alt={alt} onError={() => setFailed(true)} className={className} />
}
export const button = 'btn-sheen inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-linear-to-b from-[#2a68de] to-[#1448b0] px-4 py-2 text-sm font-bold text-white shadow-[0_8px_18px_-8px_#1855c8cc,inset_0_1px_0_#ffffff30] transition duration-200 hover:-translate-y-0.5 hover:brightness-110 hover:shadow-[0_12px_24px_-8px_#1855c8dd,inset_0_1px_0_#ffffff30] active:translate-y-0 active:scale-95 disabled:translate-y-0 disabled:bg-none disabled:bg-[#526884] disabled:shadow-none disabled:brightness-100'
export const outline = 'inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-line bg-white px-4 py-2 text-sm font-bold text-pine shadow-[0_1px_2px_#14264410] transition duration-200 hover:-translate-y-0.5 hover:border-[#9db9e8] hover:bg-mint active:translate-y-0 active:scale-95'
export const field = 'min-h-11 min-w-0 w-full rounded-lg border border-[#8598b6] bg-white px-3 py-2 text-sm text-ink transition duration-200 focus:border-pine focus:ring-4 focus:ring-pine/15'

export function Dialog({ title, children, close }: { title: string; children: ReactNode; close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => { ref.current?.showModal() }, [])
  return <dialog ref={ref} aria-labelledby="dialog-title" onCancel={e => { e.preventDefault(); close() }} className="fixed inset-0 m-auto max-h-[88vh] w-[min(94vw,640px)] rounded-2xl border border-line bg-white p-5 text-ink shadow-[0_40px_90px_-24px_#081b40cc] backdrop:bg-[#081b40]/70 sm:p-7">
    <div aria-hidden className="absolute inset-x-0 top-0 h-1 rounded-t-2xl bg-linear-to-r from-pine via-[#4f8cff] to-gold"/>
    <div className="mb-5 flex items-center justify-between gap-3"><h2 id="dialog-title" className="font-display text-2xl font-extrabold">{title}</h2><button className={`${outline} !px-3`} onClick={close} aria-label="Tutup dialog"><Icon name="close" /></button></div>{children}
  </dialog>
}

export function FleetMap({ places, positions, buses, focus, mode, route }: { route?: [Place, Place] | null; places: Place[]; positions: Position[]; buses: Bus[]; focus: Place | null; mode: 'all' | 'bus' | 'terminal' }) {
  const el = useRef<HTMLDivElement>(null)
  const map = useRef<L.Map | null>(null)
  const dots = useRef<L.LayerGroup | null>(null)
  const [tileError, setTileError] = useState(false)
  useEffect(() => {
    if (!el.current) return
    const instance = L.map(el.current, { scrollWheelZoom: false, zoomControl: false, zoomAnimation: false, fadeAnimation: false }).setView([-6.88, 108.46], el.current.clientWidth < 450 ? 6 : 7)
    map.current = instance
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>', maxZoom: 19 }).on('tileerror', () => setTileError(true)).on('load', (e: L.LeafletEvent) => {
      const container = (e.target as L.TileLayer).getContainer()
      if (container?.querySelector('.leaflet-tile-loaded')) setTileError(false)
    }).addTo(instance)
    dots.current = L.layerGroup().addTo(instance)
    const observer = new ResizeObserver(() => instance.invalidateSize())
    observer.observe(el.current)
    return () => { observer.disconnect(); instance.remove(); map.current = null; dots.current = null }
  }, [])
  useEffect(() => {
    const layer = dots.current
    if (!layer) return
    layer.clearLayers()
    const add = (lat: number, lng: number, label: string, color: string, art: string, live = false) => {
      const popup = document.createElement('span')
      popup.textContent = label
      L.marker([lat, lng], { title: label, icon: L.divIcon({ className: '', iconSize: [46, 46], iconAnchor: [23, 23], popupAnchor: [0, -22], html: `<div class="mk ${live ? 'mk-live' : ''}" style="--c:${color}">${art}</div>` }) }).bindPopup(popup).addTo(layer)
    }
    if (mode !== 'bus') places.forEach(p => add(p.lat, p.lng, `${p.name} · ${p.city}`, '#1855c8', p.kind === 'terminal' ? TERMINAL_ART : TERMINAL_ART.replace('#1d4ed8', '#64748b')))
    if (mode !== 'terminal') positions.forEach(p => add(p.lat, p.lng, `${buses.find(b => b.id === p.bus_id)?.name ?? 'Bus'} · ${isFresh(p) ? 'Diperbarui' : 'Posisi terakhir'} ${dateTime(p.recorded_at)}`, isFresh(p) ? '#f59e0b' : '#94a3b8', isFresh(p) ? BUS_ART : BUS_ART.replace('#f59e0b', '#94a3b8'), isFresh(p)))
  }, [places, positions, buses, mode])
  useEffect(() => {
    if (!route || !map.current) return
    const points = route.map(p => [p.lat, p.lng] as [number, number])
    const line = L.polyline(points, { color: '#e0a23a', weight: 5, dashArray: '10 8' }).addTo(map.current)
    map.current.fitBounds(line.getBounds(), { padding: [50, 50], animate: false })
    return () => { line.remove() }
  }, [route?.[0].id, route?.[1].id])
  useEffect(() => { if (focus) map.current?.setView([focus.lat, focus.lng], 12, { animate: false }) }, [focus])
  return <div className="relative isolate overflow-hidden rounded-xl border border-line bg-mint"><div ref={el} className="h-[360px] w-full" aria-label="Peta posisi bus dan terminal" /><div className="absolute top-3 left-3 z-[500] flex flex-col gap-1"><button className={`${outline} w-11 !px-0 text-lg shadow-sm`} aria-label="Perbesar peta" onClick={() => map.current?.zoomIn()}>+</button><button className={`${outline} w-11 !px-0 text-lg shadow-sm`} aria-label="Perkecil peta" onClick={() => map.current?.zoomOut()}>−</button></div>{tileError && <p role="status" className="pointer-events-none absolute right-3 top-3 left-16 z-[500] w-fit rounded bg-white px-2 py-1 text-sm">Peta dasar tidak tersedia. Penanda tetap ditampilkan.</p>}</div>
}

export function Counter({ label, value, icon, tone, image, className = '' }: { label: string; value: number; icon: IconName; tone: string; image?: string; className?: string }) {
  const shown = useCountUp(value)
  return <div className={`card group rounded-2xl border border-line bg-white ${className} flex flex-col items-start gap-2 px-3 py-3 min-[420px]:flex-row min-[420px]:items-center sm:gap-3 sm:px-4 sm:py-4`}>
    <span className={`grid size-10 shrink-0 place-items-center overflow-hidden rounded-xl transition-transform duration-300 group-hover:scale-110 group-hover:-rotate-3 sm:size-12 ${tone}`}>{image ? <img src={image} alt="" className="size-full object-cover"/> : <Icon name={icon} size={21}/>}</span>
    <div><p className="font-display text-[25px] leading-[1.1] font-extrabold tabular-nums">{shown}</p><p className="mt-1 text-sm font-semibold leading-snug text-moss">{label}</p></div>
  </div>
}
