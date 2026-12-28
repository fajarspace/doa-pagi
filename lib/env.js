const path = require("path");

// Muat .env (bawaan Node 20.12+). Variable yang sudah ada di environment menang.
function loadEnv() {
  try {
    process.loadEnvFile(path.join(process.cwd(), ".env"));
  } catch {}
}

module.exports = { loadEnv };
