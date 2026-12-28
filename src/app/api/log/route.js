import { clearLog } from "../../../../lib/log";
import { fail, isLoggedIn, readJson } from "../../../server/guard";

export async function DELETE(request) {
  if (!(await isLoggedIn())) return fail(401, "Sesi login habis. Masuk lagi lewat Pengaturan.");
  if (!(await readJson(request))) return fail(400, "Permintaan tidak valid.");
  try {
    clearLog();
  } catch (e) {
    return fail(500, `Log gagal dibersihkan: ${e.message}`);
  }
  return Response.json({ ok: true });
}
