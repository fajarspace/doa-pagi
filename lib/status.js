// Ringkasan keadaan bot untuk halaman web dan /api/status.
const { getSettings, settingsProblems } = require("./settings");
const { nextSession } = require("./schedule");
const { listSessions, isRunning } = require("./session-store");

const TICK_LIMIT_MS = 60 * 1000;

function displayStatus(s, now) {
  if (s.status === "running") {
    // tercatat berjalan tapi prosesnya sudah tidak ada = terputus
    return isRunning(s, now) ? "running" : "interrupted";
  }
  return s.stopRequested && s.status === "failed" ? "stopped" : s.status;
}

function getStatus(now = Date.now()) {
  const scheduler = globalThis.__doaPagi?.info || null;
  const { enabled, days, start, durationMin } = getSettings();
  const sessions = listSessions(10).map((s) => ({
    ...s,
    status: displayStatus(s, now),
  }));
  return {
    now,
    schedulerAlive: !!scheduler?.lastTick && now - scheduler.lastTick < TICK_LIMIT_MS,
    startedAt: scheduler?.startedAt || null,
    selfPing: scheduler?.selfUrl
      ? { everyMin: scheduler.pingMin, last: scheduler.lastPing }
      : null,
    running: sessions.find((s) => s.status === "running") || null,
    schedule: { enabled, days, start, durationMin },
    next: nextSession(getSettings(), now),
    sessions,
    problems: settingsProblems(),
  };
}

module.exports = { getStatus };
