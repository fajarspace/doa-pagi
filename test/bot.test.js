const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
// Data asli tidak pernah tersentuh: semua tes memakai folder sementara.
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "doa-"));
const { wib, fromWib, currentSession, nextSession } = require("../lib/schedule");
const { getSettings, meetingLink, parseMeetingLink, saveSettings, validateSettings } = require("../lib/settings");
const auth = require("../lib/auth");
const store = require("../lib/session-store");
const { classify } = require("../bot/zoom-page");

const LINK = "https://us06web.zoom.us/j/12345678901?pwd=abc.1";
const INPUT = {
  enabled: true,
  days: ["Fri", "Mon"],
  start: "07:58",
  durationMin: "35",
  meetingLink: LINK,
  passcode: "",
  displayName: " Uji ",
};
const WORKDAYS = getSettings({});

// 2026-12-21 = Senin, 2026-12-26 = Sabtu
const at = (hhmm, date = "2026-12-21") => fromWib(date, hhmm);
const idAt = (now, patch = {}) => currentSession({ ...WORKDAYS, ...patch }, now)?.id ?? null;

function inTempDir(fn, prepare = () => {}) {
  const before = process.env.DATA_DIR;
  process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "doa-"));
  try {
    prepare(process.env.DATA_DIR);
    fn(process.env.DATA_DIR);
  } finally {
    process.env.DATA_DIR = before;
  }
}

test("waktu WIB benar di sekitar tengah malam", () => {
  assert.deepEqual(wib(at("00:05")), { day: "Mon", dateKey: "2026-12-21", hhmm: "00:05" });
});

test("sesi hanya di jam dan hari yang benar", () => {
  assert.equal(idAt(at("07:57")), null);
  assert.equal(idAt(at("07:58")), "2026-12-21-0758");
  assert.equal(idAt(at("08:28")), "2026-12-21-0758");
  assert.equal(idAt(at("08:29")), null);
  assert.equal(idAt(at("08:00", "2026-12-26")), null);
  assert.equal(idAt(at("08:00", "2026-12-26"), { days: ["Sat"] }), "2026-12-26-0758");
});

test("jadwal yang dimatikan tidak punya sesi", () => {
  assert.equal(idAt(at("07:58"), { enabled: false }), null);
  assert.equal(nextSession({ ...WORKDAYS, enabled: false }, at("07:00")), null);
});

test("sesi larut malam berlanjut melewati tengah malam", () => {
  const late = { start: "23:50", days: ["Mon"] };
  assert.equal(idAt(at("00:10", "2026-12-22"), late), "2026-12-21-2350");
  assert.equal(idAt(at("00:10", "2026-12-23"), late), null);
});

test("jadwal berikutnya melompati akhir pekan", () => {
  assert.equal(nextSession(WORKDAYS, at("09:00", "2026-12-25")).id, "2026-12-28-0758");
});

test("link undangan: hanya domain Zoom yang diterima", () => {
  const meeting = { domain: "us06web.zoom.us", meetingId: "12345678901", pwd: "abc.1" };
  assert.deepEqual(parseMeetingLink(LINK), meeting);
  assert.deepEqual(parseMeetingLink(`Join Zoom Meeting ${LINK}`), meeting);
  assert.equal(meetingLink(meeting), LINK);
  for (const bad of ["", "12345678901", "https://zoom.us.jahat.com/j/12345678901", "https://jahatzoom.us/j/12345678901", "http://zoom.us/j/12345678901", "https://zoom.us/my/nama"]) {
    assert.equal(parseMeetingLink(bad), null, bad);
  }
});

test("validasi pengaturan menandai isian yang salah", () => {
  assert.equal(validateSettings(INPUT).errors, null);
  const bad = { ...INPUT, days: [], start: "25:00", durationMin: "2", meetingLink: "x", displayName: " " };
  assert.deepEqual(Object.keys(validateSettings(bad).errors).sort(), ["days", "displayName", "durationMin", "meetingLink", "start"]);
});

test("pengaturan tersimpan menang atas .env dan database-nya privat", () => {
  inTempDir((dir) => {
    const env = { DISPLAY_NAME: "Dari Env", DURATION_MIN: "20" };
    assert.equal(getSettings(env).displayName, "Dari Env");
    saveSettings(validateSettings(INPUT).values);
    saveSettings(validateSettings({ ...INPUT, start: "06:00" }).values);
    const s = getSettings(env);
    assert.deepEqual([s.displayName, s.durationMin, s.days, s.start], ["Uji", 35, ["Mon", "Fri"], "06:00"]);
    assert.equal(fs.statSync(path.join(dir, "doa-pagi.db")).mode & 0o777, 0o600);
  });
});

test("folder DATA_DIR yang belum ada dibuat saat menyimpan", () => {
  inTempDir((dir) => {
    process.env.DATA_DIR = path.join(dir, "belum", "ada");
    saveSettings(validateSettings(INPUT).values);
    assert.equal(getSettings({}).displayName, "Uji");
  });
});

test("data versi lama dipindahkan sekali ke database", () => {
  const old = { id: "2026-12-21-0758", kind: "jadwal", status: "failed", message: "Ditolak", noRetry: true, startedAt: 5, updatedAt: Date.now(), kolomAsing: 1 };
  inTempDir(
    (dir) => {
      assert.equal(getSettings({}).start, "06:30");
      const s = store.readSession(old.id);
      assert.deepEqual([s.message, s.startedAt, store.isSettled(s)], ["Ditolak", 5, true]);
      assert.equal(store.listSessions().length, 1); // file rusak dilewati
      saveSettings(validateSettings(INPUT).values);
      assert.equal(getSettings({}).start, "07:58"); // file lama tidak menimpa lagi
      assert.ok(fs.existsSync(path.join(dir, "settings.json")));
    },
    (dir) => {
      fs.writeFileSync(path.join(dir, "settings.json"), JSON.stringify({ start: "06:30", days: ["Mon"] }));
      fs.mkdirSync(path.join(dir, "state"));
      fs.writeFileSync(path.join(dir, "state", `${old.id}.json`), JSON.stringify(old));
      fs.writeFileSync(path.join(dir, "state", "rusak.json"), "{");
    },
  );
});

test("beberapa proses menulis bersamaan tanpa ada yang hilang", async () => {
  const { spawn } = require("child_process");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "doa-"));
  const code = `const s = require("./lib/session-store");
    let claimed = 0;
    for (let i = 0; i < 40; i++) { s.writeSession(process.argv[1] + i, { status: "done", startedAt: i }); claimed += s.claimAttempt("rebutan" + i, 1); }
    process.stdout.write(String(claimed));`;
  const run = (name) =>
    new Promise((resolve) => {
      const p = spawn(process.execPath, ["-e", code, name], { env: { ...process.env, DATA_DIR: dir } });
      let out = "";
      p.stdout.on("data", (d) => (out += d));
      p.on("close", () => resolve(Number(out)));
    });
  const claims = await Promise.all(["a", "b", "c", "d"].map(run));
  assert.equal(claims.reduce((x, y) => x + y), 40); // tiap klaim hanya dimenangkan satu proses
  inTempDir(() => {
    process.env.DATA_DIR = dir;
    assert.equal(store.listSessions(1000).length, 160);
  });
});

test("login: password, cookie, dan batas percobaan", () => {
  const before = process.env.ADMIN_PASSWORD;
  try {
    process.env.ADMIN_PASSWORD = "";
    assert.equal(auth.verifyToken(auth.createToken()), false);
    process.env.ADMIN_PASSWORD = "rahasia-uji";
    const token = auth.createToken();
    assert.equal(auth.verifyToken(token), true);
    assert.equal(auth.verifyToken(token.replace(/^\d/, "9")), false);
    assert.equal(auth.verifyToken(auth.createToken(0)), false);
    process.env.ADMIN_PASSWORD = "password-baru";
    assert.equal(auth.verifyToken(token), false);
    assert.equal(auth.checkPassword("password-baru"), "ok");
    for (let i = 0; i < 10; i++) assert.equal(auth.checkPassword("salah"), "salah");
    assert.equal(auth.checkPassword("password-baru"), "terkunci");
    assert.equal(auth.checkPassword("password-baru", Date.now() + 11 * 60 * 1000), "ok");
  } finally {
    if (before === undefined) delete process.env.ADMIN_PASSWORD;
    else process.env.ADMIN_PASSWORD = before;
  }
});

test("status sesi: klaim tunggal dan deteksi proses mati", () => {
  inTempDir(() => {
    assert.equal(store.claimAttempt("x", 1), true);
    assert.equal(store.claimAttempt("x", 1), false);
    assert.equal(store.isRunning(store.writeSession("x", { status: "running", pid: process.pid })), true);
    assert.equal(store.isRunning(store.writeSession("x", { pid: 2 ** 30 })), false);
    const stale = { status: "running", pid: process.pid, updatedAt: Date.now() - 5 * 60 * 1000 };
    assert.equal(store.isRunning(stale), false);
  });
});

test("layar Zoom: 'Joining Meeting' bukan berarti sudah masuk", () => {
  const footer = "Test Zoom Meeting Join Audio Video 1 Participants Chat React Share More Leave";
  assert.equal(classify({ text: `Joining Meeting... ${footer}`, hasLeave: true }), "connecting");
  assert.equal(classify({ text: footer, hasLeave: true, participants: 1 }), "in-meeting");
  assert.equal(classify({ text: footer, hasLeave: true, participants: null }), "in-meeting");
  assert.equal(classify({ text: footer, hasLeave: true, participants: 0 }), "connecting");
  assert.equal(classify({ text: "Waiting for the host to start this meeting", hasLeave: true }), "waiting-host");
  assert.equal(classify({ text: "This meeting has been ended by host" }), "ended");
  assert.equal(classify({ text: "Enter Meeting Info Your Name Join", hasForm: true }), "form");
});

test("larangan bot dari Zoom dikenali dan sesinya tidak diulang", () => {
  const text = "Enter Meeting Info Automated bots aren't allowed to join this meeting. If this was a mistake and you are a human, sign in to join";
  assert.equal(classify({ text, hasForm: true }), "bots-not-allowed");
  assert.equal(store.isSettled({ status: "failed", noRetry: true }), true);
  assert.equal(store.isSettled({ status: "failed", stopRequested: true }), true);
  assert.equal(store.isSettled({ status: "done" }), true);
  assert.equal(store.isSettled({ status: "failed" }), false);
  assert.equal(store.isSettled(null), false);
});

test("layar Zoom: dialog penolakan bukan berarti sudah masuk", () => {
  const text =
    "The meeting is at the host's allowed capacity This meeting has reached the maximum number of attendees allowed. OK Participants Leave";
  assert.equal(classify({ text, hasLeave: true, participants: null }), "rejected");
  assert.equal(classify({ text: "This meeting has been locked by host", hasLeave: true }), "rejected");
  assert.equal(classify({ text: "Unable to join audio Participants Leave", hasLeave: true, participants: 5 }), "in-meeting");
});

test("browser sisa dimatikan walau folder profilnya sudah hilang, Chrome lain tidak", async () => {
  const { spawn } = require("child_process");
  const { profileDir, sweepOrphans } = require("../lib/chrome-process");
  const sleeper = (dir) => spawn(process.execPath, ["-e", "setTimeout(() => {}, 20000)", "--", `--user-data-dir=${dir}`]);
  const orphan = sleeper(profileDir("uji-yatim"));
  const other = sleeper(path.join(os.tmpdir(), "chrome-orang-lain"));
  try {
    const died = new Promise((resolve) => orphan.on("exit", (code, signal) => resolve(signal)));
    await Promise.all([orphan, other].map((p) => new Promise((resolve) => p.on("spawn", resolve))));
    assert.ok(sweepOrphans().includes("uji-yatim"));
    assert.equal(await died, "SIGKILL");
    assert.equal(other.exitCode ?? other.signalCode, null);
  } finally {
    orphan.kill("SIGKILL");
    other.kill("SIGKILL");
  }
});
