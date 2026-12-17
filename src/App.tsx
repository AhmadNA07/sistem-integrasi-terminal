import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { createAccountDb, db, defaultCopy, distance, examples, isFresh, dateTime, roleNames, rupiah, statuses, type AccountSession, type Article, type Media, type Copy, type Place, type Profile, type Trip } from './terminal-data'
import { CustomerService } from './terminal-cs'
import { button, outline, field, Art, Counter, Dialog, FleetMap, Icon, Photo, type IconName } from './terminal-ui'
import { Manage } from './terminal-manage'

const Bus3D = lazy(() => import('./bus3d').then(m => ({ default: m.Bus3D })))

const section = 'mx-auto w-full max-w-[1320px] px-5 sm:px-8 lg:px-12'
const nav: [string, string, IconName][] = [['Beranda', 'beranda', 'home'], ['Pelacakan Bus', 'pelacakan', 'bus'], ['Terminal', 'terminal', 'terminal'], ['Berita', 'berita', 'calendar']]
const card = 'card reveal rounded-2xl border border-line bg-white'
const lift = 'transition duration-300 hover:-translate-y-1 hover:border-blue-200 hover:shadow-[0_20px_40px_-16px_#1855c84d]'
const sessionKey = 'terminal-session-v1'
const restoreSession = (): AccountSession | null => {
  try {
    const value = JSON.parse(sessionStorage.getItem(sessionKey) ?? 'null')
    if (/^[a-f0-9]{64}$/.test(value?.token ?? '') && typeof value.profileId === 'string' && Date.parse(value.expiresAt) > Date.now()) return value
  } catch { /* private browsing or invalid local value */ }
  return null
}
type View = 'account' | 'alerts' | 'routes' | Article | null

function Heading({ tag, title, detail }: { tag: string; title: string; detail?: string }) {
  return <div><p className="mb-2 flex items-center gap-2 text-xs font-extrabold tracking-[.15em] text-pine uppercase"><i className="h-0.5 w-5 rounded-full bg-gold"/>{tag}</p><h2 className="font-display text-[27px] leading-tight font-extrabold tracking-[-.035em] sm:text-[31px]">{title}</h2>{detail && <p className="mt-2 text-sm leading-relaxed text-moss">{detail}</p>}</div>
}

export default function App() {
  const [account, setAccount] = useState(restoreSession)
  const accountDb = useMemo(() => account ? createAccountDb(account.token) : db, [account])
  const [registering, setRegistering] = useState(false)
  const [data, setData] = useState(examples)
  const [copy, setCopy] = useState<Copy>(defaultCopy)
  const [source, setSource] = useState<'loading' | 'demo' | 'live' | 'stale'>('loading')
  const [profileRecord, setProfileRecord] = useState<{ token: string; profile: Profile } | null>(null)
  const profile = account && profileRecord?.token === account.token ? profileRecord.profile : null
  const [profileError, setProfileError] = useState(false)
  const [view, setView] = useState<View>(null)
  const [page, setPage] = useState('beranda')
  const [menu, setMenu] = useState(false)
  const [scrolled, setScrolled] = useState(false)
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8)
    onScroll(); window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [])
  const [origin, setOrigin] = useState('')
  const [destination, setDestination] = useState('')
  const [focus, setFocus] = useState<Place | null>(null)
  const [routeFrom, setRouteFrom] = useState('')
  const [routeTo, setRouteTo] = useState('')
  const [filter, setFilter] = useState<'all'|'bus'|'terminal'>('all')
  const [loc, setLoc] = useState<{ lat: number; lng: number } | null>(null)
  const [locMessage, setLocMessage] = useState('')
  const [alerts, setAlerts] = useState(false)
  const [toast, setToast] = useState('')
  const [authMessage, setAuthMessage] = useState('')
  const [authBusy, setAuthBusy] = useState(false)
  const [terminal, setTerminal] = useState('')
  const [terminalQuery, setTerminalQuery] = useState('')
  const [media, setMedia] = useState<Media[]>([])
  const [slide, setSlide] = useState(0)
  const loadMedia = useCallback(async () => {
    const { data: rows } = await db.from('terminal_media').select('id, kind, data').order('created_at')
    if (rows) setMedia(rows as Media[])
  }, [])
  useEffect(() => { void loadMedia() }, [loadMedia])
  const logo = media.find(m => m.kind === 'logo')?.data
  const slides = media.some(m => m.kind === 'hero') ? media.filter(m => m.kind === 'hero').map(m => m.data) : ['/images/terminal-hero.webp']
  const [heroPaused, setHeroPaused] = useState(false)
  useEffect(() => {
    if (slides.length < 2) { setSlide(0); return }
    if (heroPaused) return
    const timer = window.setInterval(() => setSlide(n => (n + 1) % slides.length), 6000)
    return () => window.clearInterval(timer)
  }, [slides.length, heroPaused])
  const lastArrivals = useRef(new Set<string>())
  const connected = useRef(false)
  useEffect(() => {
    try { if (account) sessionStorage.setItem(sessionKey, JSON.stringify(account)); else sessionStorage.removeItem(sessionKey) } catch { /* session stays in memory */ }
    if (!account) return
    const timer = window.setTimeout(() => { setAccount(null); setToast('Sesi berakhir. Silakan masuk kembali.') }, Math.max(0, Date.parse(account.expiresAt) - Date.now()))
    return () => window.clearTimeout(timer)
  }, [account])
  const places = data.places
  const nearest = loc ? places.filter(p => p.kind === 'terminal').sort((a,b) => distance(a,loc) - distance(b,loc))[0] : undefined
  const activeTerminal = places.find(p => p.id === terminal) ?? nearest
  const latestActivity = new Map<string, Trip>()
  for (const trip of data.trips) {
    if (trip.status === 'scheduled') continue
    const previous = latestActivity.get(trip.bus_id)
    if (!previous || Date.parse(trip.arrived_at ?? trip.departure_at) >= Date.parse(previous.arrived_at ?? previous.departure_at)) latestActivity.set(trip.bus_id, trip)
  }
  const arrivals = activeTerminal ? [...latestActivity.values()].filter(t => t.current_terminal_id === activeTerminal.id && t.status === 'arrived') : []
  const notificationTerminal = nearest && loc && distance(nearest, loc) <= 30 ? nearest : undefined

  const refresh = useCallback(async () => {
    const [p, b, t, pos, a, settings] = await Promise.all([
      db.from('terminal_places').select('*').order('name'),
      db.from('terminal_buses').select('*').order('name'),
      db.from('terminal_trips').select('*').order('departure_at'),
      db.from('terminal_positions').select('*'),
      db.from('terminal_articles').select('*').eq('published', true).order('created_at', { ascending: false }),
      db.from('terminal_settings').select('eyebrow, headline, description').eq('id', 1).maybeSingle(),
    ])
    if ([p,b,t,pos,a,settings].some(q => q.error)) { setSource(connected.current ? 'stale' : 'demo'); return }
    connected.current = true
    setData({ places: p.data ?? [], buses: b.data ?? [], trips: t.data ?? [], positions: pos.data ?? [], articles: a.data ?? [] })
    setSource('live')
    if (settings.data) setCopy(settings.data)
  }, [])
  useEffect(() => {
    const syncHash = () => { const hash = location.hash.slice(1); setPage(nav.some(n => n[1] === hash) || hash === 'kelola' ? hash : 'beranda'); window.scrollTo(0, 0) }
    syncHash()
    window.addEventListener('hashchange', syncHash)
    return () => window.removeEventListener('hashchange', syncHash)
  }, [])
  useEffect(() => {
    void refresh()
    const interval = window.setInterval(refresh, 15000)
    const channel = db.channel('terminal-live').on('postgres_changes', { event: '*', schema: 'public', table: 'terminal_positions' }, refresh).on('postgres_changes', { event: '*', schema: 'public', table: 'terminal_trips' }, refresh).subscribe()
    return () => { window.clearInterval(interval); void db.removeChannel(channel) }
  }, [refresh])
  useEffect(() => {
    setProfileRecord(null); setProfileError(false)
    if (!account) return
    let valid = true
    const load = async () => {
      try {
        const { data, error } = await accountDb.from('terminal_profiles').select('id, name, role, active').eq('id', account.profileId).maybeSingle<Profile>()
        if (!valid) return
        if (!error && !data) { setAccount(null); setToast('Sesi tidak lagi aktif. Silakan masuk kembali.'); return }
        setProfileError(!!error || !data)
        setProfileRecord(!error && data ? { token: account.token, profile: data } : null)
      } catch {
        if (valid) { setProfileError(true); setProfileRecord(null) }
      }
    }
    let timer = 0
    void load().then(() => { if (valid) timer = window.setInterval(() => { void load() }, 15000) })
    return () => { valid = false; window.clearInterval(timer) }
  }, [account, accountDb])

  useEffect(() => {
    if (!alerts || !notificationTerminal || source !== 'live') return
    const arrived = data.trips.filter(t => t.status === 'arrived' && t.current_terminal_id === notificationTerminal.id)
    const arrivalKey = (t: Trip) => `${t.id}:${t.current_terminal_id}:${t.arrived_at}`
    const newArrivals = arrived.filter(t => t.arrived_at && Date.now() - Date.parse(t.arrived_at) < 15 * 60_000 && !lastArrivals.current.has(arrivalKey(t)))
    newArrivals.forEach(t => lastArrivals.current.add(arrivalKey(t)))
    if (!newArrivals.length) return
    const message = `${newArrivals.map(t => data.buses.find(b => b.id === t.bus_id)?.name ?? 'Bus').join(', ')} tiba di ${notificationTerminal.name}.`
    setToast(message)
    if ('Notification' in window && Notification.permission === 'granted') { try { new Notification('Kedatangan bus', { body: message }) } catch { /* in-page alert remains visible */ } }
  }, [alerts, notificationTerminal, data.trips, data.buses, source])

  const openAlerts = () => { setLocMessage(''); setView('alerts') }
  const locate = (enableAlerts: boolean) => {
    if (!navigator.geolocation) { setLocMessage('Perangkat tidak mendukung akses lokasi. Pilih terminal secara manual.'); return }
    if (enableAlerts && 'Notification' in window) void Notification.requestPermission().catch(() => {})
    setLocMessage('Meminta lokasi perangkat…')
    navigator.geolocation.getCurrentPosition(({ coords }) => {
      setLoc({ lat: coords.latitude, lng: coords.longitude })
      setTerminal('')
      setLocMessage('')
      if (enableAlerts) { lastArrivals.current.clear(); setAlerts(true) }
    }, () => setLocMessage('Lokasi tidak tersedia atau akses ditolak. Pilih terminal secara manual.'), { timeout: 12000, maximumAge: 60000 })
  }
  const search = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setView('routes')
  }
  const matched = data.trips.filter(t => t.origin_id === origin && t.destination_id === destination && t.status !== 'arrived' && Date.parse(t.arrival_at) >= Date.now())
  const from = places.find(p => p.id === origin), to = places.find(p => p.id === destination)

  const auth = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const password = String(form.get('password') ?? '')
    if (new TextEncoder().encode(password).length > 72) { setAuthMessage('Kata sandi terlalu panjang (maksimal 72 byte).'); return }
    setAuthBusy(true); setAuthMessage('')
    try {
      const { data, error } = await db.functions.invoke<AccountSession>('make-server-e0cbfb34/account', { body: { action: registering ? 'register' : 'login', email: form.get('email'), password, ...(registering ? { name: form.get('name') } : {}) } })
      const status = error?.context?.status
      if (error || !data) {
        setAuthMessage(status === 429 ? 'Terlalu banyak percobaan. Silakan coba lagi dalam beberapa menit.' : status === 400 ? (registering ? 'Pendaftaran gagal. Periksa isian atau masuk jika sudah memiliki akun.' : 'Email atau kata sandi tidak cocok, atau akun nonaktif.') : 'Layanan akun belum tersedia. Coba lagi nanti.')
        return
      }
      setAccount(data); setRegistering(false)
      if (!registering && page === 'kelola') setView(null)
    } catch { setAuthMessage('Layanan akun belum tersedia. Coba lagi nanti.') }
    finally { setAuthBusy(false) }
  }
  const signOut = async () => {
    if (!account) return
    setAuthBusy(true); setAuthMessage('')
    try {
      const { error } = await db.functions.invoke('make-server-e0cbfb34/account', { headers: { 'x-terminal-session': account.token }, body: { action: 'logout' } })
      if (error) throw error
    }
    catch { setToast('Sesi di tab ditutup. Server tidak dapat dikontak untuk mencabut token.') }
    finally { setAuthBusy(false) }
    setAccount(null); setProfileRecord(null); setView(null); window.location.hash = 'beranda'
  }
  const profileStatus = profileError ? 'Profil tidak dapat dimuat. Periksa koneksi atau coba masuk kembali.' : 'Memeriksa akses akun…'

  const canManage = profile?.active && profile.role !== 'user'
  const articles = data.articles.filter(a => a.audience === 'public')
  const counters: { key: string; label: string; value: number; icon: IconName; tone: string }[] = [
    { key: 'bus', label: 'Bus terpantau', value: data.positions.filter(isFresh).length, icon: 'bus', tone: 'bg-blue-50 text-blue-700' },
    { key: 'terminal', label: 'Terminal terdaftar', value: places.filter(p => p.kind === 'terminal').length, icon: 'terminal', tone: 'bg-sky-50 text-sky-800' },
    { key: 'trip', label: 'Perjalanan aktif', value: data.trips.filter(t => t.status === 'moving').length, icon: 'clock', tone: 'bg-indigo-50 text-indigo-700' },
    { key: 'arrival', label: 'Kedatangan tercatat', value: [...latestActivity.values()].filter(t => t.status === 'arrived').length, icon: 'pin', tone: 'bg-blue-50 text-blue-700' },
  ]
  const optionPlaces = places.filter(p => p.kind === 'terminal').map(p => <option key={p.id} value={p.id}>{p.name}</option>)
  const directory = places.filter(p => p.kind === 'terminal' && `${p.name} ${p.city}`.toLocaleLowerCase('id').includes(terminalQuery.trim().toLocaleLowerCase('id')))
  const openAccount = () => { setRegistering(false); setAuthMessage(''); setView('account') }
  const home = page === 'beranda'
  const rFrom = data.places.find(p => p.id === routeFrom), rTo = data.places.find(p => p.id === routeTo)
  const routeTrips = data.trips.filter(t => (!routeFrom || t.origin_id === routeFrom) && (!routeTo || t.destination_id === routeTo))
  const placeName = (id: string) => data.places.find(p => p.id === id)?.name ?? 'Terminal'
  const listTrips = (trips: Trip[]) => trips.length ? <ul className="grid gap-2">{trips.map(t => {
    const bus = data.buses.find(b => b.id === t.bus_id)
    return <li key={t.id} className="rounded-lg border border-line p-3 text-sm"><div className="flex flex-wrap justify-between gap-1 font-bold"><span>{bus?.name ?? 'Bus'} · {bus?.service}</span><span>{t.fare == null ? 'Tarif belum tersedia' : rupiah(t.fare)}</span></div><p className="mt-1 text-moss">{statuses[t.status]} · {dateTime(t.status === 'arrived' ? t.arrived_at ?? t.arrival_at : t.departure_at)} · {bus?.plate}</p>{bus?.info && <p className="mt-1 text-moss">{bus.info}</p>}</li>
  })}</ul> : <p className="rounded-lg bg-wash p-4 text-sm text-moss">Belum ada bus yang tercatat untuk pilihan ini.</p>

  return <div className="page-bg min-h-screen text-ink">
    <div className="topbar text-sm text-blue-50">
      <div className={`${section} flex min-h-10 items-center justify-between gap-3`}><span className="inline-flex items-center gap-2 font-semibold"><span className="text-gold"><Icon name="radio" size={15}/></span> Portal informasi transportasi</span></div>
    </div>
    <header className={`sticky top-0 z-[550] border-b bg-white/85 backdrop-blur-md transition-[box-shadow,border-color] duration-300 ${scrolled ? 'border-blue-100 shadow-[0_10px_30px_-18px_#0b214977]' : 'border-line'}`}>
      <div className={`${section} flex min-h-[75px] items-center justify-between gap-3`}>
        <a href="#beranda" className="flex min-h-11 min-w-0 items-center gap-3" onClick={() => setMenu(false)}>
          {logo ? <img src={logo} alt="Logo" className="size-11 shrink-0 rounded-[13px] object-contain" /> : <span className="grid size-11 shrink-0 place-items-center rounded-[13px] bg-pine text-white"><Icon name="bus" size={23}/></span>}<span className="font-display text-sm leading-tight font-extrabold min-[400px]:text-[15px] sm:text-base">Terminal Indonesia<span className="mt-0.5 block font-sans text-xs font-bold tracking-[.12em] text-pine uppercase">Terintegrasi</span></span>
        </a>
        <nav aria-label="Navigasi utama" className="hidden items-center gap-1 lg:flex xl:gap-2">{nav.map(([name,hash,ic]) => <a href={`#${hash}`} key={hash} aria-current={page === hash ? 'page' : undefined} className={`group relative inline-flex min-h-11 items-center gap-1.5 rounded-lg px-3 text-sm font-bold transition-all duration-200 ${page === hash ? 'bg-mint text-pine' : 'text-moss hover:-translate-y-0.5 hover:bg-wash hover:text-pine'}`}><Icon name={ic} size={16}/>{name}<span className={`absolute inset-x-3 -bottom-0.5 h-0.5 rounded-full bg-pine transition-transform duration-300 ${page === hash ? 'scale-x-100' : 'scale-x-0 group-hover:scale-x-50'}`}/></a>)}</nav>
        <div className="flex shrink-0 items-center gap-2">
          <button className={`${outline} max-sm:!hidden !px-3`} onClick={openAlerts} aria-label="Notifikasi terminal"><Icon name="bell" size={19}/></button>
          <button className={`${button} !px-3 sm:!px-4`} onClick={openAccount}><Icon name="account" size={17}/><span>{account ? 'Akun' : 'Masuk'}</span></button>
          <button className={`${outline} w-11 !px-0 lg:hidden`} aria-label="Menu navigasi" aria-expanded={menu} onClick={() => setMenu(!menu)}><Icon name={menu ? 'close' : 'menu'}/></button>
        </div>
      </div>
      {menu && <nav aria-label="Navigasi seluler" className={`${section} grid grid-cols-2 gap-2 pb-4 lg:hidden`}>{nav.map(([name,hash,ic], i) => <a className={`${page === hash ? button : outline} animate-rise`} style={{ animationDelay: `${i * 40}ms` }} aria-current={page === hash ? 'page' : undefined} href={`#${hash}`} key={hash} onClick={() => setMenu(false)}><Icon name={ic} size={16}/>{name}</a>)}<button className={outline} onClick={() => { setMenu(false); openAlerts() }}>Notifikasi</button></nav>}
    </header>
    {page === 'kelola' ? <main className={`${section} min-h-[65vh] py-9`}>{canManage && profile ? <Manage key={`${profile.id}:${profile.role}`} db={accountDb} profile={profile} refresh={refresh} media={media} reloadMedia={loadMedia} /> : <div>
      <div className="rounded-3xl bg-[#102b57] p-6 text-white sm:p-10"><p className="text-xs font-extrabold tracking-[.18em] text-blue-100 uppercase">Operasional terminal</p><h1 className="mt-2 font-display text-3xl font-extrabold sm:text-4xl">Ruang pengelola</h1><p role="status" className="mt-3 max-w-xl text-sm leading-relaxed text-blue-100">{account ? profile ? 'Akun Anda adalah akun penumpang. Akses operasional hanya tersedia untuk Admin dan PO Bus yang aktif.' : profileStatus : 'Masuk dengan akun Admin atau PO Bus untuk mengelola layanan dan melaporkan perjalanan.'}</p>{!account && <button className={`${outline} mt-5 border-white`} onClick={openAccount}>Masuk ke panel <Icon name="arrow" size={16}/></button>}</div>
      <div className="mt-5 grid gap-4 sm:grid-cols-2">{([{ title: 'Administrator', icon: 'terminal', body: 'Kelola terminal, akun, armada, perjalanan, berita, dan konten beranda.' }, { title: 'Operator bus', icon: 'bus', body: 'Atur armada dan perjalanan milik sendiri, pasang perangkat GPS, dan laporkan kedatangan.' }] as const).map(item => <div key={item.title} className={`${card} p-5`}><span className="grid size-11 place-items-center rounded-xl bg-mint text-pine"><Icon name={item.icon}/></span><h2 className="mt-3 font-display text-lg font-extrabold">{item.title}</h2><p className="mt-1 text-sm text-moss">{item.body}</p></div>)}</div>
    </div>}</main> : <main key={page} className="min-h-[65vh] animate-fade">
      {home && <section className="relative isolate flex min-h-[calc(100svh-7.2rem)] overflow-hidden bg-[#071a3d] text-white">
        <div aria-hidden className="absolute inset-0 -z-30 bg-[radial-gradient(70%_80%_at_72%_58%,#1d4694_0%,#0d2a62_42%,#071a3d_80%)]"/>
        {media.some(m => m.kind === 'hero') && slides.map((src, i) => <img key={i} src={src} alt="" aria-hidden className={`absolute inset-0 -z-20 size-full object-cover opacity-0 mix-blend-luminosity transition-opacity duration-1000 ${i === slide % slides.length ? '!opacity-[.14]' : ''}`}/>)}
        <div aria-hidden className="hero-batik pointer-events-none absolute inset-0 -z-10 !opacity-[.07]"/>
        <div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 -z-10 h-1/3 bg-linear-to-t from-[#050f27] to-transparent"/>
        <div aria-hidden className="pointer-events-none absolute right-[8%] bottom-[16%] -z-10 h-24 w-[62%] rounded-[50%] bg-[radial-gradient(closest-side,#f0b44c55,transparent)] blur-2xl max-lg:right-[-10%] max-lg:w-[110%]"/>
        <span aria-hidden className="pointer-events-none absolute inset-x-0 bottom-[14%] -z-10 select-none text-center font-serif text-[clamp(60px,13.2vw,230px)] leading-none font-extrabold tracking-[.04em] text-transparent [-webkit-text-stroke:1px_#ffffff2a] max-sm:bottom-[22%] max-sm:text-[15.5vw]">TERMINAL</span>
        <Suspense fallback={null}><Bus3D className="absolute inset-0 z-0"/></Suspense>
        <div className={`${section} pointer-events-none relative z-10 flex flex-col justify-start py-10 sm:py-14 lg:py-16`}>
          <p className="animate-rise mb-6 inline-flex w-fit items-center gap-3 text-xs font-bold tracking-[.14em] text-gold uppercase sm:tracking-[.22em]"><i className="h-px w-10 bg-gold/80"/>{copy.eyebrow}</p>
          <h1 style={{ animationDelay: '90ms' }} className="animate-rise max-w-[640px] font-serif text-[48px] leading-[1.02] font-semibold tracking-[-.01em] text-pretty sm:text-[66px] lg:text-[82px]">{copy.headline.split(' ').map((w, i, all) => i === all.length - 1 ? <em key={i} className="font-semibold text-gold italic">{w}</em> : w + ' ')}</h1>
          <p style={{ animationDelay: '180ms' }} className="animate-rise mt-5 max-w-[440px] text-[15px] leading-[1.75] text-blue-100/90 sm:text-base">{copy.description}</p>
          <div style={{ animationDelay: '270ms' }} className="animate-rise pointer-events-auto mt-8 flex flex-wrap items-center gap-3">
            <a href="#pelacakan" className="group inline-flex min-h-12 items-center gap-2 rounded-full bg-linear-to-b from-[#f6c766] to-[#e0a23a] px-5 text-sm sm:px-6 font-extrabold text-[#0b2149] shadow-[0_14px_30px_-12px_#f0b44ccc,inset_0_1px_0_#ffffff66] transition duration-200 hover:-translate-y-0.5 hover:brightness-105"><Icon name="pin" size={17}/> Peta pelacakan <Icon name="arrow" size={17} className="transition-transform duration-300 group-hover:translate-x-1"/></a>
            <a href="#terminal" className="inline-flex min-h-12 items-center gap-2 rounded-full border border-white/30 px-5 text-sm font-bold sm:px-6 text-white backdrop-blur transition duration-200 hover:border-white/60 hover:bg-white/10">Cari terminal</a>
          </div>
        </div>
        <p className="pointer-events-none absolute right-5 bottom-4 z-10 hidden text-[11px] tracking-[.18em] text-blue-200/60 uppercase sm:block">Seret bus untuk memutar</p>
      </section>}
      {!home && <div className={`${section} pt-7`}><div className="batik-panel rounded-2xl px-6 py-8 sm:px-9 sm:py-10">
        <div className="relative max-w-xl">
          <p className="animate-rise inline-flex items-center gap-2.5 text-xs font-extrabold tracking-[.18em] text-amber-300 uppercase"><i className="h-px w-8 bg-amber-300/80"/>Layanan penumpang</p>
          <h1 style={{ animationDelay: '80ms' }} className="animate-rise mt-2.5 font-display text-3xl font-extrabold tracking-tight text-white sm:text-[42px] sm:leading-[1.08]">{nav.find(n => n[1] === page)?.[0]}</h1>
          <p style={{ animationDelay: '170ms' }} className="animate-rise mt-3 max-w-md text-sm leading-relaxed text-blue-100 sm:text-[15px]">{page === 'pelacakan' ? 'Periksa posisi terakhir yang dilaporkan oleh perangkat GPS.' : page === 'terminal' ? 'Cari terminal berdasarkan nama atau kota, lalu periksa laporan kedatangan.' : 'Ikuti informasi terminal dan panduan perjalanan antarkota.'}</p>
        </div>
        <svg className="batik-route" viewBox="0 0 420 150" fill="none" aria-hidden="true">
          <path className="route-line" d="M8 118 C 78 118 96 46 176 62 S 290 128 336 76 S 392 26 414 34" stroke="#cfe0ff" strokeOpacity=".55" strokeWidth="1.6" strokeDasharray="3 7" strokeLinecap="round"/>
          {[[8, 118], [176, 62], [336, 76]].map(([x, y]) => <g key={x}><circle cx={x} cy={y} r="9" stroke="#f0b44c" strokeOpacity=".55"/><circle cx={x} cy={y} r="3.4" fill="#f0b44c"/></g>)}
          <g className="route-dot"><circle r="11" fill="#f0b44c" fillOpacity=".22"/><circle r="4.4" fill="#ffd98a"/><animateMotion dur="9s" repeatCount="indefinite" path="M8 118 C 78 118 96 46 176 62 S 290 128 336 76 S 392 26 414 34"/></g>
        </svg>
      </div></div>}
      {!home && <div className={`${section} mt-5 grid gap-5 pb-10 lg:grid-cols-[minmax(0,1.8fr)_minmax(290px,1fr)]`}>
        {(home || page === 'pelacakan') && <section className={`${card} min-w-0 p-4 sm:p-5`}>
          <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
            <Heading tag="PEMANTAUAN ARMADA" title="Peta Pelacakan Bus" detail="Lihat posisi terakhir armada dan lokasi terminal."/>
            <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1.5 text-xs font-extrabold ${source === 'live' ? 'bg-mint text-pine' : 'bg-[#fff0d9] text-[#75410e]'}`}><span className="size-2 rounded-full bg-current"/>{source === 'live' ? 'Data langsung' : source === 'stale' ? 'Koneksi terputus' : source === 'loading' ? 'Memeriksa koneksi' : 'Data contoh'}</span>
          </div>
          <div className="mb-3 flex flex-wrap gap-2" aria-label="Filter peta">{([['all','Semua'], ['bus','Bus'], ['terminal','Terminal']] as const).map(([value,label]) => <button key={value} aria-pressed={filter === value} onClick={() => setFilter(value)} className={filter === value ? button : outline}>{label}</button>)}</div>
          {page === 'pelacakan' && <div className="mb-3 grid gap-3 rounded-xl bg-wash p-3 sm:grid-cols-2">
            <label className="grid gap-1 text-sm font-bold">Dari terminal<select className={field} value={routeFrom} onChange={e => { setRouteFrom(e.target.value); setFocus(null) }}><option value="">Semua terminal asal</option>{optionPlaces}</select></label>
            <label className="grid gap-1 text-sm font-bold">Ke terminal<select className={field} value={routeTo} onChange={e => { setRouteTo(e.target.value); setFocus(null) }}><option value="">Semua terminal tujuan</option>{optionPlaces}</select></label>
            {(routeFrom || routeTo) && <div className="grid gap-2 text-sm sm:col-span-2">
              {rFrom && rTo && rFrom.id !== rTo.id && <p className="text-moss">Jarak garis lurus sekitar {Math.round(distance(rFrom, rTo))} km (garis putus-putus di peta, bukan jalur jalan).</p>}
              {!routeTrips.length && <p className="text-moss">Belum ada bus untuk rute ini.</p>}
              <ul className="grid max-h-56 gap-2 overflow-y-auto">{routeTrips.map(t => { const bus = data.buses.find(b => b.id === t.bus_id), pos = data.positions.find(p => p.bus_id === t.bus_id); return <li key={t.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-white p-3"><div><strong>{bus?.name ?? 'Bus'}</strong><p className="text-moss">{placeName(t.origin_id)} → {placeName(t.destination_id)}</p><p className="text-moss">{statuses[t.status]} · berangkat {dateTime(t.departure_at)}</p></div>{pos && t.status === 'moving' && <button type="button" className={outline} onClick={() => { setFilter('all'); setFocus({ id: pos.bus_id, lat: pos.lat, lng: pos.lng, kind: 'stop', name: bus?.name ?? 'Bus', city: '' }) }}>Lihat posisi</button>}</li> })}</ul>
            </div>}
          </div>}
          <FleetMap route={page === 'pelacakan' && rFrom && rTo && rFrom.id !== rTo.id ? [rFrom, rTo] : null} places={places} buses={data.buses} positions={data.positions} focus={focus} mode={filter}/>
          <div className="mt-3 flex flex-wrap gap-x-5 gap-y-2 text-sm text-moss"><span className="flex items-center gap-2"><Art kind="bus" size={22}/> Bus aktif</span><span className="flex items-center gap-2"><Art kind="terminal" size={22}/> Terminal / perhentian</span><span className="flex items-center gap-2"><i className="size-3 rounded-full bg-slate-400"/> Posisi lama (abu-abu)</span></div>
        </section>}
        {page === 'pelacakan' && <aside className={`${card} min-w-0 p-4 sm:p-5`}><Heading tag="POSISI TERAKHIR" title="Armada terpantau" detail="Pilih bus untuk menyorot posisi di peta."/><div className="mt-3 grid gap-2">{data.positions.length ? data.positions.map(position => {
          const name = data.buses.find(bus => bus.id === position.bus_id)?.name ?? 'Bus'
          return <button key={position.bus_id} className="flex min-h-11 w-full items-center gap-3 rounded-xl border border-line p-3 text-left transition duration-200 hover:border-blue-300 hover:bg-mint" onClick={() => { setFilter('bus'); setFocus({ id: position.bus_id, lat: position.lat, lng: position.lng, kind: 'stop', name, city: '' }) }}><span className="grid size-10 shrink-0 place-items-center rounded-lg bg-amber-50"><Art kind="bus" size={30}/></span><span className="min-w-0 flex-1 text-sm"><strong>{name}</strong><span className="mt-0.5 block text-moss">{isFresh(position) ? 'Diperbarui' : 'Posisi lama'} · {dateTime(position.recorded_at)}</span></span><Icon name="chevron" size={16}/></button>
        }) : <p className="text-sm text-moss">Belum ada posisi yang dilaporkan perangkat GPS.</p>}</div><button className={`${outline} mt-4 w-full`} onClick={openAlerts}><Icon name="bell" size={17}/> Notifikasi kedatangan</button></aside>}
        {(home || page === 'berita') && <aside className={`${card} p-4 sm:p-5 ${home ? '' : 'lg:col-span-2'}`}>
          <Heading tag="KABAR TERMINAL" title="Berita & Informasi" detail="Informasi untuk perjalanan Anda."/>
          <div className={home ? 'mt-3 divide-y divide-line' : 'mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3'}>{!articles.length && <p className="py-4 text-sm text-moss">Belum ada berita yang diterbitkan.</p>}{articles.slice(0, home ? 3 : undefined).map(a => <button key={a.id} className={`flex w-full gap-3 text-left hover:text-pine ${home ? 'items-center py-3' : 'flex-col overflow-hidden rounded-xl border border-line pb-4'}`} onClick={() => setView(a)}><Photo src={a.photo || `/images/terminal-${a.image}.webp`} alt="" className={home ? 'h-[67px] w-[78px] shrink-0 rounded-lg object-cover' : 'h-42 w-full object-cover'}/><span className={`min-w-0 flex-1 ${home ? '' : 'px-4'}`}><span className="text-xs font-extrabold text-pine">{a.category}</span><span className="mt-1 block text-sm leading-snug font-extrabold">{a.title}</span><span className="mt-1 block text-sm text-moss">{new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(a.created_at))}</span></span>{home && <Icon name="chevron" size={16}/>}</button>)}</div>
          {home && <a href="#berita" className={`${outline} mt-3 w-full`}>Lihat semua berita <Icon name="arrow" size={16}/></a>}
        </aside>}
        {(home || page === 'terminal') && <section className={`${card} min-w-0 p-4 sm:p-5 lg:col-span-2`}>
          <div className="flex flex-wrap items-center justify-between gap-3"><Heading tag="DIREKTORI TERMINAL" title="Terminal & Kedatangan" detail="Temukan terminal dan lihat bus yang sudah melaporkan kedatangan."/><button className={outline} onClick={openAlerts}><Icon name="locate" size={17}/> Terminal terdekat</button></div>
          {!home && <label className="mt-4 grid max-w-md gap-1 text-sm font-bold">Cari terminal<input className={field} type="search" placeholder="Contoh: Yogyakarta" value={terminalQuery} onChange={e => setTerminalQuery(e.target.value)}/></label>}
          <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{(home ? places.filter(p => p.kind === 'terminal').slice(0,4) : directory).map(p => <button key={p.id} className={`flex items-center gap-3 rounded-xl border border-line px-3 py-3 text-left hover:bg-mint ${lift}`} onClick={() => { setTerminal(p.id); setFocus(p); setView('alerts') }}><span className="grid size-10 shrink-0 place-items-center rounded-lg bg-mint"><Art kind="terminal" size={30}/></span><span className="min-w-0"><strong className="block text-sm">{p.name}</strong><span className="text-sm text-moss">{p.city}</span></span></button>)}</div>
          {!places.some(p => p.kind === 'terminal') ? <p className="mt-4 text-sm text-moss">Belum ada terminal terdaftar.</p> : !directory.length && !home && <p className="mt-4 text-sm text-moss">Tidak ada terminal yang cocok.</p>}
          {home && <a href="#terminal" className={`${outline} mt-4`}>Buka direktori terminal <Icon name="arrow" size={16}/></a>}
        </section>}
      </div>}
    </main>}
    <footer className="footer-batik py-5 text-sm text-blue-100"><div className={`${section} flex flex-wrap items-center justify-between gap-x-5 gap-y-2`}><span className="font-display font-extrabold text-white">Sistem Terminal Indonesia Terintegrasi</span><span className="text-xs text-blue-200/70">Model bus 3D: <a className="underline hover:text-white" href="https://sketchfab.com/3d-models/indonesian-bus-adiputro-jetbus-6b9a78061dd34b2596f65f5fbd76bd97" target="_blank" rel="noreferrer">Indonesian Bus Adiputro Jetbus</a> oleh Muhamad Mirza Arrafi, <a className="underline hover:text-white" href="http://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noreferrer">CC BY 4.0</a></span></div></footer>
    <CustomerService />
    {toast && <div role="status" className="animate-rise fixed right-4 bottom-4 z-[600] flex max-w-[calc(100vw-2rem)] items-center gap-3 rounded-xl border border-line bg-white p-3 text-sm font-bold shadow-[0_20px_44px_-16px_#0b214988]"><Icon name="bell"/>{toast}<button className={`${outline} !px-2.5`} aria-label="Tutup notifikasi" onClick={() => setToast('')}><Icon name="close" size={16}/></button></div>}
    {view === 'account' && <Dialog title={account ? 'Akun Anda' : registering ? 'Daftar akun' : 'Masuk ke akun'} close={() => setView(null)}>
      {account ? <div className="grid gap-3 text-sm"><div className="rounded-xl bg-wash p-4"><p className="break-words font-bold">{profile?.name ?? 'Akun Terminal Indonesia'}</p><p role="status" className="mt-1 text-moss">{profile ? `${roleNames[profile.role]} · Aktif` : profileStatus}</p></div>{canManage && <a href="#kelola" onClick={() => setView(null)} className={button}>Buka panel {profile && roleNames[profile.role]}</a>}<button className={outline} disabled={authBusy} onClick={signOut}>Keluar</button></div> : <>
        <p className="mb-4 text-sm leading-relaxed text-moss">{registering ? 'Buat akun penumpang dengan email dan kata sandi.' : 'Masuk untuk menggunakan fitur khusus akun dan membuka panel sesuai peran Anda.'}</p>
        <form key={String(registering)} onSubmit={auth} className="grid gap-3">
          {registering && <label className="grid gap-1 text-sm font-bold">Nama lengkap<input className={field} name="name" autoComplete="name" maxLength={80} required/></label>}
          <label className="grid gap-1 text-sm font-bold">Email<input className={field} name="email" type="email" autoComplete="username" maxLength={254} required/></label>
          <label className="grid gap-1 text-sm font-bold">Kata sandi<input className={field} name="password" type="password" autoComplete={registering ? 'new-password' : 'current-password'} minLength={12} maxLength={72} required/>{registering && <span className="font-medium text-moss">Gunakan minimal 12 karakter.</span>}</label>
          <button disabled={authBusy} className={button}>{authBusy ? 'Memproses…' : registering ? 'Buat akun' : 'Masuk'}</button>
        </form>
        <button className={`${outline} mt-3 w-full`} disabled={authBusy} onClick={() => { setAuthMessage(''); setRegistering(!registering) }}>{registering ? 'Sudah punya akun? Masuk' : 'Belum punya akun? Daftar'}</button>
      </>}
      {authMessage && <p role="status" className="mt-3 rounded-lg bg-wash p-3 text-sm">{authMessage}</p>}
    </Dialog>}
    {view === 'alerts' && <Dialog title="Terminal & notifikasi kedatangan" close={() => setView(null)}>
      <div className="grid gap-3"><p className="text-sm text-moss">Gunakan lokasi untuk mencari terminal terdekat. Notifikasi memantau terminal dalam radius 30 km selama halaman ini terbuka.</p><div className="flex flex-wrap gap-2"><button className={outline} onClick={() => locate(false)}><Icon name="locate" size={16}/> Gunakan lokasi</button><button className={button} onClick={() => alerts ? setAlerts(false) : locate(true)}><Icon name="bell" size={16}/>{alerts ? 'Nonaktifkan notifikasi' : 'Aktifkan notifikasi'}</button></div>
      {locMessage && <p role="status" className="text-sm">{locMessage}</p>}{loc && nearest && <p className="text-sm text-moss">Terdekat: {nearest.name} · {distance(nearest, loc).toFixed(1)} km{notificationTerminal ? '' : ' (di luar radius notifikasi)'}</p>}{source !== 'live' && <p className="text-sm text-moss">Notifikasi kedatangan hanya berjalan saat data langsung tersedia.</p>}
      <label className="text-sm font-bold">Terminal<select className={field} value={activeTerminal?.id ?? ''} onChange={e => setTerminal(e.target.value)}><option value="">Pilih terminal</option>{places.filter(p => p.kind === 'terminal').map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
      {activeTerminal && <>{listTrips(arrivals)}<a href="#pelacakan" className={outline} onClick={() => { setFilter('all'); setFocus(activeTerminal); setView(null) }}>Lihat terminal di peta <Icon name="arrow" size={16}/></a></>}</div>
    </Dialog>}
    {view === 'routes' && <Dialog title="Hasil pencarian perjalanan" close={() => setView(null)}>
      {origin === destination ? <p className="text-sm">Pilih terminal asal dan tujuan yang berbeda.</p> : <div className="grid gap-3"><p className="flex flex-wrap items-center gap-2 text-sm font-bold">{from?.name}<Icon name="arrow" size={16}/>{to?.name}</p>{source !== 'live' && <p className="text-sm text-moss">Data contoh, bukan jadwal atau tarif aktual.</p>}{listTrips(matched)}</div>}
    </Dialog>}
    {typeof view === 'object' && view && <Dialog title={view.title} close={() => setView(null)}><Photo src={view.photo || `/images/terminal-${view.image}.webp`} alt="" className="mb-4 h-44 w-full rounded-xl object-cover"/><p className="whitespace-pre-wrap text-sm leading-relaxed text-moss">{view.body}</p></Dialog>}
  </div>
}
