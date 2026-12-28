import { log } from "../../../../lib/log";
import { meetingLink, saveSettings, validateSettings } from "../../../../lib/settings";
import { fail, isLoggedIn, readJson } from "../../../server/guard";

export async function PUT(request) {
  if (!(await isLoggedIn())) return fail(401, "Sesi login habis. Muat ulang halaman lalu masuk lagi.");
  const body = await readJson(request);
  if (!body) return fail(400, "Permintaan tidak valid.");

  const { values, errors } = validateSettings(body);
  if (errors) return fail(422, "Belum tersimpan. Periksa isian yang ditandai.", { errors });
  try {
    saveSettings(values);
  } catch (e) {
    return fail(500, `Gagal menyimpan pengaturan: ${e.message}`);
  }
  log(
    values.enabled
      ? `Pengaturan disimpan: ${values.days.join(",")} ${values.start} WIB, ${values.durationMin} menit.`
      : "Pengaturan disimpan: jadwal dimatikan.",
  );
  // nilai yang sudah dirapikan, supaya form menampilkan persis yang tersimpan
  const { domain, meetingId, pwd, ...rest } = values;
  return Response.json({ settings: { ...rest, meetingLink: meetingLink({ domain, meetingId, pwd }) } });
}
