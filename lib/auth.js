// Login satu password (ADMIN_PASSWORD di .env) dengan cookie bertanda tangan.
// Mengganti password otomatis membatalkan semua login lama.
const { createHash, createHmac, timingSafeEqual } = require("crypto");

const COOKIE = "doa_pagi";
const MAX_AGE_S = 30 * 24 * 60 * 60;
const MIN_LENGTH = 8;
const FAIL_LIMIT = 10;
const FAIL_WINDOW_MS = 10 * 60 * 1000;

let failures = [];

const password = () => process.env.ADMIN_PASSWORD || "";
const isConfigured = () => password().length >= MIN_LENGTH;
const digest = (v) => createHash("sha256").update(String(v)).digest();
const sameSecret = (a, b) => timingSafeEqual(digest(a), digest(b));
const sign = (expires) =>
  createHmac("sha256", digest(`doa-pagi:${password()}`)).update(String(expires)).digest("hex");

function createToken(now = Date.now()) {
  const expires = now + MAX_AGE_S * 1000;
  return `${expires}.${sign(expires)}`;
}

function verifyToken(token, now = Date.now()) {
  if (!isConfigured() || !token) return false;
  const [expires, signature] = String(token).split(".");
  return Number(expires) > now && sameSecret(signature, sign(expires));
}

// Mengembalikan "ok", "salah", atau "terkunci" (terlalu banyak salah).
function checkPassword(input, now = Date.now()) {
  failures = failures.filter((t) => now - t < FAIL_WINDOW_MS);
  if (failures.length >= FAIL_LIMIT) return "terkunci";
  if (isConfigured() && sameSecret(input, password())) return "ok";
  failures.push(now);
  return "salah";
}

module.exports = { COOKIE, MAX_AGE_S, MIN_LENGTH, isConfigured, createToken, verifyToken, checkPassword };
