// Panggil API sendiri; selalu mengembalikan { ok, message, errors }.
export async function callApi(url, body, method = "POST") {
  try {
    const res = await fetch(url, {
      method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    return { ...data, ok: res.ok, message: data.message || (res.ok ? "" : `Server menjawab ${res.status}.`) };
  } catch {
    return { ok: false, message: "Server tidak bisa dihubungi. Cek koneksi lalu coba lagi." };
  }
}
