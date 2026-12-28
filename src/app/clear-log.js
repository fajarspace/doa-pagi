"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { callApi } from "./api-client";

export default function ClearLog() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function clear() {
    if (!window.confirm("Hapus semua isi log? Riwayat sesi dan screenshot tidak ikut terhapus.")) return;
    setBusy(true);
    const result = await callApi("/api/log", {}, "DELETE");
    setError(result.message);
    router.refresh();
    setBusy(false);
  }

  return (
    <span>
      {error && (
        <small className="error" role="alert">
          {error}{" "}
        </small>
      )}
      <button type="button" className="link" disabled={busy} onClick={clear}>
        Bersihkan log
      </button>
    </span>
  );
}
