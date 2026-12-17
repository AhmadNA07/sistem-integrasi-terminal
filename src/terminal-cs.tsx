import { useEffect, useRef, useState, type FormEvent } from 'react'
import { db } from './terminal-data'

type Message = { role: 'user' | 'assistant'; content: string; local?: boolean }

const greeting = 'Halo! Saya CS Terminal Indonesia. Tanyakan soal bus, terminal, tiket, atau cara memakai web ini.'
const suggestions = ['Cara melacak bus?', 'Berapa tarif bus?', 'Cara cari terminal?']

// Jawaban cadangan saat layanan AI tidak bisa dihubungi, supaya CS tetap menjawab.
const answers: [RegExp, string][] = [
  [/lacak|posisi|gps|peta/i, 'Buka menu Pelacakan Bus, lalu pilih terminal asal dan tujuan. Peta menampilkan posisi terakhir yang dilaporkan GPS.'],
  [/tarif|harga|ongkos|tiket/i, 'Tarif yang dicatat operator muncul di hasil pencarian perjalanan. Untuk harga resmi dan pembelian tiket, hubungi loket atau PO bus.'],
  [/notif|kedatangan/i, 'Tekan tombol lonceng, izinkan lokasi, lalu aktifkan notifikasi. Halaman harus tetap terbuka.'],
  [/daftar|login|masuk|akun|sandi/i, 'Tekan tombol Masuk. Kalau belum punya akun, pilih "Belum punya akun? Daftar".'],
  [/terminal/i, 'Buka menu Terminal, lalu cari berdasarkan nama terminal atau kota.'],
  [/berita|info/i, 'Informasi terbaru ada di menu Berita.'],
  [/\bbu?s\b|\bpo\b|rute|jadwal|berangkat|perjalanan|bagasi|sleeper|eksekutif/i, 'Untuk detail itu, silakan cek menu Pelacakan Bus dan Terminal, atau tanyakan ke loket PO bus.'],
  [/halo|hai|hello|pagi|siang|sore|malam/i, greeting],
]
const fallback = (text: string) => answers.find(([pattern]) => pattern.test(text))?.[1]
  ?? 'Maaf, saya hanya bisa membantu seputar bus, terminal, perjalanan, dan web ini.'

export function CustomerService() {
  const [open, setOpen] = useState(false)
  const [messages, setMessages] = useState<Message[]>([])
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const end = useRef<HTMLDivElement>(null)

  useEffect(() => { end.current?.scrollIntoView({ block: 'nearest' }) }, [messages, busy, open])

  const send = async (question: string) => {
    const content = question.trim()
    if (!content || busy) return
    const next: Message[] = [...messages, { role: 'user', content }]
    setMessages(next); setText(''); setBusy(true)
    let reply: Message
    try {
      const { data, error } = await db.functions.invoke('make-server-e0cbfb34/chat', { body: { messages: next.slice(-8).map(m => ({ role: m.role, content: m.content.slice(0, 1000) })) }, signal: AbortSignal.timeout(25000) })
      if (error || !data?.reply) throw new Error('unavailable')
      reply = { role: 'assistant', content: data.reply }
    } catch {
      reply = { role: 'assistant', content: fallback(content), local: true }
    }
    setMessages([...next, reply]); setBusy(false)
  }
  const submit = (event: FormEvent) => { event.preventDefault(); void send(text) }

  return <div className="fixed right-4 bottom-[calc(1rem+env(safe-area-inset-bottom))] z-[550] flex flex-col items-end gap-3">
    {open && <section aria-label="Chat CS" className="flex h-[min(70dvh,520px)] w-[min(calc(100vw-2rem),370px)] flex-col overflow-hidden rounded-2xl border border-line bg-white text-ink shadow-[0_24px_60px_-18px_#0b2149aa]">
      <header className="bg-[#102b57] px-4 py-3 text-white"><p className="font-display font-extrabold">CS Terminal Indonesia</p><p className="text-xs text-blue-100">Asisten AI seputar bus dan terminal</p></header>
      <div role="log" className="flex-1 space-y-3 overflow-y-auto p-3 text-sm">
        <p className="mr-8 rounded-xl bg-wash p-3">{greeting}</p>
        {messages.map((m, i) => <div key={i} className={m.role === 'user' ? 'ml-8 rounded-xl bg-pine p-3 text-white' : 'mr-8 rounded-xl bg-wash p-3'}><p className="whitespace-pre-wrap break-words">{m.content}</p>{m.local && <p className="mt-1 text-xs text-moss">Jawaban otomatis, AI sedang tidak tersedia.</p>}</div>)}
        {busy && <p className="text-moss">Sedang mengetik…</p>}
        {!messages.length && <div className="flex flex-wrap gap-2">{suggestions.map(s => <button type="button" key={s} onClick={() => void send(s)} className="min-h-11 rounded-full border border-line px-3 font-bold hover:bg-wash">{s}</button>)}</div>}
        <div ref={end}/>
      </div>
      <form onSubmit={submit} className="flex gap-2 border-t border-line p-3">
        <input aria-label="Pertanyaan" value={text} onChange={e => setText(e.target.value)} maxLength={500} placeholder="Tulis pertanyaan…" className="min-h-11 min-w-0 flex-1 rounded-lg border border-line px-3 text-base"/>
        <button disabled={busy || !text.trim()} className="min-h-11 rounded-lg bg-pine px-4 text-sm font-bold text-white disabled:opacity-50">Kirim</button>
      </form>
    </section>}
    <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="min-h-12 rounded-full bg-gold px-5 font-extrabold text-[#102b57] shadow-lg">{open ? 'Tutup' : 'Tanya CS'}</button>
  </div>
}
