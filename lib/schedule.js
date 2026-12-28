// Hitungan jadwal dalam WIB (UTC+7, tanpa DST), tidak bergantung pada zona waktu
// server. Murni tanpa akses file, jadi dipakai juga di browser untuk pratinjau.
const MINUTE = 60 * 1000;
const DAY = 24 * 60 * MINUTE;
const WIB_OFFSET = 7 * 60 * MINUTE;
const DAY_CODES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const DURATION = { min: 5, max: 240 }; // menit
const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

const pad = (n) => String(n).padStart(2, "0");

function wib(now = Date.now()) {
  const d = new Date(now + WIB_OFFSET);
  return {
    day: DAY_CODES[d.getUTCDay()],
    dateKey: d.toISOString().slice(0, 10),
    hhmm: `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`,
  };
}

const fromWib = (dateKey, hhmm) => Date.parse(`${dateKey}T${hhmm}:00+07:00`);

// Jam ikut menjadi bagian id: kalau jadwal hari ini digeser setelah sesi pagi
// selesai, sesi di jam baru tetap dijalankan.
function sessionOn(dateKey, { enabled, days, start: hhmm, durationMin }) {
  const start = fromWib(dateKey, hhmm);
  if (!enabled || !days.includes(wib(start).day)) return null;
  return {
    id: `${dateKey}-${hhmm.replace(":", "")}`,
    kind: "jadwal",
    start,
    end: start + durationMin * MINUTE,
  };
}

// Sesi yang sedang berlangsung dan masih layak dimasuki. Setelah gagal atau
// restart, bot boleh masuk lagi selama sisa waktunya masih berarti.
function currentSession(settings, now = Date.now()) {
  const joinable = (s) =>
    s && now >= s.start && now <= s.end - Math.min(5 * MINUTE, (s.end - s.start) / 3);
  // kemarin ikut dicek: sesi larut malam bisa melewati tengah malam
  return (
    [now, now - DAY].map((t) => sessionOn(wib(t).dateKey, settings)).find(joinable) || null
  );
}

function nextSession(settings, now = Date.now()) {
  for (let i = 0; i <= 7; i++) {
    const s = sessionOn(wib(now + i * DAY).dateKey, settings);
    if (s && s.start > now) return s;
  }
  return null;
}

module.exports = { MINUTE, DAY_CODES, DURATION, TIME_PATTERN, wib, fromWib, currentSession, nextSession };
