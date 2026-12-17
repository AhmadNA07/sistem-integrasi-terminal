import { useEffect, useRef, useState } from 'react'
import { projectId, publicAnonKey } from '../utils/supabase/info'
import { button, field, Icon, outline } from './terminal-ui'

const endpoint = `https://${projectId}.supabase.co/rest/v1/rpc/terminal_report_gps`
const storeKey = 'terminal-gps-v1'
const store = {
  get: (k: string) => { try { return localStorage.getItem(`${storeKey}:${k}`) } catch { return null } },
  set: (k: string, v: string) => { try { localStorage.setItem(`${storeKey}:${k}`, v) } catch { /* penyimpanan tidak tersedia */ } },
}
type Tone = '' | 'ok' | 'bad'
const clock = () => new Date().toLocaleTimeString('id-ID')

/** Pengirim lokasi GPS bus. Token perangkat didapat dari "Pasang / reset GPS" pada tab Armada & GPS. */
export function GpsTracker({ token: presetToken }: { token?: string }) {
  const [token, setToken] = useState(() => presetToken ?? store.get('token') ?? '')
  const [interval, setIntervalSec] = useState(() => store.get('interval') ?? '15')
  const [running, setRunning] = useState(false)
  const [status, setStatus] = useState<{ text: string; tone: Tone }>({ text: 'Berhenti', tone: '' })
  const [sent, setSent] = useState(0)
  const [last, setLast] = useState('-')
  const [pos, setPos] = useState('-')
  const [wake, setWake] = useState('-')
  const [logs, setLogs] = useState<string[]>([])

  const latest = useRef<GeolocationCoordinates | null>(null)
  const gpsError = useRef('')
  const fellBack = useRef(false)
  const watchId = useRef<number | null>(null)
  const timer = useRef<number | null>(null)
  const wakeLock = useRef<WakeLockSentinel | null>(null)
  const live = useRef(false)
  const tokenRef = useRef(token)
  tokenRef.current = token

  const log = (m: string) => setLogs(l => [`${clock()}  ${m}`, ...l].slice(0, 30))

  useEffect(() => { if (presetToken) setToken(presetToken) }, [presetToken])

  const keepAwake = async () => {
    if (!('wakeLock' in navigator)) { setWake('tidak didukung'); return }
    try {
      wakeLock.current = await navigator.wakeLock.request('screen')
      setWake('aktif')
      wakeLock.current.addEventListener('release', () => setWake('terlepas'))
    } catch { setWake('gagal') }
  }
  useEffect(() => {
    const onVisible = () => { if (live.current && document.visibilityState === 'visible') void keepAwake() }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [])

  const send = async () => {
    if (!latest.current) { setStatus(gpsError.current ? { text: gpsError.current, tone: 'bad' } : { text: 'Menunggu sinyal GPS… (coba di tempat terbuka)', tone: '' }); return }
    try {
      const r = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', apikey: publicAnonKey },
        body: JSON.stringify({ device_token: tokenRef.current.trim(), latitude: latest.current.latitude, longitude: latest.current.longitude }),
      })
      if (!r.ok) { setStatus({ text: `Server menolak (${r.status})`, tone: 'bad' }); log(`HTTP ${r.status}`); return }
      if ((await r.json()) === true) { setSent(n => n + 1); setLast(clock()); setStatus({ text: 'Mengirim', tone: 'ok' }) }
      else { setStatus({ text: 'Ditolak: cek token', tone: 'bad' }); log('Hasil false: token salah/tidak berlaku, atau terlalu cepat (<5 dtk)') }
    } catch (e) { setStatus({ text: 'Tidak ada koneksi', tone: 'bad' }); log(`Gagal kirim: ${(e as Error).message}`) }
  }

  const stop = () => {
    live.current = false; setRunning(false)
    if (watchId.current !== null) navigator.geolocation.clearWatch(watchId.current)
    if (timer.current !== null) clearInterval(timer.current)
    watchId.current = timer.current = null
    void wakeLock.current?.release().catch(() => {}); wakeLock.current = null
    setStatus({ text: 'Berhenti', tone: '' }); setWake('-')
  }
  useEffect(() => () => {
    live.current = false
    if (watchId.current !== null) navigator.geolocation.clearWatch(watchId.current)
    if (timer.current !== null) clearInterval(timer.current)
    void wakeLock.current?.release().catch(() => {})
  }, [])

  const start = () => {
    if (!/^[a-f0-9]{64}$/.test(token.trim())) { alert('Token harus 64 karakter huruf kecil/angka. Salin ulang dari Pasang / reset GPS.'); return }
    if (!navigator.geolocation) { alert('Browser ini tidak mendukung GPS.'); return }
    store.set('token', token.trim()); store.set('interval', interval)
    live.current = true; setRunning(true); setSent(0); latest.current = null
    gpsError.current = ''; fellBack.current = false
    setStatus({ text: 'Mencari lokasi…', tone: '' })
    if (!window.isSecureContext) { gpsError.current = 'Halaman harus dibuka lewat HTTPS'; setStatus({ text: gpsError.current, tone: 'bad' }); log('Bukan HTTPS: GPS diblokir browser') }
    const onPos = (p: GeolocationPosition) => {
      latest.current = p.coords; gpsError.current = ''
      setPos(`${p.coords.latitude.toFixed(5)}, ${p.coords.longitude.toFixed(5)} (±${Math.round(p.coords.accuracy)} m)`)
    }
    const onErr = (e: GeolocationPositionError) => {
      log(`GPS error ${e.code}: ${e.message}`)
      if (e.code === 1) { gpsError.current = 'Izin lokasi ditolak. Aktifkan di pengaturan situs & GPS hp'; setStatus({ text: gpsError.current, tone: 'bad' }); return }
      if (!fellBack.current && live.current) {   // akurasi tinggi gagal/timeout → pakai lokasi jaringan
        fellBack.current = true; log('Beralih ke lokasi jaringan')
        if (watchId.current !== null) navigator.geolocation.clearWatch(watchId.current)
        watchId.current = navigator.geolocation.watchPosition(onPos, e2 => { gpsError.current = `GPS tidak tersedia (${e2.message})` }, { enableHighAccuracy: false, maximumAge: 10000, timeout: 30000 })
      }
    }
    navigator.geolocation.getCurrentPosition(onPos, () => {}, { enableHighAccuracy: false, maximumAge: 60000, timeout: 10000 })
    watchId.current = navigator.geolocation.watchPosition(onPos, onErr, { enableHighAccuracy: true, maximumAge: 5000, timeout: 15000 })
    timer.current = window.setInterval(() => void send(), Math.max(6, +interval) * 1000)
    window.setTimeout(() => { if (live.current) void send() }, 4000)
    void keepAwake()
  }

  const rows: [string, string][] = [['Terkirim', String(sent)], ['Terakhir', last], ['Posisi', pos], ['Layar tetap menyala', wake]]
  return <div className="grid gap-4">
    <div className="grid gap-3 rounded-xl bg-wash p-4 sm:grid-cols-[minmax(0,1fr)_200px]">
      <label className="grid gap-1 text-sm font-bold">Token bus<input className={`${field} font-mono`} type="password" value={token} onChange={e => setToken(e.target.value)} disabled={running} placeholder="64 karakter, dari Pasang / reset GPS" autoComplete="off" autoCapitalize="off" autoCorrect="off" spellCheck={false}/></label>
      <label className="grid gap-1 text-sm font-bold">Interval kirim<select className={field} value={interval} onChange={e => setIntervalSec(e.target.value)} disabled={running}>{[['10','10 detik'],['15','15 detik'],['30','30 detik'],['60','60 detik']].map(([v,l]) => <option key={v} value={v}>{l}</option>)}</select></label>
      <button className={`${running ? 'btn-sheen inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-[#c0362c] px-4 py-2 text-sm font-bold text-white' : button} sm:col-span-2`} onClick={running ? stop : start}><Icon name="radio" size={17}/>{running ? 'Berhenti' : 'Mulai kirim lokasi'}</button>
      <p className="text-xs text-moss sm:col-span-2">Token hanya disimpan di perangkat ini. Buka halaman ini dari HP yang dipasang di bus, lalu biarkan terbuka dengan layar menyala.</p>
    </div>
    <div className="rounded-xl border border-line p-4 text-sm">
      <div className="flex items-center justify-between py-1"><span>Status</span><span role="status" className={`font-extrabold ${status.tone === 'ok' ? 'text-[#12805c]' : status.tone === 'bad' ? 'text-[#c0362c]' : ''}`}>{status.text}</span></div>
      {rows.map(([k, v]) => <div key={k} className="flex items-center justify-between gap-4 py-1"><span>{k}</span><span className="text-right text-moss">{v}</span></div>)}
      {!!logs.length && <pre className="mt-3 max-h-36 overflow-auto font-mono text-xs leading-relaxed whitespace-pre-wrap text-moss">{logs.join('\n')}</pre>}
    </div>
    <p className="text-sm text-moss">Browser menghentikan GPS saat layar terkunci atau tab di latar belakang, jadi biarkan halaman ini terbuka selama bus berjalan.</p>
    {running && <button className={`${outline} w-fit`} onClick={stop}>Hentikan pengiriman</button>}
  </div>
}
