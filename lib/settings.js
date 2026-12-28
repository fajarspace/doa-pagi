// Pengaturan bot. Diubah lewat halaman /pengaturan dan disimpan di database;
// selama belum pernah disimpan, nilainya diambil dari .env. Dibaca ulang tiap
// kali dipakai, jadi perubahan berlaku tanpa restart.
const { getDb, transaction, replaceSettings } = require("./db");
const { DAY_CODES, DURATION, TIME_PATTERN } = require("./schedule");

function fromEnv(env) {
  const duration = parseInt(env.DURATION_MIN || "", 10);
  return {
    enabled: true,
    days: ["Mon", "Tue", "Wed", "Thu", "Fri"],
    start: "07:58",
    durationMin: duration > 0 ? duration : 35,
    domain: (env.ZOOM_DOMAIN || "zoom.us").trim(),
    meetingId: (env.ZOOM_MEETING_ID || "").replace(/\s+/g, ""),
    // pwd terenkripsi yang menempel di link undangan — bukan passcode mentah
    pwd: (env.ZOOM_PWD || "").trim(),
    // passcode mentah, dipakai kalau Zoom tetap menampilkan kolomnya
    passcode: (env.ZOOM_PASSCODE || "").trim(),
    displayName: (env.DISPLAY_NAME || "").trim(),
  };
}

function readSaved() {
  try {
    const rows = getDb().prepare("SELECT key, value FROM settings").all();
    return { values: Object.fromEntries(rows.map((r) => [r.key, JSON.parse(r.value)])), problem: null };
  } catch (e) {
    return { values: null, problem: `Database tidak bisa dibaca (${e.message}), nilai dari .env yang dipakai` };
  }
}

const getSettings = (env = process.env) => ({ ...fromEnv(env), ...readSaved().values });

function settingsProblems(env = process.env) {
  const s = getSettings(env);
  const missing = [!s.meetingId && "link meeting", !s.displayName && "nama tampil"].filter(Boolean);
  return [
    missing.length && `Belum diisi: ${missing.join(" dan ")}`,
    readSaved().problem,
  ].filter(Boolean);
}

function meetingLink({ domain, meetingId, pwd }) {
  if (!meetingId) return "";
  return `https://${domain}/j/${meetingId}${pwd ? `?pwd=${encodeURIComponent(pwd)}` : ""}`;
}

// Hanya domain Zoom yang diterima: bot akan membuka alamat ini dan mengetikkan
// nama serta passcode di sana.
function parseMeetingLink(text) {
  const found = String(text || "").match(/https:\/\/\S+/);
  let url;
  try {
    url = new URL(found[0]);
  } catch {
    return null;
  }
  const isZoom = url.hostname === "zoom.us" || url.hostname.endsWith(".zoom.us");
  const id = url.pathname.match(/\/(?:j|w|wc|wc\/join)\/(\d{9,12})(?:\/|$)/);
  if (!isZoom || url.port || !id) return null;
  return { domain: url.hostname, meetingId: id[1], pwd: url.searchParams.get("pwd") || "" };
}

function validateSettings(input) {
  const errors = {};
  const text = (v) => String(v ?? "").trim();

  const enabled = input.enabled === true;
  const days = DAY_CODES.filter((d) => Array.isArray(input.days) && input.days.includes(d));
  if (enabled && days.length === 0) errors.days = "Pilih minimal satu hari.";

  const start = text(input.start);
  if (!TIME_PATTERN.test(start)) errors.start = "Isi jam mulai, misalnya 07:58.";

  const durationMin = Number(input.durationMin);
  if (!Number.isInteger(durationMin) || durationMin < DURATION.min || durationMin > DURATION.max) {
    errors.durationMin = `Isi antara ${DURATION.min} dan ${DURATION.max} menit.`;
  }

  const meeting = parseMeetingLink(input.meetingLink);
  if (!meeting) {
    errors.meetingLink = "Tempel link undangan Zoom, misalnya https://us06web.zoom.us/j/123456789?pwd=…";
  }

  const passcode = text(input.passcode);
  if (passcode.length > 64) errors.passcode = "Passcode terlalu panjang.";

  const displayName = text(input.displayName);
  if (!displayName) errors.displayName = "Isi nama yang tampil di daftar peserta.";
  else if (displayName.length > 64) errors.displayName = "Maksimal 64 huruf.";

  if (Object.keys(errors).length) return { errors, values: null };
  return {
    errors: null,
    values: { enabled, days, start, durationMin, ...meeting, passcode, displayName },
  };
}

function saveSettings(values) {
  transaction(getDb(), () => replaceSettings(getDb(), values));
}

module.exports = {
  getSettings,
  settingsProblems,
  meetingLink,
  parseMeetingLink,
  validateSettings,
  saveSettings,
};
