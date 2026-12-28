// Status tiap sesi di database. Yang menulis terutama proses join; penjadwal dan
// halaman web membacanya. Karena tersimpan di disk, sesi yang terputus oleh
// restart/deploy/crash bisa dilanjutkan.
const { getDb, upsertSession } = require("./db");

const KEEP_MS = 30 * 24 * 60 * 60 * 1000;
const STALE_MS = 2 * 60 * 1000; // proses join memperbarui status tiap 15 detik

function readSession(id) {
  const row = getDb().prepare("SELECT * FROM sessions WHERE id = ?").get(id);
  return row ? { ...row } : null;
}

function writeSession(id, patch) {
  upsertSession(getDb(), { ...patch, id, updatedAt: Date.now() });
  return readSession(id);
}

function isRunning(state, now = Date.now()) {
  if (!state || state.status !== "running") return false;
  if (now - state.updatedAt > STALE_MS) return false;
  try {
    process.kill(state.pid, 0); // sinyal 0 hanya mengecek, tidak mematikan
    return true;
  } catch (e) {
    return e.code === "EPERM";
  }
}

// Sesi yang tidak perlu dijalankan lagi: selesai, dihentikan, atau dilarang Zoom.
const isSettled = (state) =>
  !!state && (state.status === "done" || !!state.stopRequested || !!state.noRetry);

// Satu percobaan hanya boleh dimulai satu instance app.
function claimAttempt(id, attempt) {
  const now = Date.now();
  const { changes } = getDb()
    .prepare("INSERT OR IGNORE INTO claims (sessionId, attempt, claimedAt) VALUES (?, ?, ?)")
    .run(id, attempt, now);
  if (changes) return true;
  // pemegang klaim mati sebelum sempat memulai → bebaskan untuk tick berikut
  getDb()
    .prepare("DELETE FROM claims WHERE sessionId = ? AND attempt = ? AND claimedAt < ?")
    .run(id, attempt, now - STALE_MS);
  return false;
}

function listSessions(limit = 10) {
  try {
    const rows = getDb().prepare("SELECT * FROM sessions ORDER BY startedAt DESC LIMIT ?").all(limit);
    return rows.map((row) => ({ ...row }));
  } catch {
    return []; // halaman status tetap tampil; masalahnya dilaporkan settingsProblems
  }
}

function pruneSessions() {
  const before = Date.now() - KEEP_MS;
  getDb().prepare("DELETE FROM sessions WHERE updatedAt < ?").run(before);
  getDb().prepare("DELETE FROM claims WHERE claimedAt < ?").run(before);
}

// Kapan app terakhir terbukti hidup, untuk mendeteksi hosting yang mematikannya.
const markAlive = () =>
  getDb().prepare("INSERT OR REPLACE INTO meta (key, value) VALUES ('alive', ?)").run(Date.now());
const lastAlive = () => getDb().prepare("SELECT value FROM meta WHERE key = 'alive'").get()?.value ?? null;

module.exports = {
  readSession,
  writeSession,
  isRunning,
  isSettled,
  claimAttempt,
  listSessions,
  pruneSessions,
  markAlive,
  lastAlive,
};
