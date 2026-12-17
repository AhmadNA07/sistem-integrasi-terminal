# Menyiapkan Sistem Terminal Indonesia Terintegrasi

## Database dan login

1. Di **Supabase → SQL Editor → New query**, tempel seluruh isi **satu** file berikut, lalu klik **Run**:
   - **Belum pernah memasang skema terminal:** [`terminal.sql`](terminal.sql). File ini sudah mencakup login database, peran, armada, perjalanan, terminal, GPS, berita, dan pengaturan.
   - **Sudah memasang skema terminal versi lama, tetapi belum punya login database baru:** [`terminal-accounts.sql`](terminal-accounts.sql). File ini memperbarui login tanpa menghapus data operasional.
   - **Sudah pernah menjalankan `terminal-accounts.sql`:** tidak perlu menjalankan SQL lagi. `terminal-auth0.sql` dan `terminal-otp.sql` tidak digunakan untuk alur ini.
   - Jika instalasi gagal karena `devices` atau `estimate_usage` sudah ada, buka **New query** dan gunakan `terminal.sql` terbaru. Instalasi baru memakai `terminal_private.terminal_gps_devices` dan `terminal_private.terminal_fare_estimate_quota`, tanpa mengubah tabel lama. Jika installer melaporkan skema terminal sudah terpasang, ikuti jalur upgrade di atas.
2. Deploy ulang **`make-server-e0cbfb34`** dari Make settings atau CLI: `supabase functions deploy make-server-e0cbfb34 --project-ref <project-ref> --no-verify-jwt`. Pengaturan `verify_jwt = false` diperlukan karena login ini tidak memakai Supabase Auth atau Auth0. Edge Function memverifikasi sesi sendiri melalui database. `SUPABASE_SERVICE_ROLE_KEY` tersedia di lingkungan Edge Functions Supabase; jangan salin ke frontend atau perangkat GPS.
3. Daftar lewat **Masuk → Belum punya akun? Daftar**. Akun baru selalu berperan sebagai User. Untuk menyiapkan Admin pertama, gunakan SQL Editor setelah memastikan email yang baru Anda daftarkan. Jangan memberi peran hanya berdasarkan klaim email dari pihak lain; alamat email tidak diverifikasi pada alur ini.

   ```sql
   update public.terminal_profiles p
   set role = 'admin'
   from terminal_private.accounts a
   where p.id = a.profile_id and a.email = lower(trim('EMAIL_YANG_BARU_ANDA_DAFTARKAN'));
   ```

4. Masuk kembali dan buka **menu akun → Buka panel → Akun** untuk memberi peran PO Bus atau menonaktifkan akun. Profil lama dan data armadanya tetap tersimpan. Akun Auth0/Supabase Auth lama **tidak** otomatis dapat masuk atau mewarisi peran; rekonsiliasi kepemilikan secara manual jika diperlukan.

Email, hash bcrypt kata sandi, dan hash token sesi tersimpan di skema privat. Sesi berlaku 8 jam, dicabut saat berhasil keluar atau saat akun dinonaktifkan, dan token aktif tersimpan di sesi tab browser. Kebijakan database memeriksa token dan peran untuk setiap perubahan. PO Bus hanya dapat mengubah armada dan perjalanan miliknya. Untuk produksi, audit auth kustom dan siapkan penanganan pemulihan kata sandi serta verifikasi kepemilikan email sebelum membuka pendaftaran publik.

## Peta, GPS, dan estimasi

- **Peta:** Leaflet + OpenStreetMap, tanpa API key. Tile publik OpenStreetMap mengikuti [kebijakan penggunaan tile](https://operations.osmfoundation.org/policies/tiles/), tanpa jaminan ketersediaan. Untuk trafik tinggi, atur penyedia tile yang sesuai atau host sendiri.
- **GPS:** Di **menu akun → Buka panel → Armada & GPS**, pilih **Pasang / reset GPS**. Token ditampilkan sekali; reset menggantikan token lama. Perangkat atau gateway mengirimkan koordinat melalui HTTPS:

  ```http
  POST https://<project-ref>.supabase.co/rest/v1/rpc/terminal_report_gps
  apikey: <publishable-or-anon-key>
  Content-Type: application/json

  {
    "device_token": "<token-khusus-bus>",
    "latitude": -6.2074,
    "longitude": 106.9501
  }
  ```

  `true` berarti posisi diterima; `false` berarti token/koordinat tidak valid atau belum lewat lima detik sejak laporan sebelumnya. Posisi lebih dari 15 menit ditandai lama. Perangkat dengan protokol TCP/vendor memerlukan gateway penerjemah.
- **Kedatangan:** Operator bisa melaporkan terminal tujuan melalui panel perjalanan. Notifikasi bekerja saat halaman terbuka dan data langsung tersedia, untuk terminal terdekat dalam radius 30 km. Browser dapat meminta izin lokasi dan notifikasi.
- **CS AI:** Simpan `OPENROUTER_API_KEY` sebagai **Edge Function secret**, lalu deploy ulang `make-server-e0cbfb34`. CS bisa dipakai tanpa login, dibatasi 8 pesan per menit per IP dan 1000 per hari per instance (hitungan di memori, jadi pasang juga batas biaya di OpenRouter). Jika AI tidak tersedia, CS memakai jawaban otomatis sederhana.

Sebelum rilis, uji daftar/masuk/keluar, sesi kedaluwarsa, akun nonaktif, akses antar-PO, GPS anonim, peta, dan CS AI pada deployment Supabase sebenarnya. Jangan gunakan preview Make untuk data pribadi produksi.
