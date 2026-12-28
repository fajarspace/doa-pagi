# Bot Doa Pagi

Satu proses Node (`app.js`) berisi dua bagian:

- **Penjadwal** — pada hari dan jam yang diatur menjalankan `bot/join.js`, yang
  join Zoom lewat Chromium headless (kamera & mic mati).
- **Next.js** — status di `/`, screenshot di `/shots`, pengaturan di
  `/pengaturan`, dan `/api/status` untuk monitor.

Penjadwal tidak bergantung pada web: kalau build Next.js rusak, bot tetap join.
App harus terus hidup dan bisa menjalankan Chromium, jadi tidak bisa dipasang di
Vercel/Netlify.

## Deploy di Hostinger (Node.js)

- Node: **22** (minimal 22.13, untuk SQLite bawaannya). Pilih di pengaturan build
  hPanel. Dengan Node 20 build sengaja gagal dan versi lama tetap online.
- Build: `npm run build`
- Framework: Next.js. Hostinger selalu mem-build mode *standalone* dan menjalankan
  servernya sendiri, jadi entry file dan `npm start` diabaikan. Penjadwal menyala
  dari `src/instrumentation.js`; file bot ikut ter-deploy karena didaftarkan di
  `next.config.mjs`. File baru yang dipakai bot harus berada di `bot/`, `lib/`,
  atau `vendor/`.
- Environment variables:

| Nama | Isi |
| --- | --- |
| `ADMIN_PASSWORD` | Password halaman Pengaturan, minimal 8 huruf |
| `DATA_DIR` | `/home/USER/doa-pagi-data`, di luar folder kode |
| `APP_URL` | `https://doapagi.store`, supaya app tidak ditidurkan saat sepi |

`PORT` tidak perlu diisi kalau hosting sudah mengaturnya.

Setelah deploy, buka `/pengaturan`:

1. Klik **Cek server**. Harus muncul `LOLOS`.
2. Isi jadwal, link undangan, dan nama, lalu **Simpan**.
3. Lihat baris paling bawah di halaman status.
   `self-ping … (ok …)` berarti app dijaga tetap bangun. Kalau tertulis
   `HTTP 403`, pemeriksaan browser di CDN Hostinger menolak ping itu: longgarkan
   di hPanel, atau app bisa dimatikan saat sepi dan bot ikut mati.
4. Setelah ping `ok`, monitor gratis (mis. UptimeRobot) ke `/api/status` tiap 5
   menit bisa memberi tahu Anda kalau app mati.

Jangan jalankan app di dua tempat pada jam jadwal, termasuk `npm run dev` di
laptop: tiap salinan akan join sendiri-sendiri.

## Pengaturan

Perubahan di `/pengaturan` berlaku tanpa restart, disimpan di `doa-pagi.db`
dalam `DATA_DIR`, dan menang atas `ZOOM_*`, `DISPLAY_NAME`, serta `DURATION_MIN`.
Halaman status dan screenshot bisa dibuka tanpa login.

## Menguji

- **Cek server** di `/pengaturan` atau `npm run check` — tanpa masuk meeting.
- **Uji join sekarang** — masuk meeting sekitar 1 menit. Dari terminal:
  `npm run test-join`.
- `npm test` — tes logika jadwal, login, dan pembacaan layar Zoom.

## Kalau bot tidak hadir

Buka halaman status. Riwayat menuliskan alasan tiap sesi, dan `/shots`
memperlihatkan layar Zoom saat itu. Percobaan yang gagal atau terputus (crash,
restart, deploy) diulang otomatis sampai 5 menit sebelum sesi berakhir.

| Pesan | Tindakan |
| --- | --- |
| Belum diisi: … | Lengkapi di `/pengaturan` |
| Library sistem kurang / Chromium gagal menyala | Hosting tidak mendukung Chromium; pindah ke server dengan akses root |
| Kemungkinan RAM server habis | Naikkan paket hosting |
| Zoom tidak mengizinkan bot | Join sendiri. Zoom melarang bot di meeting itu, jadi sesi ini tidak diulang |
| Jatah proses hosting habis | Paket Business dibatasi 120 proses+thread untuk semua situs. Matikan app lain, restart app ini, atau naik ke paket Cloud |
| App sempat mati … menit | Hosting mematikan app saat sepi; pastikan self-ping `ok` |
| Passcode ditolak Zoom | Undangan berganti; tempel link baru di `/pengaturan` |
| Form nama tidak muncul / join tidak diproses | Lihat `/shots`; bisa jadi Zoom meminta verifikasi manual |
