import { useEffect, useRef, useState, type FormEvent } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { dateTime, defaultCopy, roleNames, shrink, statuses, type Media, type Profile } from './terminal-data'
import { button, outline, field, Icon, type IconName } from './terminal-ui'
import { GpsTracker } from './terminal-gps'

const tabs = ['Perjalanan', 'Armada & GPS', 'Pelacak GPS', 'Terminal', 'Berita', 'Tampilan', 'Akun'] as const
type Tab = typeof tabs[number]
type Row = { id: string | number; [key: string]: string | number | boolean | null }
type Input = { key: string; label: string; kind?: 'number' | 'datetime-local' | 'textarea' | 'select'; options?: [string, string][]; optional?: boolean; step?: string; min?: number; max?: number }
const table: Record<Tab, string> = { Perjalanan: 'terminal_trips', 'Armada & GPS': 'terminal_buses', 'Pelacak GPS': '', Terminal: 'terminal_places', Berita: 'terminal_articles', Tampilan: 'terminal_settings', Akun: 'terminal_profiles' }
const tabIcons: Record<Tab, IconName> = { Perjalanan: 'clock', 'Armada & GPS': 'bus', 'Pelacak GPS': 'radio', Terminal: 'terminal', Berita: 'calendar', Tampilan: 'menu', Akun: 'account' }
const tabDetails: Record<Tab, string> = { Perjalanan: 'Atur jadwal, tarif, dan laporan kedatangan.', 'Armada & GPS': 'Kelola unit bus dan token perangkat GPS.', 'Pelacak GPS': 'Kirim posisi bus dari HP ini ke peta pelacakan secara langsung.', Terminal: 'Kelola terminal, titik perhentian, dan koordinatnya.', Berita: 'Informasi publik dan pengumuman untuk operator.', Tampilan: 'Ubah teks beranda, logo, dan gambar dashboard.', Akun: 'Tetapkan peran dan akses untuk akun yang sudah terdaftar.' }
const roleOptions = Object.entries(roleNames) as [string, string][]
const statusOptions = Object.entries(statuses) as [string, string][]
const localDate = (value: string) => { const d = new Date(value); return new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,16) }

function MediaManager({ db, media, reload }: { db: SupabaseClient; media: Media[]; reload: () => Promise<void> }) {
  const [msg, setMsg] = useState(''), [busy, setBusy] = useState(false)
  const logo = media.find(m => m.kind === 'logo'), heroes = media.filter(m => m.kind === 'hero')
  const statDefs: [string, string, IconName][] = [['bus', 'Bus terpantau', 'bus'], ['terminal', 'Terminal terdaftar', 'terminal'], ['trip', 'Perjalanan aktif', 'clock'], ['arrival', 'Kedatangan tercatat', 'pin']]
  const run = async (job: () => Promise<{ error: unknown } | void>, ok: string) => {
    setBusy(true); setMsg('')
    try { const r = await job(); if (r && r.error) throw r.error; setMsg(ok); await reload() }
    catch { setMsg('Gambar tidak tersimpan. Pastikan supabase/terminal-media.sql sudah dijalankan, file berupa gambar, dan dashboard maksimal 6 gambar.') }
    finally { setBusy(false) }
  }
  const upload = (kind: 'logo' | 'hero', file?: File) => file && run(async () => {
    const data = await shrink(file, kind === 'logo' ? 256 : 1400, kind === 'logo' ? 0.9 : 0.78)
    if (kind === 'logo') await db.from('terminal_media').delete().eq('kind', 'logo')
    return db.from('terminal_media').insert({ kind, data })
  }, kind === 'logo' ? 'Logo diganti.' : 'Gambar dashboard ditambahkan.')
  const remove = (id: string) => run(async () => db.from('terminal_media').delete().eq('id', id), 'Gambar dihapus.')
  const uploadStat = (key: string, file?: File) => file && run(async () => {
    const data = await shrink(file, 160, 0.9)
    await db.from('terminal_media').delete().eq('kind', 'stat').eq('label', key)
    return db.from('terminal_media').insert({ kind: 'stat', label: key, data })
  }, 'Ikon ringkasan diganti.')
  const removeStat = (key: string) => run(async () => db.from('terminal_media').delete().eq('kind', 'stat').eq('label', key), 'Ikon dikembalikan ke bawaan.')
  return <div className="grid gap-4 rounded-xl bg-wash p-4">
    <div><h3 className="font-display text-lg font-extrabold">Logo</h3><p className="text-sm text-moss">Tampil di pojok kiri atas. Disarankan gambar persegi atau PNG transparan.</p>
      <div className="mt-2 flex flex-wrap items-center gap-3">{logo ? <img src={logo.data} alt="Logo saat ini" className="size-16 rounded-xl border border-line bg-white object-contain p-1"/> : <span className="grid size-16 place-items-center rounded-xl border border-dashed border-line bg-white text-pine"><Icon name="bus" size={26}/></span>}
        <label className={`${outline} cursor-pointer`}>{logo ? 'Ganti logo' : 'Unggah logo'}<input type="file" accept="image/*" hidden disabled={busy} onChange={e => { upload('logo', e.target.files?.[0]); e.target.value = '' }}/></label>
        {logo && <button className={outline} disabled={busy} onClick={() => remove(logo.id)}>Pakai logo bawaan</button>}</div></div>
    <div><h3 className="font-display text-lg font-extrabold">Gambar dashboard ({heroes.length}/6)</h3><p className="text-sm text-moss">Beberapa gambar tampil bergantian di beranda. Tanpa gambar, foto bawaan dipakai.</p>
      <div className="mt-2 grid grid-cols-2 gap-3 sm:grid-cols-3">{heroes.map(h => <div key={h.id} className="overflow-hidden rounded-xl border border-line bg-white"><img src={h.data} alt="Gambar dashboard" className="h-24 w-full object-cover"/><button className="min-h-11 w-full text-sm font-bold text-[#b42318] hover:bg-red-50" disabled={busy} onClick={() => remove(h.id)}>Hapus</button></div>)}</div>
      {heroes.length < 6 && <label className={`${button} mt-3 cursor-pointer`}>Tambah gambar<input type="file" accept="image/*" hidden disabled={busy} onChange={e => { upload('hero', e.target.files?.[0]); e.target.value = '' }}/></label>}</div>
    <div><h3 className="font-display text-lg font-extrabold">Ikon ringkasan beranda</h3><p className="text-sm text-moss">Ganti ikon pada kartu "Bus terpantau", "Terminal terdaftar", dan sejenisnya dengan gambar sendiri.</p>
      <div className="mt-2 grid grid-cols-2 gap-3 sm:grid-cols-4">{statDefs.map(([key, name, icon]) => {
        const current = media.find(m => m.kind === 'stat' && m.label === key)
        return <div key={key} className="rounded-xl border border-line bg-white p-3 text-center">
          <span className="mx-auto grid size-12 place-items-center overflow-hidden rounded-xl bg-mint text-pine">{current ? <img src={current.data} alt="" className="size-full object-cover"/> : <Icon name={icon} size={22}/>}</span>
          <p className="mt-2 text-xs font-bold text-moss">{name}</p>
          <div className="mt-2 flex flex-col gap-1">
            <label className="min-h-9 cursor-pointer rounded-lg border border-line text-xs font-bold text-pine hover:bg-mint grid place-items-center">Ganti<input type="file" accept="image/*" hidden disabled={busy} onChange={e => { uploadStat(key, e.target.files?.[0]); e.target.value = '' }}/></label>
            {current && <button type="button" className="min-h-9 rounded-lg text-xs font-bold text-[#b42318] hover:bg-red-50" disabled={busy} onClick={() => removeStat(key)}>Bawaan</button>}
          </div>
        </div>
      })}</div></div>
    {msg && <p role="status" className="rounded-lg bg-mint p-3 text-sm">{msg}</p>}
  </div>
}

export function Manage({ db, profile, refresh, media, reloadMedia }: { db: SupabaseClient; profile: Profile; refresh: () => Promise<void>; media: Media[]; reloadMedia: () => Promise<void> }) {
  const admin = profile.role === 'admin'
  const [tab, setTab] = useState<Tab>('Perjalanan')
  const [records, setRecords] = useState<Record<string, Row[]>>({})
  const [edit, setEdit] = useState<Row | null>(null)
  const [feedback, setFeedback] = useState('')
  const [busy, setBusy] = useState(false)
  const [gpsToken, setGpsToken] = useState('')
  const [trackerToken, setTrackerToken] = useState('')
  const gps = tab === 'Pelacak GPS'
  const [queryText, setQueryText] = useState('')
  const [tripStatus, setTripStatus] = useState('')
  const editor = useRef<HTMLFormElement>(null)
  const [photo, setPhoto] = useState<string | null | undefined>(undefined)
  useEffect(() => { setPhoto(undefined) }, [edit, tab])
  const pickPhoto = async (file?: File) => {
    if (!file) return
    try { const data = await shrink(file, 1200, 0.78); if (data.length > 900000) throw new Error(); setPhoto(data) }
    catch { setFeedback('Gambar tidak bisa dipakai. Pilih file gambar lain yang lebih kecil.') }
  }
  const remove = async (row: Row, name: string) => {
    const trips = (records.Perjalanan ?? [])
    const buses = (records['Armada & GPS'] ?? []).filter(b => b.operator_id === row.id)
    const linked = tab === 'Armada & GPS' ? trips.filter(t => t.bus_id === row.id).length
      : tab === 'Terminal' ? trips.filter(t => [t.origin_id, t.destination_id, t.current_terminal_id].includes(String(row.id))).length
      : tab === 'Akun' ? buses.length : 0
    const extra = linked ? ` ${linked} ${tab === 'Akun' ? 'bus beserta perjalanannya' : 'perjalanan terkait'} ikut terhapus.` : ''
    if (!window.confirm(`Hapus "${name}"?${extra} Data tidak bisa dikembalikan.`)) return
    setBusy(true); setFeedback('')
    const { data, error } = await db.from(table[tab]).delete().eq('id', row.id).select('id')
    setBusy(false)
    if (error || !data?.length) { setFeedback('Data tidak terhapus. Jalankan supabase/terminal-hapus-berita.sql lalu coba lagi.'); return }
    setEdit(null); setFeedback('Data dihapus.'); await Promise.all([load(), refresh()])
  }
  const resetCopy = async () => {
    if (!window.confirm('Hapus teks beranda ini dan kembali ke teks bawaan?')) return
    const { error } = await db.from('terminal_settings').upsert({ id: 1, ...defaultCopy })
    if (error) { setFeedback('Teks tidak dapat dikembalikan.'); return }
    setFeedback('Teks bawaan dipakai kembali.'); await Promise.all([load(), refresh()])
  }
  useEffect(() => { if (edit) editor.current?.querySelector<HTMLElement>('input, select, textarea')?.focus() }, [edit])
  const load = async () => {
    const allowed = (admin ? tabs : tabs.filter(t => !['Tampilan','Akun'].includes(t))).filter(t => t !== 'Pelacak GPS')
    const entries = await Promise.all(allowed.map(async t => {
      let query = db.from(table[t]).select('*')
      if (!admin && t === 'Armada & GPS') query = query.eq('operator_id', profile.id)
      if (!admin && t === 'Berita') query = query.eq('published', true)
      if (t === 'Perjalanan') query = query.order('departure_at', { ascending: false })
      const { data, error } = await query
      return { t, data: (data ?? []) as Row[], error }
    }))
    setRecords(Object.fromEntries(entries.map(x => [x.t, x.data])))
    if (entries.some(x => x.error)) setFeedback('Sebagian data gagal dimuat. Periksa koneksi dan pastikan skema SQL telah dijalankan.')
  }
  useEffect(() => { void load() }, [db, profile.id, admin])
  const busRows = records['Armada & GPS'] ?? []
  const placeRows = records.Terminal ?? []
  const options = (rows: Row[], key = 'name'): [string,string][] => rows.map(r => [String(r.id), String(r[key])])
  const fields: Record<Tab, Input[]> = {
    Perjalanan: [
      { key: 'bus_id', label: 'Unit bus', kind: 'select', options: options(busRows) },
      { key: 'origin_id', label: 'Asal', kind: 'select', options: options(placeRows) },
      { key: 'destination_id', label: 'Tujuan', kind: 'select', options: options(placeRows) },
      { key: 'departure_at', label: 'Jadwal keberangkatan', kind: 'datetime-local' },
      { key: 'arrival_at', label: 'Jadwal tiba', kind: 'datetime-local' },
      { key: 'status', label: 'Status', kind: 'select', options: statusOptions },
      { key: 'current_terminal_id', label: 'Terminal saat ini (wajib jika status Tiba)', kind: 'select', options: options(placeRows.filter(r => r.kind === 'terminal')), optional: true },
      { key: 'fare', label: 'Tarif operator (Rp)', kind: 'number', min: 0, max: 100000000, optional: true },
    ],
    'Armada & GPS': [
      ...(admin ? [{ key: 'operator_id', label: 'Akun PO Bus', kind: 'select' as const, options: options((records.Akun ?? []).filter(r => r.role === 'po_bus' && r.active)) }] : []),
      { key: 'name', label: 'Nama bus' }, { key: 'plate', label: 'Nomor polisi' }, { key: 'service', label: 'Kelas layanan' }, { key: 'info', label: 'Informasi dan fasilitas bus', kind: 'textarea', optional: true },
    ],
    Terminal: [
      { key: 'name', label: 'Nama titik' }, { key: 'city', label: 'Kota / kabupaten' }, { key: 'kind', label: 'Jenis titik', kind: 'select', options: [['terminal','Terminal'],['stop','Titik keberhentian']] },
      { key: 'lat', label: 'Lintang', kind: 'number', min: -90, max: 90, step: 'any' }, { key: 'lng', label: 'Bujur', kind: 'number', min: -180, max: 180, step: 'any' },
    ],
    Berita: [
      { key: 'title', label: 'Judul' }, { key: 'category', label: 'Kategori' }, { key: 'body', label: 'Isi berita', kind: 'textarea' },
      { key: 'audience', label: 'Audiens', kind: 'select', options: [['public','Publik dan PO Bus'],['po_bus','Khusus PO Bus']] },
      { key: 'image', label: 'Foto bawaan (jika tanpa upload)', kind: 'select', options: [['0','Interior terminal'],['1','Bus antarkota'],['2','Eksterior terminal']] },
      { key: 'published', label: 'Publikasi', kind: 'select', options: [['false','Draf'],['true','Terbit']] },
    ],
    'Pelacak GPS': [],
    Tampilan: [{ key: 'eyebrow', label: 'Label halaman' }, { key: 'headline', label: 'Judul utama' }, { key: 'description', label: 'Deskripsi utama', kind: 'textarea' }],
    Akun: [{ key: 'role', label: 'Peran', kind: 'select', options: roleOptions }, { key: 'active', label: 'Akses akun', kind: 'select', options: [['true','Aktif'],['false','Nonaktif']] }],
  }
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const form = new FormData(e.currentTarget)
    const row: Record<string, unknown> = {}
    for (const f of fields[tab]) {
      const value = String(form.get(f.key) ?? '').trim()
      row[f.key] = f.kind === 'datetime-local' ? new Date(value).toISOString() : ['published','active'].includes(f.key) ? value === 'true' : f.kind === 'number' || f.key === 'image' ? value ? Number(value) : null : value || (f.key === 'info' ? '' : null)
    }
    if (tab === 'Armada & GPS' && !admin) row.operator_id = profile.id
    if (tab === 'Tampilan') row.id = 1
    if (tab === 'Berita' && photo !== undefined) row.photo = photo
    if (tab === 'Perjalanan' && (row.origin_id === row.destination_id || String(row.arrival_at) < String(row.departure_at) || (row.status === 'arrived' && !row.current_terminal_id))) {
      setFeedback('Periksa asal, tujuan, jadwal, dan terminal saat ini.'); return
    }
    setBusy(true); setFeedback('')
    const base = db.from(table[tab])
    const response = tab === 'Tampilan' ? await base.upsert(row) : edit?.id ? await base.update(row).eq('id', edit.id).select('id').single() : await base.insert(row)
    setBusy(false)
    if (response.error) setFeedback('Data tidak tersimpan. Periksa isian, data duplikat, dan hak akses.')
    else { setFeedback('Perubahan berhasil disimpan.'); setEdit(null); await Promise.all([load(), refresh()]) }
  }
  const register = async (id: string) => {
    setFeedback(''); setGpsToken(''); setBusy(true)
    const { data, error } = await db.rpc('terminal_register_device', { bus: id })
    setBusy(false)
    if (error) setFeedback('Perangkat tidak dapat didaftarkan. Periksa akses Anda.')
    else setGpsToken(String(data))
  }
  const rows = tab === 'Perjalanan' && !admin ? (records[tab] ?? []).filter(r => busRows.some(b => b.id === r.bus_id)) : records[tab] ?? []
  const rowName = (row: Row) => String(row.title ?? row.name ?? busRows.find(b => b.id === row.bus_id)?.name ?? 'Bus')
  const visibleRows = rows.filter(row => {
    const route = [rowName(row), row.plate, row.city, row.category, row.id, ...placeRows.filter(p => p.id === row.origin_id || p.id === row.destination_id).map(p => p.name)].join(' ')
    return route.toLocaleLowerCase('id').includes(queryText.trim().toLocaleLowerCase('id')) && (tab !== 'Perjalanan' || !tripStatus || row.status === tripStatus)
  })
  const scopedTrips = (records.Perjalanan ?? []).filter(r => admin || busRows.some(b => b.id === r.bus_id))
  const overview = [{ name: 'Unit armada', value: busRows.length, icon: 'bus' }, { name: 'Perjalanan aktif', value: scopedTrips.filter(r => r.status === 'moving').length, icon: 'clock' }, { name: 'Laporan tiba', value: scopedTrips.filter(r => r.status === 'arrived').length, icon: 'pin' }, ...(admin ? [{ name: 'Akun aktif', value: (records.Akun ?? []).filter(r => r.active).length, icon: 'account' }] : [])]
  const writable = !gps && (admin || tab === 'Perjalanan' || tab === 'Armada & GPS')
  return <div className="grid gap-5">
    <header className="flex flex-wrap items-end justify-between gap-4 rounded-2xl bg-[#102b57] p-5 text-white sm:p-7"><div><p className="text-xs font-extrabold tracking-widest text-blue-100 uppercase">Ruang pengelola</p><h1 className="mt-2 font-display text-3xl font-extrabold">Panel {roleNames[profile.role]}</h1><p className="mt-2 text-sm text-blue-100">{admin ? 'Pantau dan kelola layanan terminal dari satu tempat.' : 'Kelola armada sendiri, perjalanan, dan laporan kedatangan.'}</p></div><a href="#beranda" className={outline}>Kembali ke beranda</a></header>
    <div className={`grid grid-cols-2 gap-3 ${admin ? 'lg:grid-cols-4' : 'sm:grid-cols-3'}`}>{overview.map(metric => <div key={metric.name} className="flex flex-wrap items-center gap-3 rounded-xl border border-line bg-white p-4"><span className="grid size-10 shrink-0 place-items-center rounded-lg bg-mint text-pine"><Icon name={metric.icon as IconName}/></span><div><p className="font-display text-xl font-extrabold">{metric.value}</p><p className="text-sm font-semibold text-moss">{metric.name}</p></div></div>)}</div>
    <div className="grid items-start gap-4 lg:grid-cols-[210px_minmax(0,1fr)]">
    <nav className="flex flex-wrap gap-2 rounded-2xl border border-line bg-white p-3 lg:grid" aria-label="Bagian panel pengelola">{tabs.filter(t => admin || !['Terminal','Tampilan','Akun'].includes(t)).map(t => <button key={t} className={`${tab === t ? 'bg-mint text-pine' : 'text-moss hover:bg-wash'} flex min-h-11 items-center gap-2 rounded-lg px-3 text-left text-sm font-bold`} aria-pressed={tab === t} onClick={() => { setTab(t); setEdit(null); setFeedback(''); setGpsToken(''); setQueryText(''); setTripStatus('') }}><Icon name={tabIcons[t]} size={17}/>{t}</button>)}</nav>
    <section className="grid min-w-0 gap-4 rounded-2xl border border-line bg-white p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="font-display text-2xl font-extrabold">{tab}</h2><p className="mt-1 text-sm text-moss">{tabDetails[tab]}</p></div>{writable && !['Tampilan','Akun'].includes(tab) && <button className={button} onClick={() => { setEdit({ id: '' }); setFeedback(''); setGpsToken('') }}>Tambah data</button>}</div>
      {tab !== 'Tampilan' && !gps && <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,210px)]"><input type="search" aria-label={`Cari dalam ${tab}`} value={queryText} onChange={e => setQueryText(e.target.value)} className={field} placeholder={`Cari ${tab.toLocaleLowerCase('id')}…`}/>{tab === 'Perjalanan' && <select className={field} aria-label="Status perjalanan" value={tripStatus} onChange={e => setTripStatus(e.target.value)}><option value="">Semua status</option>{statusOptions.map(([value,label]) => <option key={value} value={value}>{label}</option>)}</select>}</div>}
      {tab === 'Armada & GPS' && <p className="text-sm text-moss">Setiap bus memiliki satu token perangkat. Mendaftarkan ulang GPS langsung mencabut token sebelumnya.</p>}
      {feedback && <p role="status" className="rounded-lg bg-mint p-3 text-sm">{feedback}</p>}
      {gpsToken && <div className="rounded-lg bg-mint p-3 text-sm"><strong>Token perangkat (ditampilkan sekali)</strong><p className="my-2 break-all font-mono">{gpsToken}</p><div className="flex flex-wrap gap-2"><button className={outline} onClick={() => { setTrackerToken(gpsToken); setGpsToken(''); setFeedback(''); setTab('Pelacak GPS') }}><Icon name="radio" size={16}/> Kirim lokasi dari HP ini</button><button className={outline} onClick={async () => { try { await navigator.clipboard.writeText(gpsToken); setFeedback('Token disalin.') } catch { setFeedback('Salin token secara manual.') } }}>Salin token</button></div><p className="mt-2 text-moss">Pasang token pada layanan GPS yang mengirim data ke RPC <code>terminal_report_gps</code>. Jangan bagikan token.</p></div>}
      {writable && (edit || tab === 'Tampilan') && <form ref={editor} key={`${tab}:${edit?.id ?? rows[0]?.headline ?? 'default'}:${edit?.status ?? ''}`} onSubmit={submit} className="grid gap-3 rounded-xl bg-wash p-4 sm:grid-cols-2">
        {fields[tab].map(f => {
          const current = tab === 'Tampilan' ? rows[0] ?? defaultCopy : edit
          const value = String((current as Row | null)?.[f.key] ?? (['image','fare'].includes(f.key) ? '' : f.options?.[0]?.[0] ?? ''))
          return <label className={`grid content-start gap-1 text-sm font-bold ${f.kind === 'textarea' ? 'sm:col-span-2' : ''}`} key={f.key}>{f.label}
            {f.kind === 'select' ? <select className={field} name={f.key} defaultValue={f.optional && !edit?.[f.key] ? '' : value} required={!f.optional}><option value="">{f.optional ? 'Tidak ada' : 'Pilih'}</option>{f.options?.map(([v,l]) => <option key={v} value={v}>{l}</option>)}</select> : f.kind === 'textarea' ? <textarea className={field} name={f.key} defaultValue={value} rows={3} required={!f.optional} maxLength={f.key === 'body' ? 10000 : f.key === 'description' ? 260 : 1000}/> : <input className={field} name={f.key} type={f.kind ?? 'text'} defaultValue={f.kind === 'datetime-local' && value ? localDate(value) : value} step={f.step} min={f.min} max={f.max} required={!f.optional} maxLength={f.key === 'headline' ? 85 : f.key === 'eyebrow' ? 50 : 120}/>}
          </label>
        })}
        {tab === 'Berita' && (() => { const shown = photo === undefined ? String(edit?.photo ?? '') : photo ?? ''; return <div className="grid gap-2 text-sm font-bold sm:col-span-2">Upload gambar berita
          {shown && <img src={shown} alt="Pratinjau gambar berita" className="h-40 w-full max-w-sm rounded-lg object-cover"/>}
          <input type="file" accept="image/*" className={field} onChange={e => { void pickPhoto(e.target.files?.[0]); e.target.value = '' }}/>
          {shown && <button type="button" className={outline} onClick={() => setPhoto(null)}>Hapus gambar</button>}
        </div> })()}
        <div className="flex flex-wrap gap-2 sm:col-span-2">{tab === 'Tampilan' && <button type="button" className={outline} onClick={resetCopy}>Hapus teks (pakai bawaan)</button>}<button className={button} disabled={busy}>Simpan perubahan</button>{tab !== 'Tampilan' && <button type="button" className={outline} onClick={() => setEdit(null)}>Batal</button>}</div>
      </form>}
      {tab === 'Tampilan' && admin && <MediaManager db={db} media={media} reload={reloadMedia}/>}
      {gps && <GpsTracker token={trackerToken}/>}
      {tab !== 'Tampilan' && !gps && (!visibleRows.length ? <p className="text-sm text-moss">{rows.length ? 'Tidak ada data yang cocok dengan filter.' : 'Belum ada data untuk bagian ini.'}</p> : <ul className="divide-y divide-line">
        {visibleRows.map(row => {
          const name = rowName(row)
          return <li key={row.id} className="flex flex-wrap items-center justify-between gap-2 py-3"><div className="min-w-0 flex-1 text-sm"><strong className="break-words">{name}</strong><p className="mt-1 break-words text-moss">
            {tab === 'Perjalanan' ? `${placeRows.find(p => p.id === row.origin_id)?.name ?? 'Asal'} → ${placeRows.find(p => p.id === row.destination_id)?.name ?? 'Tujuan'} · ${statuses[row.status as keyof typeof statuses]} · Jadwal tiba ${dateTime(String(row.arrival_at))}` : tab === 'Akun' ? `${roleNames[row.role as keyof typeof roleNames]} · ${row.active ? 'Aktif' : 'Nonaktif'} · ${row.id}` : `${row.plate ?? row.city ?? row.category ?? ''}${row.published === false ? ' · Draf' : ''}`}
          </p>{!writable && row.body && <p className="mt-2 whitespace-pre-wrap break-words text-moss">{row.body}</p>}</div><div className="flex flex-wrap gap-2">
            {writable && !(tab === 'Akun' && row.id === profile.id) && <button className={outline} aria-label={`Ubah ${name}`} onClick={() => { setEdit(row); setGpsToken(''); setFeedback('') }}>Ubah</button>}
            {writable && !(tab === 'Akun' && row.id === profile.id) && <button className={`${outline} !text-[#b42318]`} disabled={busy} aria-label={`Hapus ${name}`} onClick={() => remove(row, name)}>Hapus</button>}
            {tab === 'Perjalanan' && row.status === 'moving' && <button className={outline} onClick={() => { setEdit({ ...row, status: 'arrived', current_terminal_id: placeRows.some(p => p.id === row.destination_id && p.kind === 'terminal') ? row.destination_id : null }); setFeedback('Tinjau terminal kedatangan, lalu simpan perubahan.') }}>Laporkan tiba</button>}
            {tab === 'Armada & GPS' && <button className={outline} disabled={busy} onClick={() => register(String(row.id))}><Icon name="radio" size={16}/> Pasang / reset GPS</button>}
          </div></li>
        })}
      </ul>)}
    </section>
    </div>
  </div>
}
