// Penjadwal internal: tiap 15 detik mengecek apakah ada sesi yang harus diikuti,
// lalu menjalankan bot/join.js sebagai proses terpisah. Tidak perlu cron.
const path = require("path");
const { spawn } = require("child_process");
const { log } = require("./log");
const { getSettings, settingsProblems } = require("./settings");
const { MINUTE, wib, currentSession, nextSession } = require("./schedule");
const store = require("./session-store");
const { check, startCheck } = require("./server-check");
const { killChrome, sweepOrphans } = require("./chrome-process");
const { LEAN_NODE } = require("./limits");

const TICK_MS = 15 * 1000;
const RETRY_DELAY_MS = 30 * 1000;
const GRACE_MS = 5 * MINUTE;
const TEST_MAX_MIN = 8; // bot keluar sendiri 1 menit setelah berhasil masuk
const GAP_MS = 60 * 1000;

let child = null;
// Dibaca halaman web lewat globalThis; app.js dan Next.js satu proses.
const info = { startedAt: null, lastTick: null, selfUrl: null, lastPing: null, pingMin: null };

function startJoin(session, previous) {
  const attempt = (previous?.attempts || 0) + 1;
  if (!store.claimAttempt(session.id, attempt)) return;

  const w = wib();
  log(
    `Sesi ${session.id} (${w.day} ${w.hhmm} WIB) — ` +
      (attempt === 1 ? "menjalankan bot" : `percobaan ke-${attempt}: ${previous.message}`),
  );
  if (check.running) killChrome("cek"); // jatah proses hosting tidak cukup untuk dua browser
  const proc = spawn(process.execPath, [...LEAN_NODE.args, path.join(process.cwd(), "bot", "join.js")], {
    env: {
      ...process.env,
      ...LEAN_NODE.env,
      BOT_SESSION_ID: session.id,
      BOT_ENDS_AT: String(session.end),
      BOT_KIND: session.kind,
    },
    stdio: ["ignore", "inherit", "pipe"],
  });
  child = { proc, session };
  store.writeSession(session.id, {
    kind: session.kind,
    status: "running",
    phase: "memulai",
    message: "Menyalakan browser",
    pid: proc.pid,
    attempts: attempt,
    startedAt: previous?.startedAt || Date.now(),
    endsAt: session.end,
  });

  let stderr = "";
  proc.stderr.on("data", (d) => {
    stderr = (stderr + d).slice(-1000);
    process.stderr.write(d);
  });
  proc.on("error", (e) => {
    stderr += e.message;
  });
  proc.on("close", (code, signal) => {
    child = null;
    killChrome(session.id);
    const state = store.readSession(session.id);
    if (state?.status === "running") {
      // Proses mati tanpa sempat melapor, mis. dibunuh kernel karena RAM habis.
      const reason = signal
        ? `Proses bot dihentikan paksa (${signal})${signal === "SIGKILL" ? " — kemungkinan RAM server habis" : ""}`
        : `Proses bot mati (exit ${code}) ${stderr.match(/^.*Error.*$/m)?.[0] || ""}`.trim();
      store.writeSession(session.id, { status: "failed", phase: "gagal", message: reason });
      log(reason);
    }
  });
}

// Hosting bisa mematikan app saat sepi tanpa jejak. Waktu hidup terakhir dicatat
// supaya jeda itu terlihat di log begitu app menyala lagi.
function reportDowntime() {
  const last = store.lastAlive();
  const gap = last ? Date.now() - last : 0;
  if (gap > GAP_MS) log(`App sempat mati ${Math.round(gap / MINUTE)} menit. Selama mati, jadwal tidak dijalankan.`);
}

function tick() {
  info.lastTick = Date.now();
  try {
    store.markAlive();
  } catch {} // disk penuh tidak boleh menghentikan jadwal
  if (child) {
    // Pengaman terakhir kalau bot macet total; bot sendiri juga punya batas waktu.
    if (Date.now() > child.session.end + GRACE_MS) {
      log(`Bot melewati batas waktu sesi ${child.session.id} — dihentikan paksa.`);
      child.proc.kill("SIGKILL");
    }
    return;
  }
  const session = currentSession(getSettings());
  if (!session) return;
  const state = store.readSession(session.id);
  if (store.isSettled(state) || store.isRunning(state)) return;
  if (state?.status === "failed" && Date.now() - state.updatedAt < RETRY_DELAY_MS) return;
  startJoin(session, state);
}

// Join sekarang juga untuk uji coba, dari tombol di /pengaturan. Tidak
// diulang kalau gagal; alasannya langsung terlihat di riwayat.
function startTest() {
  if (child) throw new Error("Bot sedang berjalan.");
  if (check.running) throw new Error("Pengecekan server sedang berjalan.");
  const [problem] = settingsProblems();
  if (problem) throw new Error(problem);

  const settings = getSettings();
  const now = Date.now();
  const current = currentSession(settings, now);
  const state = current && store.readSession(current.id);
  const next = nextSession(settings, now);
  if (
    (current && !store.isSettled(state)) ||
    (next && next.start - now < (TEST_MAX_MIN + 2) * MINUTE)
  ) {
    throw new Error("Sesi terjadwal sedang atau segera dimulai, uji coba ditunda dulu.");
  }
  const w = wib(now);
  const seconds = String(new Date(now).getUTCSeconds()).padStart(2, "0");
  startJoin(
    {
      id: `uji-${w.dateKey}-${w.hhmm.replace(":", "")}${seconds}`,
      kind: "uji",
      start: now,
      end: now + TEST_MAX_MIN * MINUTE,
    },
    null,
  );
}

// Keluarkan bot dari meeting. Sesi yang dihentikan tidak dicoba lagi.
function stopBot() {
  const running = store.listSessions().find((s) => store.isRunning(s));
  if (!running) throw new Error("Bot tidak sedang berjalan.");
  store.writeSession(running.id, { stopRequested: true });
  process.kill(running.pid, "SIGTERM");
}

function checkServer() {
  if (child) throw new Error("Bot sedang berjalan.");
  startCheck();
}

function safeTick() {
  try {
    tick();
  } catch (e) {
    log(`Penjadwal error: ${e.message}`);
  }
}

// Hosting yang menidurkan app saat sepi (shared hosting, Render free) dijaga tetap
// bangun dengan mem-ping URL publiknya sendiri. Aktif kalau APP_URL diisi.
function startSelfPing() {
  info.selfUrl = process.env.APP_URL || process.env.RENDER_EXTERNAL_URL || null;
  if (!info.selfUrl) return;
  info.pingMin = parseFloat(process.env.PING_MINUTES || "1") || 1;
  let previous = null;
  const ping = async () => {
    let result;
    try {
      const r = await fetch(info.selfUrl, { signal: AbortSignal.timeout(30000) });
      result = r.ok ? "ok" : `HTTP ${r.status}`;
    } catch (e) {
      result = `gagal (${e.cause?.code || e.message})`;
    }
    info.lastPing = `${result} ${wib().hhmm} WIB`;
    if (result !== previous) {
      log(result === "ok" ? "Self-ping ok, app dijaga tetap bangun." : `Self-ping ${result}: app bisa dimatikan hosting saat sepi.`);
    }
    previous = result;
  };
  setTimeout(ping, 5000); // beri waktu server web siap dulu
  setInterval(ping, info.pingMin * MINUTE);
}

// Dipanggil dari app.js dan dari src/instrumentation.js; hanya yang pertama berlaku.
function startScheduler() {
  if (globalThis.__doaPagi) return;
  info.startedAt = Date.now();
  globalThis.__doaPagi = { info, check, startTest, stopBot, startCheck: checkServer };
  try {
    store.pruneSessions();
    reportDowntime();
    const orphans = sweepOrphans();
    if (orphans.length) log(`Browser sisa sesi ${orphans.join(", ")} dibersihkan.`);
  } catch (e) {
    log(`Persiapan penjadwal gagal: ${e.message}`); // web tetap menyala untuk menampilkan masalahnya
  }
  const { enabled, days, start } = getSettings();
  log(enabled ? `Penjadwal aktif: ${days.join(",")} ${start} WIB.` : "Penjadwal aktif, tapi jadwal dimatikan di Pengaturan.");
  for (const problem of settingsProblems()) log(problem);

  safeTick();
  setInterval(safeTick, TICK_MS);
  startSelfPing();

  // Bukti penjadwal hidup, hanya ke stdout supaya bot.log berisi riwayat join.
  const heartbeatMin = parseFloat(process.env.HEARTBEAT_MINUTES || "5") || 5;
  setInterval(
    () => {
      const w = wib();
      console.log(
        `[${new Date().toISOString()}] [app] heartbeat — ${w.day} ${w.hhmm} WIB, ` +
          (child ? `bot berjalan (${child.session.id})` : "menunggu jadwal"),
      );
    },
    heartbeatMin * 60 * 1000,
  );
}

module.exports = { startScheduler };
