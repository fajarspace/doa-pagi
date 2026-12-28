"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { callApi } from "../api-client";

export default function LoginForm() {
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    const result = await callApi("/api/login", { password });
    setBusy(false);
    setError(result.message);
    if (result.ok) router.refresh();
  }

  return (
    <form className="panel login" onSubmit={submit}>
      <label className="field">
        <span>Password</span>
        <input
          type="password"
          autoComplete="current-password"
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          aria-invalid={!!error}
        />
        <small>
          Isinya sama dengan <code>ADMIN_PASSWORD</code> di server.
        </small>
      </label>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <button className="primary" disabled={busy}>
        {busy ? "Memeriksa…" : "Masuk"}
      </button>
    </form>
  );
}
