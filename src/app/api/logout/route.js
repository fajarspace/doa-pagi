import { cookies } from "next/headers";
import { COOKIE } from "../../../../lib/auth";
import { fail, readJson } from "../../../server/guard";

export async function POST(request) {
  if (!(await readJson(request))) return fail(400, "Permintaan tidak valid.");
  (await cookies()).delete(COOKIE);
  return Response.json({ ok: true });
}
