// Cek kesiapan server: konfigurasi, waktu, RAM, jatah proses, dan apakah form join
// Zoom benar-benar muncul (tanpa masuk ke meeting). Manual: npm run check
const os = require("os");
const path = require("path");
process.chdir(path.join(__dirname, ".."));

require("../lib/env").loadEnv();
const { getSettings, settingsProblems } = require("../lib/settings");
const { isConfigured } = require("../lib/auth");
const { wib, nextSession } = require("../lib/schedule");
const { launchChrome } = require("../lib/chrome");
const { killChrome } = require("../lib/chrome-process");
const { threadCount, limitReached, limitMessage, watchLimit } = require("../lib/limits");
const { NAME_FIELD, openMeeting } = require("./zoom-page");

const fail = (message) => {
  console.error("\nTIDAK LOLOS:", message);
  process.exit(1);
};

(async () => {
  const w = wib();
  const settings = getSettings();
  const next = nextSession(settings);
  const nextWib = next && wib(next.start);
  console.log("Node         :", process.version, `(${os.platform()}/${os.arch()})`);
  console.log("Waktu WIB    :", w.day, w.dateKey, w.hhmm);
  console.log("Sesi berikut :", next ? `${nextWib.day} ${nextWib.dateKey} ${nextWib.hhmm} WIB` : "tidak ada (jadwal dimatikan)");
  console.log("RAM          :", Math.round(os.freemem() / 1e6), "MB bebas dari", Math.round(os.totalmem() / 1e6), "MB");
  if (!isConfigured()) console.log("Peringatan   : ADMIN_PASSWORD belum diisi di .env, halaman Pengaturan terkunci");

  const [problem] = settingsProblems();
  if (problem) throw new Error(problem);

  const idle = threadCount();
  if (idle) console.log("Proses/thread:", idle, "terpakai sebelum browser menyala");
  const cleanup = () => killChrome("cek");
  const stopWatching = watchLimit((message) => {
    cleanup();
    fail(message);
  });
  try {
    const startedAt = Date.now();
    const seconds = () => `${Math.round((Date.now() - startedAt) / 1000)} detik`;
    const { browser } = await launchChrome("cek");
    console.log("Chromium     :", await browser.version(), `— menyala dalam ${seconds()}`);
    const page = await openMeeting(browser, settings, 90000);
    console.log("Halaman Zoom : terbuka dalam", seconds());
    await page.waitForSelector(NAME_FIELD, { visible: true, timeout: 90000 });
    const text = await page.evaluate(() => document.body.innerText.trim());
    if (!text) throw new Error("teks tidak ter-render, font tidak ditemukan");
    console.log("Form join    : muncul dalam", seconds());
    if (idle) console.log("Proses/thread:", threadCount(), "terpakai saat form muncul");
  } catch (e) {
    throw limitReached() ? new Error(limitMessage()) : e;
  } finally {
    stopWatching();
    cleanup();
  }
  console.log("\nLOLOS — server siap.");
  process.exit(0);
})().catch((e) => fail(e.message));
