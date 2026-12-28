// Menyalakan Chromium untuk bot. Di Linux memakai binary dari paket
// @sparticuz/chromium; di macOS memakai Chrome yang terpasang.
const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");
const puppeteer = require("puppeteer-core");
const { CACHE_DIR, profileDir, killChrome } = require("./chrome-process");

const MAC_CHROME = [
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/Applications/Chromium.app/Contents/MacOS/Chromium",
];
const LINUX_ARGS = [
  // Sengaja tidak memakai chromium.args: isinya untuk AWS Lambda, termasuk
  // --single-process yang membuat satu crash di tab Zoom mematikan browser.
  "--no-sandbox",
  "--disable-dev-shm-usage",
  // Shared hosting membatasi jumlah proses + thread. Layanan yang biasanya
  // punya proses sendiri digabung ke browser, dan render 3D dimatikan: dari
  // sekitar 110 thread menjadi 65 di halaman join Zoom.
  "--no-zygote",
  "--in-process-gpu",
  "--disable-gpu",
  "--disable-software-rasterizer",
  "--enable-features=SharedArrayBuffer,NetworkServiceInProcess2,RunVideoCaptureServiceInBrowserProcess",
  "--disable-features=AudioServiceOutOfProcess",
  // Satu proses untuk semua frame; browser ini hanya pernah membuka Zoom.
  "--disable-site-isolation-trials",
  "--disable-features=site-per-process,IsolateOrigins",
  "--renderer-process-limit=1",
];

const NSS_DIR = path.join(process.cwd(), "vendor", "nss-el8-x64");

// Shared hosting biasanya tidak punya library NSS dan tidak memberi akses root
// untuk memasangnya, jadi dipakai salinan yang ikut di repo. Server yang sudah
// lengkap tetap memakai library sistemnya sendiri.
function useBundledLibraries(executablePath) {
  const missing = () =>
    (spawnSync("ldd", [executablePath], { encoding: "utf8" }).stdout || "")
      .split("\n")
      .filter((l) => l.includes("not found"))
      .map((l) => l.trim().split(" ")[0]);
  if (!missing().length) return;
  process.env.LD_LIBRARY_PATH = [NSS_DIR, process.env.LD_LIBRARY_PATH].filter(Boolean).join(":");
  const still = missing();
  if (still.length) {
    throw new Error(`Chromium tidak bisa jalan di server ini, library sistem kurang: ${still.join(", ")}`);
  }
}

// Jumlah thread Chromium mengikuti jumlah core yang terlihat, padahal server
// shared hosting bisa punya puluhan. Browser mewarisi batas core proses ini.
function limitCores(max = 4) {
  try {
    const [, list] = fs.readFileSync("/proc/self/status", "utf8").match(/Cpus_allowed_list:\s*(\S+)/);
    const cores = list.split(",").flatMap((part) => {
      const [from, to = from] = part.split("-").map(Number);
      return Array.from({ length: to - from + 1 }, (_, i) => from + i);
    });
    if (cores.length <= max) return;
    const start = Math.floor(Math.random() * (cores.length - max + 1));
    spawnSync("taskset", ["-cp", cores.slice(start, start + max).join(","), String(process.pid)]);
  } catch {} // hanya penghematan; tanpa ini bot tetap jalan
}

const rm = (p) => fs.rmSync(p, { recursive: true, force: true });

// Tanpa font, Chromium tidak me-render teks sama sekali dan form Zoom tidak bisa
// diisi. Konfigurasi bawaan paket mengunci lokasinya ke /tmp/fonts, jadi dibuat
// sendiri: font dari paket ditambah font sistem kalau ada.
function writeFontConfig(dir) {
  const file = path.join(dir, "fonts.conf");
  fs.writeFileSync(
    file,
    `<?xml version="1.0"?>
<!DOCTYPE fontconfig SYSTEM "fonts.dtd">
<fontconfig>
  <dir>${path.join(dir, "fonts")}</dir>
  <dir>/usr/share/fonts</dir>
  <dir>/usr/local/share/fonts</dir>
  <cachedir>${path.join(dir, "fonts-cache")}</cachedir>
</fontconfig>
`,
  );
  return file;
}

// Paket ini mengekstrak ke folder temp dan memakai ulang file apa pun yang sudah
// ada di sana — termasuk hasil ekstrak yang terpotong atau versi lama. Karena itu
// tiap versi punya folder sendiri dan baru dianggap sah kalau ada penandanya.
async function extractChromium() {
  const pkg = path.join(process.cwd(), "node_modules/@sparticuz/chromium/package.json");
  const { version } = JSON.parse(fs.readFileSync(pkg, "utf8"));
  const dir = path.join(CACHE_DIR, `chromium-${version}`);
  const marker = path.join(dir, ".lengkap");
  if (!fs.existsSync(marker)) {
    rm(dir);
    fs.mkdirSync(dir, { recursive: true });
  }
  process.env.TMPDIR = dir;
  process.env.FONTCONFIG_FILE ??= writeFontConfig(dir);
  const { default: chromium } = await import("@sparticuz/chromium");
  const executablePath = await chromium.executablePath();
  fs.writeFileSync(marker, version);
  useBundledLibraries(executablePath);
  for (const f of fs.readdirSync(CACHE_DIR)) {
    if (f.startsWith("chromium-") && f !== path.basename(dir)) rm(path.join(CACHE_DIR, f));
  }
  return { executablePath, invalidate: () => rm(marker) };
}

async function resolveChrome() {
  if (process.env.CHROME_PATH) {
    return { executablePath: process.env.CHROME_PATH, headless: true };
  }
  if (process.platform === "darwin") {
    const found = MAC_CHROME.find((p) => fs.existsSync(p));
    if (!found) throw new Error("Google Chrome tidak ditemukan di /Applications");
    return { executablePath: found, headless: true };
  }
  limitCores();
  return { ...(await extractChromium()), headless: "shell" };
}

async function launchChrome(name) {
  const { executablePath, headless, invalidate } = await resolveChrome();
  killChrome(name); // sisa percobaan sebelumnya; tiap peluncuran memakai profil baru
  const userDataDir = profileDir(name);
  try {
    const browser = await puppeteer.launch({
      executablePath,
      headless,
      // Dikendalikan lewat pipe, bukan port: sebagian shared hosting menolak
      // koneksi ke 127.0.0.1 (ECONNREFUSED) walau Chromium sudah menyala.
      pipe: true,
      userDataDir,
      timeout: 90000,
      // Server kecil bisa lambat merespons saat Zoom me-render video.
      protocolTimeout: 120000,
      // Viewport kecil = beban render jauh lebih ringan.
      defaultViewport: { width: 640, height: 360 },
      // Sinyal ditangani bot/join.js supaya status sesi sempat dicatat.
      handleSIGINT: false,
      handleSIGTERM: false,
      handleSIGHUP: false,
      args: [
        ...(process.platform === "linux" ? LINUX_ARGS : []),
        "--use-fake-ui-for-media-stream",
        "--use-fake-device-for-media-stream",
        "--mute-audio",
        // Profil selalu baru, tapi file Zoom yang besar disimpan antar-sesi.
        `--disk-cache-dir=${path.join(CACHE_DIR, "http")}`,
        "--disk-cache-size=150000000",
        "--lang=en-US",
      ],
    });
    return { browser, cleanup: () => killChrome(name) };
  } catch (e) {
    invalidate?.(); // mungkin binary rusak → ekstrak ulang di percobaan berikutnya
    throw new Error(`Chromium gagal menyala: ${e.message.split("\n").slice(0, 3).join(" ")}`);
  }
}

module.exports = { launchChrome };
