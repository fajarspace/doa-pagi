// Satu file SQLite untuk pengaturan dan riwayat sesi. Memakai SQLite bawaan Node,
// jadi tidak ada server database atau paket yang harus dikompilasi. Aman ditulis
// bersamaan oleh proses web dan proses bot, juga kalau salah satunya mati paksa.
const fs = require("fs");
const { dataPath } = require("./paths");
const { log } = require("./log");

// Nama kolom sama dengan nama field yang dipakai di kode.
const SESSION_COLUMNS = {
  id: "TEXT PRIMARY KEY",
  kind: "TEXT",
  status: "TEXT",
  phase: "TEXT",
  message: "TEXT",
  pid: "INTEGER",
  attempts: "INTEGER",
  participants: "INTEGER",
  startedAt: "INTEGER",
  joinedAt: "INTEGER",
  endsAt: "INTEGER",
  endedAt: "INTEGER",
  updatedAt: "INTEGER",
  stopRequested: "INTEGER",
  noRetry: "INTEGER",
};

const SCHEMA = `
  CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  CREATE TABLE sessions (${Object.entries(SESSION_COLUMNS).map((c) => c.join(" ")).join(", ")});
  CREATE TABLE claims (sessionId TEXT, attempt INTEGER, claimedAt INTEGER, PRIMARY KEY (sessionId, attempt));
  CREATE TABLE meta (key TEXT PRIMARY KEY, value INTEGER);
`;

// Tidak memakai require: Turbopack (npm run dev) tidak mengenali node:sqlite.
function driver() {
  const sqlite = process.getBuiltinModule?.("node:sqlite");
  if (!sqlite) throw new Error(`App ini butuh Node.js 22.13 ke atas, yang terpasang ${process.version}`);
  return sqlite.DatabaseSync;
}

const toSql = (v) => (typeof v === "boolean" ? Number(v) : (v ?? null));

function upsertSession(db, values) {
  const keys = Object.keys(values);
  db.prepare(
    `INSERT INTO sessions (${keys.join(", ")}) VALUES (${keys.map(() => "?").join(", ")})
     ON CONFLICT (id) DO UPDATE SET ${keys.map((k) => `${k} = excluded.${k}`).join(", ")}`,
  ).run(...keys.map((k) => toSql(values[k])));
}

function replaceSettings(db, values) {
  db.exec("DELETE FROM settings");
  const insert = db.prepare("INSERT INTO settings (key, value) VALUES (?, ?)");
  for (const [key, value] of Object.entries(values)) insert.run(key, JSON.stringify(value));
}

// Versi lama menyimpan settings.json dan state/*.json. Dipindahkan sekali saat
// database dibuat; file lamanya dibiarkan sebagai cadangan.
function importOldFiles(db) {
  const read = (...parts) => {
    try {
      return JSON.parse(fs.readFileSync(dataPath(...parts), "utf8"));
    } catch (e) {
      if (e.code !== "ENOENT") log(`${parts.join("/")} tidak bisa dipindahkan ke database: ${e.message}`);
      return null;
    }
  };
  const settings = read("settings.json");
  if (settings) replaceSettings(db, settings);

  const files = fs.existsSync(dataPath("state")) ? fs.readdirSync(dataPath("state")) : [];
  const sessions = files.filter((f) => f.endsWith(".json")).map((f) => read("state", f)).filter((s) => s?.id);
  for (const s of sessions) {
    upsertSession(db, Object.fromEntries(Object.entries(s).filter(([key]) => key in SESSION_COLUMNS)));
  }
  if (settings || sessions.length) {
    log(`Data lama dipindahkan ke database: ${settings ? "pengaturan dan " : ""}${sessions.length} riwayat.`);
  }
}

function transaction(db, work) {
  db.exec("BEGIN IMMEDIATE");
  try {
    work();
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}

const version = (db) => db.prepare("PRAGMA user_version").get().user_version;

let open = null;

function getDb() {
  const file = dataPath("doa-pagi.db");
  if (open?.file === file) return open.db;
  const Database = driver();
  fs.mkdirSync(dataPath(), { recursive: true });
  fs.closeSync(fs.openSync(file, "a", 0o600)); // privat: berisi akses meeting
  const db = new Database(file);
  db.exec("PRAGMA busy_timeout = 5000"); // proses lain sedang menulis: tunggu giliran
  if (version(db) === 0) {
    transaction(db, () => {
      if (version(db) !== 0) return; // proses lain lebih dulu membuatnya
      db.exec(SCHEMA);
      importOldFiles(db);
      db.exec("PRAGMA user_version = 1");
    });
  }
  open = { file, db };
  return db;
}

module.exports = { getDb, transaction, upsertSession, replaceSettings };
