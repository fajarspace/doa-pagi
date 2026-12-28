// Menjalankan bot/check.js dari tombol "Cek server": memastikan Chromium bisa
// menyala dan membuka Zoom di server ini, tanpa masuk ke meeting mana pun.
const path = require("path");
const { spawn } = require("child_process");
const { killChrome } = require("./chrome-process");
const { LEAN_NODE } = require("./limits");

const TIMEOUT_MS = 5 * 60 * 1000;
const check = { running: false, ok: null, output: "", finishedAt: null };

function startCheck() {
  if (check.running) throw new Error("Pengecekan sedang berjalan.");
  Object.assign(check, { running: true, ok: null, output: "", finishedAt: null });
  const proc = spawn(process.execPath, [...LEAN_NODE.args, path.join(process.cwd(), "bot", "check.js")], {
    env: { ...process.env, ...LEAN_NODE.env },
    stdio: ["ignore", "pipe", "pipe"],
    timeout: TIMEOUT_MS,
    killSignal: "SIGKILL",
  });
  const append = (d) => {
    check.output = (check.output + d).slice(-4000);
  };
  proc.stdout.on("data", append);
  proc.stderr.on("data", append);
  proc.on("error", (e) => append(`\nTIDAK LOLOS: ${e.message}`));
  proc.on("close", (code, signal) => {
    killChrome("cek"); // kalau proses cek mati sebelum sempat menutup browsernya
    if (signal) append(`\nTIDAK LOLOS: proses dihentikan server (${signal}), bisa karena batas RAM atau waktu.`);
    Object.assign(check, { running: false, ok: code === 0, finishedAt: Date.now() });
  });
}

module.exports = { check, startCheck };
