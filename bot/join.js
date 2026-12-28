// Bot hadir Doa Pagi — join Zoom lewat Web Client di Chromium headless.
// Dijalankan penjadwal (lib/scheduler.js). Tes manual: npm run test-join
const fs = require("fs");
const path = require("path");
process.chdir(path.join(__dirname, ".."));

require("../lib/env").loadEnv();
const { getSettings, settingsProblems } = require("../lib/settings");
const { log: writeLog } = require("../lib/log");
const { wib, currentSession } = require("../lib/schedule");
const { readSession, writeSession } = require("../lib/session-store");
const { dataPath } = require("../lib/paths");
const { launchChrome } = require("../lib/chrome");
const { threadCount, limitReached, limitMessage, watchLimit } = require("../lib/limits");
const { NAME_FIELD, openMeeting, readScreen, setMediaOff, clickJoin } = require("./zoom-page");

const SHOTS_DIR = dataPath("shots");
const KEEP_SHOTS = 60;
const LOAD_TIMEOUT_MS = 3 * 60 * 1000; // shared hosting bisa sangat lambat
const TEST_STAY_MS = 60 * 1000;
const POLL_MS = 5000;
const JOINING_POLL_MS = 2000; // lebih rapat selama belum masuk
const FORM_STUCK_MS = 60 * 1000;
const CONNECT_STUCK_MS = 3 * 60 * 1000;
const NO_RESPONSE_MS = 5 * 60 * 1000;
const WATCHDOG_GRACE_MS = 2 * 60 * 1000;

const log = (msg) => writeLog(msg, "bot");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const usage = () => {
  const n = threadCount();
  return n ? ` (${n} proses/thread terpakai)` : "";
};
const withTimeout = (promise, ms) =>
  Promise.race([promise, sleep(ms).then(() => Promise.reject(new Error("waktu habis")))]);

function resolveSession() {
  if (process.env.BOT_SESSION_ID) {
    return {
      id: process.env.BOT_SESSION_ID,
      end: Number(process.env.BOT_ENDS_AT),
      isTest: process.env.BOT_KIND === "uji",
    };
  }
  const arg = process.argv.find((a) => a.startsWith("--minutes="));
  if (arg) {
    const w = wib();
    return {
      id: `manual-${w.dateKey}-${w.hhmm.replace(":", "")}`,
      kind: "manual",
      end: Date.now() + (parseFloat(arg.split("=")[1]) || 3) * 60 * 1000,
    };
  }
  return currentSession(getSettings());
}

const session = resolveSession();
if (!session) {
  console.log("Di luar jadwal. Untuk tes sekarang: npm run test-join");
  process.exit(0);
}

let chrome = null;
let finishing = false;
// Gagal mencatat status tidak boleh mengeluarkan bot dari meeting.
const save = (patch) => {
  try {
    writeSession(session.id, patch);
  } catch (e) {
    log(`Status tidak tersimpan: ${e.message}`);
  }
};
const report = (patch) => {
  if (!finishing) save(patch);
};

async function finish(status, message, extra = {}) {
  if (finishing) return;
  save({
    status,
    phase: status === "done" ? "selesai" : "gagal",
    message,
    endedAt: Date.now(),
    ...extra,
  });
  finishing = true;
  log(`${status === "done" ? "SELESAI" : "BERHENTI"}: ${message}`);
  if (chrome) {
    await withTimeout(chrome.browser.close(), 10000).catch(() => {});
    try {
      chrome.cleanup();
    } catch {}
  }
  process.exit(status === "done" ? 0 : 1);
}

async function shot(page, name) {
  try {
    fs.mkdirSync(SHOTS_DIR, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    await page.screenshot({
      path: path.join(SHOTS_DIR, `${stamp}-${name}.jpg`),
      type: "jpeg",
      quality: 40,
      optimizeForSpeed: true,
    });
    const old = fs.readdirSync(SHOTS_DIR).sort().slice(0, -KEEP_SHOTS);
    for (const f of old) fs.unlinkSync(path.join(SHOTS_DIR, f));
  } catch (e) {
    log(`(screenshot ${name} gagal: ${e.message})`);
  }
}

// Di server lambat Zoom bisa me-render ulang form setelah kolomnya tampil dan
// menghapus ketikan, jadi isinya dipastikan bertahan sebelum lanjut.
async function typeName(page, selector, name) {
  const value = () => page.$eval(selector, (el) => el.value).catch(() => "");
  for (let i = 0; i < 5; i++) {
    await page.click(selector, { clickCount: 3 });
    await page.type(selector, name, { delay: 40 });
    await sleep(1000);
    if ((await value()) === name) return;
  }
  throw new Error(`Nama tidak bisa diisi di form Zoom (terisi: "${await value()}")`);
}

async function fillForm(page, config) {
  report({ phase: "form", message: "Halaman Zoom terbuka, menunggu form nama" });
  try {
    await page.waitForSelector(NAME_FIELD, { visible: true, timeout: LOAD_TIMEOUT_MS });
  } catch {
    await shot(page, "01-form-tidak-muncul");
    const { text } = await readScreen(page);
    throw new Error(`Form nama tidak muncul. Di layar: "${text.slice(0, 160)}"`);
  }
  report({ phase: "form", message: "Mengisi nama" });
  log(`Form nama muncul${usage()}.`);
  await setMediaOff(page, log); // seawal mungkin: pratinjau kamera membebani CPU
  // Banner cookie dan persetujuan ToS, kalau muncul.
  for (const sel of ["#onetrust-accept-btn-handler", "#wc_agree1"]) {
    const btn = await page.$(sel);
    if (btn && (await btn.isVisible())) {
      await btn.click().catch(() => {});
      log(`Klik dialog awal: ${sel}`);
    }
  }
  await typeName(page, NAME_FIELD, config.displayName);

  const passField = await page.$('#input-for-pwd, input[type="password"], input[placeholder*="passcode" i]');
  if (passField && (await passField.isVisible())) {
    if (!config.passcode) throw new Error("Zoom meminta passcode, tapi belum diisi di Pengaturan");
    await passField.type(config.passcode, { delay: 40 });
    log("Kolom passcode terdeteksi — diisi.");
  }
  await setMediaOff(page, log);
  await shot(page, "01-form");
  const problem = await clickJoin(page);
  if (problem) throw new Error(problem);
  log("Tombol Join diklik.");
}

const PHASES = {
  connecting: "Menyambung ke meeting",
  form: "Menunggu form diproses Zoom",
  "waiting-host": "Menunggu host memulai meeting",
  "waiting-room": "Di waiting room, menunggu diterima host",
  "in-meeting": "Di dalam meeting",
  unknown: "Tampilan tidak dikenali, tetap bertahan",
};

// Bertahan sampai sesi berakhir. Error dilempar hanya kalau ada bukti jelas bot
// tidak berada di meeting; tampilan yang tidak dikenali cukup dicatat supaya
// bot tidak keluar-masuk meeting gara-gara Zoom mengubah tampilannya.
async function stayInMeeting(page, isCrashed) {
  let current = null;
  let since = Date.now();
  let lastResponse = Date.now();
  let lastShot = Date.now();
  let joined = false;
  let mediaSweeps = 0;

  while (Date.now() < session.end) {
    if (isCrashed()) throw new Error(isCrashed());
    let screen = null;
    try {
      screen = await withTimeout(readScreen(page), 60000);
      lastResponse = Date.now();
    } catch (e) {
      if (isCrashed()) throw new Error(isCrashed());
      if (Date.now() - lastResponse > NO_RESPONSE_MS) {
        throw new Error(`Halaman Zoom tidak merespons (${e.message})`);
      }
    }

    if (screen) {
      const { state, participants, text } = screen;
      if (state !== current) {
        current = state;
        since = Date.now();
        if (state === "in-meeting" && !joined) {
          joined = true;
          if (session.isTest) session.end = Math.min(session.end, Date.now() + TEST_STAY_MS);
          report({ joinedAt: Date.now(), endsAt: session.end });
          log(`BERHASIL masuk meeting${usage()}.`);
        } else if (PHASES[state]) {
          log(`${PHASES[state]}.`);
        }
        await shot(page, `02-${state}`);
        lastShot = Date.now();
      }
      if (state === "removed") return finish("done", "Dikeluarkan dari meeting oleh host");
      if (state === "ended") return finish("done", "Meeting diakhiri host");
      if (state === "bots-not-allowed") {
        // Larangan dari Zoom, bukan gangguan: dihormati, tidak dicoba lagi.
        return finish("failed", "Zoom tidak mengizinkan bot di meeting ini. Silakan join sendiri.", { noRetry: true });
      }
      if (state === "rejected") throw new Error(`Zoom menolak. Di layar: "${text.slice(0, 200)}"`);
      if (state === "bad-passcode") throw new Error("Passcode ditolak Zoom — perbarui link undangan di Pengaturan");

      const stuck = Date.now() - since;
      if (state === "form" && stuck > FORM_STUCK_MS) {
        throw new Error(`Join tidak diproses Zoom. Di layar: "${text.slice(0, 160)}"`);
      }
      if (state === "connecting" && stuck > CONNECT_STUCK_MS) {
        throw new Error('Tertahan di "Joining Meeting"');
      }
      if (state === "in-meeting" && mediaSweeps < 6) {
        await setMediaOff(page, log);
        mediaSweeps++;
      }
      report({ phase: state, message: PHASES[state], participants });
    }

    if (Date.now() - lastShot > 5 * 60 * 1000) {
      await shot(page, "03-hadir");
      lastShot = Date.now();
    }
    await sleep(Math.max(0, Math.min(joined ? POLL_MS : JOINING_POLL_MS, session.end - Date.now())));
  }

  await shot(page, "04-akhir");
  if (joined) return finish("done", "Hadir sampai sesi berakhir");
  return finish("failed", `Sesi berakhir tanpa pernah masuk (${PHASES[current] || "tidak ada respons"})`);
}

async function main() {
  const [problem] = settingsProblems();
  if (problem) throw new Error(problem);
  const config = getSettings();
  log(`Mulai sesi ${session.id} sebagai "${config.displayName}".`);

  const stopWatching = watchLimit((message) => finish("failed", message));
  chrome = await launchChrome(session.id);
  let crash = null;
  chrome.browser.on("disconnected", () => (crash ??= "Browser mati mendadak"));

  report({ phase: "membuka", message: "Browser menyala, membuka halaman Zoom" });
  const page = await openMeeting(chrome.browser, config, LOAD_TIMEOUT_MS);
  page.on("error", () => (crash ??= "Tab Zoom crash"));
  await fillForm(page, config);
  stopWatching();
  await stayInMeeting(page, () => crash);
}

const existing = process.env.BOT_SESSION_ID ? {} : { attempts: 1, startedAt: Date.now() };
writeSession(session.id, {
  ...existing,
  ...(session.kind && { kind: session.kind }),
  status: "running",
  phase: "memulai",
  message: "Menyalakan browser",
  pid: process.pid,
  endsAt: session.end,
  endedAt: null,
});

// Denyut supaya penjadwal tahu proses ini masih hidup, sekaligus batas waktu.
setInterval(() => {
  report({});
  if (Date.now() > session.end + WATCHDOG_GRACE_MS) finish("failed", "Bot macet melewati batas sesi");
}, 15000);

for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) {
  process.on(signal, () => {
    const stopped = readSession(session.id)?.stopRequested;
    finish("failed", stopped ? "Dihentikan dari Pengaturan" : `Terputus karena app di-restart (${signal})`);
  });
}

main().catch((e) => finish("failed", limitReached() ? limitMessage() : e.message));
