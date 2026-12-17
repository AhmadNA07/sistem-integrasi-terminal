import { createClient } from '@supabase/supabase-js'
import { projectId, publicAnonKey } from '../utils/supabase/info'

const endpoint = `https://${projectId}.supabase.co`
export const db = createClient(endpoint, publicAnonKey, { accessToken: async () => null })
export const createAccountDb = (token: string) => createClient(endpoint, publicAnonKey, { accessToken: async () => null, global: { headers: { 'x-terminal-session': token } } })
export type AccountSession = { token: string; profileId: string; expiresAt: string }
export type Role = 'user' | 'po_bus' | 'admin'
export type Place = { id: string; name: string; city: string; kind: 'terminal' | 'stop'; lat: number; lng: number }
export type Bus = { id: string; operator_id: string; name: string; plate: string; service: string; info: string }
export type Trip = { id: string; bus_id: string; origin_id: string; destination_id: string; current_terminal_id: string | null; departure_at: string; arrival_at: string; arrived_at?: string | null; status: 'scheduled' | 'moving' | 'arrived'; fare: number | null }
export type Position = { bus_id: string; lat: number; lng: number; recorded_at: string }
export type Article = { id: string; title: string; category: string; body: string; audience: 'public' | 'po_bus'; image: number; photo?: string | null; published: boolean; created_at: string }
export type Profile = { id: string; name: string; role: Role; active: boolean }
export type Copy = { eyebrow: string; headline: string; description: string }
export const defaultCopy: Copy = { eyebrow: 'LAYANAN TRANSPORTASI NASIONAL', headline: 'Perjalanan bus, lebih terencana.', description: 'Temukan rute antarkota, cek posisi bus, dan pantau kedatangan di terminal tujuan. Semua dalam satu tempat.' }
const relative = (minutes: number) => new Date(Date.now() + minutes * 60_000).toISOString()
export const examples = {
  places: [
    { id: 'pulo', name: 'Terminal Pulo Gebang', city: 'Jakarta Timur', kind: 'terminal', lat: -6.2074, lng: 106.9501 },
    { id: 'giri', name: 'Terminal Giwangan', city: 'Yogyakarta', kind: 'terminal', lat: -7.8342, lng: 110.3913 },
    { id: 'leuwi', name: 'Terminal Leuwipanjang', city: 'Bandung', kind: 'terminal', lat: -6.9461, lng: 107.5933 },
    { id: 'tirtonadi', name: 'Terminal Tirtonadi', city: 'Surakarta', kind: 'terminal', lat: -7.553, lng: 110.8211 },
  ] as Place[],
  buses: [
    { id: 'bus1', operator_id: 'demo', name: 'Harapan Jaya', plate: 'AG 7812 US', service: 'Eksekutif', info: 'AC, reclining seat, dan bagasi.' },
    { id: 'bus2', operator_id: 'demo', name: 'Sinar Jaya', plate: 'B 7281 TGD', service: 'Executive Plus', info: 'AC dan pengisian daya USB.' },
    { id: 'bus3', operator_id: 'demo', name: 'Primajasa', plate: 'B 7523 FGA', service: 'Ekonomi AC', info: 'Layanan antarkota.' },
  ] as Bus[],
  trips: [
    { id: 't1', bus_id: 'bus1', origin_id: 'pulo', destination_id: 'giri', current_terminal_id: null, departure_at: relative(-100), arrival_at: relative(240), status: 'moving', fare: 235000 },
    { id: 't2', bus_id: 'bus2', origin_id: 'pulo', destination_id: 'leuwi', current_terminal_id: 'pulo', departure_at: relative(45), arrival_at: relative(210), status: 'scheduled', fare: 115000 },
    { id: 't3', bus_id: 'bus3', origin_id: 'leuwi', destination_id: 'pulo', current_terminal_id: 'pulo', departure_at: relative(-190), arrival_at: relative(-10), arrived_at: relative(-9), status: 'arrived', fare: 105000 },
  ] as Trip[],
  positions: [
    { bus_id: 'bus1', lat: -6.708, lng: 108.558, recorded_at: relative(-2) },
  ] as Position[],
  articles: [
    { id: 'a1', title: 'Terminal Pulo Gebang: layanan dan fasilitas', category: 'Terminal', image: 0, created_at: relative(-1440), audience: 'public', published: true, body: 'Terminal Pulo Gebang melayani keberangkatan bus antarkota dari Jakarta Timur. Datang lebih awal untuk mencari loket operator dan menyiapkan dokumen perjalanan.' },
    { id: 'a2', title: 'Panduan memilih bus antarkota', category: 'Panduan', image: 1, created_at: relative(-4320), audience: 'public', published: true, body: 'Bandingkan jadwal, kelas, dan fasilitas bus. Periksa terminal asal dan tujuan serta konfirmasi tarif langsung ke operator sebelum berangkat.' },
    { id: 'a3', title: 'Kenali Terminal Giwangan Yogyakarta', category: 'Terminal', image: 2, created_at: relative(-8640), audience: 'public', published: true, body: 'Terminal Giwangan menjadi salah satu pintu masuk Yogyakarta untuk penumpang bus antarkota. Periksa jadwal dan status kedatangan operator sebelum menjemput.' },
  ] as Article[],
}

export const rupiah = (amount: number) => new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', maximumFractionDigits: 0 }).format(amount)
export const dateTime = (date: string) => new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date(date))
export const roleNames: Record<Role, string> = { user: 'User', po_bus: 'PO Bus', admin: 'Admin' }
export const statuses = { scheduled: 'Terjadwal', moving: 'Dalam perjalanan', arrived: 'Tiba' }
export const isFresh = (pos: Position) => Date.now() - Date.parse(pos.recorded_at) < 15 * 60_000
export function distance(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const rad = Math.PI / 180
  const h = Math.sin((b.lat-a.lat)*rad/2)**2 + Math.cos(a.lat*rad)*Math.cos(b.lat*rad)*Math.sin((b.lng-a.lng)*rad/2)**2
  return 6371 * 2 * Math.asin(Math.min(1, Math.sqrt(h)))
}

export type Media = { id: string; kind: 'logo' | 'hero' | 'stat'; label?: string | null; data: string }
export const shrink = (file: File, max: number, quality: number) => new Promise<string>((ok, fail) => {
  const url = URL.createObjectURL(file), img = new Image()
  img.onload = () => {
    const r = Math.min(1, max / Math.max(img.width, img.height)), c = document.createElement('canvas')
    c.width = Math.round(img.width * r); c.height = Math.round(img.height * r)
    c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url); ok(c.toDataURL('image/webp', quality))
  }
  img.onerror = () => { URL.revokeObjectURL(url); fail(new Error('Gambar tidak dapat dibaca')) }
  img.src = url
})
