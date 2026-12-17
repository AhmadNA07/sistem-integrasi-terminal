import { useEffect, useRef, useState, type FormEvent } from 'react'
import { db } from './terminal-data'
import { button, field, outline } from './terminal-ui'

export type OtpSession = {
  idToken: string
  expiresAt: number
  user: { sub: string; email: string; email_verified: true; name: string; nickname?: string }
}

export function OtpLogin({ onVerified }: { onVerified: (session: OtpSession) => void }) {
  const [email, setEmail] = useState('')
  const [code, setCode] = useState('')
  const [sent, setSent] = useState(false)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [cooldown, setCooldown] = useState(0)
  const codeInput = useRef<HTMLInputElement>(null)
  const emailInput = useRef<HTMLInputElement>(null)
  const mounted = useRef(false)
  const pending = useRef(false)
  useEffect(() => { mounted.current = true; return () => { mounted.current = false } }, [])
  useEffect(() => { (sent ? codeInput.current : emailInput.current)?.focus() }, [sent])
  useEffect(() => {
    if (!cooldown) return
    const timer = window.setInterval(() => {
      if (Date.now() >= cooldown) setCooldown(0)
    }, 500)
    return () => window.clearInterval(timer)
  }, [cooldown])

  const request = async (verify: boolean) => {
    if (pending.current || (!verify && cooldown)) return
    pending.current = true
    setBusy(true); setMessage('')
    try {
      const normalizedEmail = email.trim().toLowerCase()
      const route = verify ? 'verify-otp' : 'send-otp'
      const { data, error } = await db.functions.invoke(`make-server-e0cbfb34/${route}`, {
        body: verify ? { email: normalizedEmail, otp: code } : { email: normalizedEmail },
      })
      if (!mounted.current) return
      if (error) {
        const response = error.context
        const details = response instanceof Response ? await response.json().catch(() => null) : null
        if (!mounted.current) return
        if (details?.error === 'invalid_otp') {
          setMessage('Kode salah atau sudah kedaluwarsa. Periksa email terbaru atau kirim ulang kode.')
          codeInput.current?.select()
        } else if (details?.error === 'rate_limited') {
          setMessage('Terlalu banyak permintaan. Tunggu sebelum mencoba lagi.')
          if (!verify) setCooldown(Date.now() + 45_000)
        } else if (details?.error === 'use_hosted_login') {
          setMessage('Akun ini memerlukan verifikasi tambahan. Gunakan opsi Masuk di Auth0.')
        } else if (details?.error === 'account_inactive') {
          setMessage('Akun ini dinonaktifkan. Hubungi Admin.')
        } else if (details?.error === 'invalid_input') {
          setMessage(verify ? 'Masukkan kode 6 digit yang benar.' : 'Masukkan alamat email yang valid.')
        } else setMessage('Layanan OTP tidak tersedia saat ini. Coba lagi atau masuk di Auth0.')
        return
      }
      if (verify && data?.idToken && data?.user?.sub && data.expiresAt > Date.now()) {
        onVerified(data as OtpSession)
      } else if (!verify && data?.accepted) {
        setEmail(normalizedEmail); setCode(''); setSent(true); setCooldown(Date.now() + 45_000)
        setMessage('Jika alamat email dapat digunakan, kode akan dikirim. Periksa kotak masuk dan folder spam.')
        codeInput.current?.focus()
      } else setMessage('Layanan OTP mengembalikan respons yang tidak valid. Coba lagi.')
    } catch {
      if (mounted.current) setMessage('Tidak dapat menghubungi layanan OTP. Periksa koneksi dan coba lagi.')
    } finally {
      pending.current = false
      if (mounted.current) setBusy(false)
    }
  }
  const submit = (event: FormEvent<HTMLFormElement>) => { event.preventDefault(); void request(sent) }
  return <form onSubmit={submit} className="grid gap-3 text-sm">
    {sent ? <>
      <p className="break-words text-moss">Masukkan kode 6 digit yang dikirim ke <strong>{email}</strong>.</p>
      <label className="grid gap-1 font-bold">Kode verifikasi
        <input ref={codeInput} name="otp" className={`${field} text-center font-mono !text-lg tracking-[.35em]`}
          required inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6}
          value={code} onChange={e => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} />
      </label>
      <button className={button} disabled={busy || code.length !== 6}>{busy ? 'Memproses…' : 'Verifikasi & masuk'}</button>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={outline} disabled={busy || !!cooldown} onClick={() => void request(false)}>Kirim ulang kode</button>
        <button type="button" className={outline} disabled={busy} onClick={() => { setSent(false); setCode(''); setMessage('') }}>Ganti email</button>
      </div>
      {!!cooldown && <p className="text-moss">Kode dapat diminta ulang setelah jeda 45 detik.</p>}
    </> : <>
      <p className="text-moss">Masuk dengan kode sekali pakai dari Auth0. Tidak perlu kata sandi.</p>
      <label className="grid gap-1 font-bold">Alamat email
        <input ref={emailInput} className={field} name="email" type="email" autoComplete="email" maxLength={254} required value={email} onChange={e => setEmail(e.target.value)}/>
      </label>
      <button className={button} disabled={busy || !!cooldown}>{busy ? 'Mengirim…' : 'Kirim kode ke email'}</button>
      {!!cooldown && <p className="text-moss">Tunggu hingga jeda pengiriman selesai.</p>}
    </>}
    {message && <p role="status" className="rounded-lg bg-wash p-3 text-ink">{message}</p>}
  </form>
}
