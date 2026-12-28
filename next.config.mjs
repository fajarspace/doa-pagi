import fs from "node:fs";
import path from "node:path";

// Hostinger mem-build Next.js dalam mode "standalone": hanya file yang terdeteksi
// Next yang ikut ter-deploy. Bot berjalan sebagai proses terpisah sehingga tidak
// terdeteksi, jadi file dan paket yang dipakainya didaftarkan di sini.
const ROOT = process.cwd();

// Tanpa SQLite bawaan Node, app tidak bisa jalan. Build sengaja digagalkan di sini
// supaya versi yang sedang online tidak tergantikan.
const [major, minor] = process.versions.node.split(".").map(Number);
if (major < 22 || (major === 22 && minor < 13)) {
  throw new Error(`Butuh Node.js 22.13 ke atas, yang terpasang ${process.version}. Pilih Node.js 22 di hosting.`);
}

function packageDirs(names, from = ROOT, found = new Set()) {
  for (const name of names) {
    let base = from;
    while (!fs.existsSync(path.join(base, "node_modules", name)) && base !== ROOT) {
      base = path.dirname(base);
    }
    const dir = path.join(base, "node_modules", name);
    if (found.has(dir) || !fs.existsSync(dir)) continue;
    found.add(dir);
    const { dependencies, optionalDependencies } = JSON.parse(
      fs.readFileSync(path.join(dir, "package.json"), "utf8"),
    );
    packageDirs(Object.keys({ ...dependencies, ...optionalDependencies }), dir, found);
  }
  return [...found];
}

const botPackages = packageDirs(["puppeteer-core", "@sparticuz/chromium"]).map(
  (dir) => `./${path.relative(ROOT, dir)}/**/*`,
);

/** @type {import('next').NextConfig} */
export default {
  poweredByHeader: false,
  outputFileTracingIncludes: {
    "/*": ["./bot/**/*", "./lib/**/*", "./vendor/**/*", ...botPackages],
  },
};
