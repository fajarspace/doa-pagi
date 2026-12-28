// Titik masuk app: satu proses yang menjalankan penjadwal bot DAN server Next.js.
//   npm start    → production
//   npm run dev  → sama, tapi halaman web dalam mode pengembangan
//
// Penjadwal dinyalakan lebih dulu dan tidak bergantung pada web: kalau build
// Next.js rusak atau port bentrok, bot tetap join sesuai jadwal.
process.chdir(__dirname);
const dev = process.argv.includes("--dev");
process.env.NODE_ENV = dev ? "development" : "production";

const http = require("http");
const { loadEnv } = require("./lib/env");
loadEnv();
const { log } = require("./lib/log");
const { startScheduler } = require("./lib/scheduler");

startScheduler();

const PORT = process.env.PORT || 3001;

async function startWeb() {
  const next = require("next");
  const app = next({ dev, dir: __dirname });
  await app.prepare();
  const handle = app.getRequestHandler();
  const server = http.createServer((req, res) => handle(req, res));
  server.on("listening", () => log(`Web siap di http://localhost:${PORT}`));
  server.on("error", (e) => {
    log(`Web gagal memakai port ${PORT} (${e.code}) — dicoba lagi 30 detik lagi. Penjadwal tetap jalan.`);
    setTimeout(() => server.listen(PORT), 30000);
  });
  server.listen(PORT);
}

startWeb().catch((e) => {
  log(`Web gagal menyala: ${e.message}. Penjadwal tetap jalan; perbaiki dengan "npm run build" lalu restart.`);
});
