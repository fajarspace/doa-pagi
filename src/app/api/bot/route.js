import { fail, isLoggedIn, readJson } from "../../../server/guard";

export async function POST(request) {
  if (!(await isLoggedIn())) return fail(401, "Sesi login habis. Muat ulang halaman lalu masuk lagi.");
  const body = await readJson(request);
  const scheduler = globalThis.__doaPagi;
  if (!scheduler) return fail(503, "Penjadwal tidak berjalan. Jalankan app dengan npm start atau npm run dev.");

  const action = {
    test: scheduler.startTest,
    stop: scheduler.stopBot,
    check: scheduler.startCheck,
  }[body?.action];
  if (!action) return fail(400, "Permintaan tidak valid.");
  try {
    action();
  } catch (e) {
    return fail(409, e.message);
  }
  return Response.json({ ok: true });
}
