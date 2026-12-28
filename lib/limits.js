// Shared hosting membatasi jumlah proses + thread per akun (Hostinger Business:
// 120, dipakai bersama semua situs). Saat jatah habis Chromium tidak memberi
// error, hanya diam selamanya, jadi keadaannya diperiksa dari sini.
const fs = require("fs");
const { spawnSync } = require("child_process");

// Semua proses + thread milik akun ini; null kalau sistemnya tidak punya /proc.
function threadCount() {
  if (process.platform !== "linux") return null;
  let total = 0;
  for (const pid of fs.readdirSync("/proc").filter((d) => /^\d+$/.test(d))) {
    try {
      if (fs.statSync(`/proc/${pid}`).uid === process.getuid()) total += fs.readdirSync(`/proc/${pid}/task`).length;
    } catch {} // proses itu baru saja selesai
  }
  return total;
}

// Opsi untuk menjalankan skrip bot dengan thread Node seminimal mungkin.
const LEAN_NODE = { args: ["--v8-pool-size=1", "--disable-warning=ExperimentalWarning"], env: { UV_THREADPOOL_SIZE: "1" } };

const limitReached = () => spawnSync("true").error?.code === "EAGAIN";

const limitMessage = () =>
  `Jatah proses hosting habis (${threadCount() ?? "?"} terpakai), Chromium tidak bisa lanjut. ` +
  "Matikan app atau situs lain di paket ini, atau naikkan paketnya";

// Memanggil onFull kalau jatah habis terus selama sekitar 30 detik.
function watchLimit(onFull) {
  let hits = 0;
  const timer = setInterval(() => {
    hits = limitReached() ? hits + 1 : 0;
    if (hits < 3) return;
    clearInterval(timer);
    onFull(limitMessage());
  }, 10000);
  return () => clearInterval(timer);
}

module.exports = { LEAN_NODE, threadCount, limitReached, limitMessage, watchLimit };
