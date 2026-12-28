import { cookies } from "next/headers";
import { COOKIE, verifyToken } from "../../lib/auth";

export async function isLoggedIn() {
  return verifyToken((await cookies()).get(COOKIE)?.value);
}

// Membaca body JSON. Content-Type wajib JSON supaya form dari situs lain tidak
// bisa mengirim permintaan atas nama admin.
export async function readJson(request) {
  if (!request.headers.get("content-type")?.startsWith("application/json")) return null;
  try {
    const body = await request.json();
    return body && typeof body === "object" ? body : null;
  } catch {
    return null;
  }
}

export const fail = (status, message, extra) => Response.json({ message, ...extra }, { status });
