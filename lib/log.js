const fs = require("fs");
const { dataPath } = require("./paths");

const MAX_BYTES = 1024 * 1024;
const logFile = () => dataPath("bot.log");

function log(msg, tag = "app") {
  const line = `[${new Date().toISOString()}] [${tag}] ${msg}`;
  console.log(line);
  try {
    const file = logFile();
    fs.appendFileSync(file, line + "\n");
    if (fs.statSync(file).size > MAX_BYTES) {
      fs.writeFileSync(file, fs.readFileSync(file, "utf8").slice(-MAX_BYTES / 2));
    }
  } catch {}
}

function tailLog(lines = 40) {
  try {
    return fs.readFileSync(logFile(), "utf8").trimEnd().split("\n").filter(Boolean).slice(-lines);
  } catch {
    return [];
  }
}

// Dikosongkan, bukan dihapus, supaya bot yang sedang berjalan tetap bisa menulis.
const clearLog = () => fs.writeFileSync(logFile(), "");

module.exports = { log, tailLog, clearLog };
