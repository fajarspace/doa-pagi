// Membersihkan Chromium yang tertinggal saat proses bot mati mendadak. Tanpa ini
// browser yatim terus memakan RAM dan tetap terlihat sebagai peserta meeting.
const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");
const { dataPath } = require("./paths");
const { readSession, isRunning } = require("./session-store");

const CACHE_DIR = dataPath(".cache");
const PREFIX = "profile-";
const profileDir = (name) => path.join(CACHE_DIR, PREFIX + name);

// Browser milik bot yang sedang hidup, dikenali dari path profilnya sehingga
// Chrome lain tidak tersentuh. Di Linux dibaca langsung dari /proc karena shared
// hosting sering tidak menyediakan ps dan pkill.
function botBrowsers() {
  const list =
    process.platform === "linux"
      ? fs.readdirSync("/proc").filter((d) => /^\d+$/.test(d)).map((pid) => {
          try {
            return [Number(pid), fs.readFileSync(`/proc/${pid}/cmdline`, "utf8").split("\0").join(" ")];
          } catch {
            return [Number(pid), ""]; // proses itu baru saja selesai
          }
        })
      : (spawnSync("ps", ["-axww", "-o", "pid=,command="], { encoding: "utf8", maxBuffer: 1e8 }).stdout || "")
          .split("\n")
          .map((l) => [parseInt(l, 10), l]);
  const flag = `--user-data-dir=${path.join(CACHE_DIR, PREFIX)}`;
  return list
    .filter(([, command]) => command.includes(flag))
    .map(([pid, command]) => ({ pid, name: command.split(flag)[1].split(" ")[0] }));
}

function killChrome(name) {
  for (const b of botBrowsers().filter((b) => b.name === name)) {
    try {
      process.kill(b.pid, "SIGKILL");
    } catch {}
  }
  fs.rmSync(profileDir(name), { recursive: true, force: true, maxRetries: 3, retryDelay: 200 });
}

// Bersihkan semua browser dan profil yang sesinya sudah tidak berjalan.
function sweepOrphans() {
  let names = [];
  try {
    names = fs.readdirSync(CACHE_DIR).filter((f) => f.startsWith(PREFIX)).map((f) => f.slice(PREFIX.length));
  } catch {}
  names = [...new Set([...names, ...botBrowsers().map((b) => b.name)])];
  const orphans = names.filter((n) => n !== "cek" && !isRunning(readSession(n)));
  orphans.forEach(killChrome);
  return orphans;
}

module.exports = { CACHE_DIR, profileDir, killChrome, sweepOrphans };
