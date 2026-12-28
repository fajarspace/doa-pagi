import { cookies } from "next/headers";
import { COOKIE, MAX_AGE_S, createToken, checkPassword } from "../../../../lib/auth";
import { fail, readJson } from "../../../server/guard";

export async function POST(request) {
  const body = await readJson(request);
  if (!body) return fail(400, "Permintaan tidak valid.");
  const result = checkPassword(body.password);
  if (result === "terkunci") return fail(429, "Terlalu banyak percobaan. Coba lagi 10 menit lagi.");
  if (result !== "ok") return fail(401, "Password salah.");

  (await cookies()).set(COOKIE, createToken(), {
    httpOnly: true,
    sameSite: "lax",
    secure: request.headers.get("x-forwarded-proto") === "https",
    path: "/",
    maxAge: MAX_AGE_S,
  });
  return Response.json({ ok: true });
}
