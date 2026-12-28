const path = require("path");

// Semua file yang ditulis app (pengaturan, riwayat, log, screenshot, Chromium).
// DATA_DIR memisahkannya dari folder kode, untuk hosting yang mengganti isi
// folder kode setiap deploy.
const dataPath = (...parts) =>
  path.join(/* turbopackIgnore: true */ process.env.DATA_DIR || process.cwd(), ...parts);

module.exports = { dataPath };
