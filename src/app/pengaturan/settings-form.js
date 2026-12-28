"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { DAY_CODES, DURATION, TIME_PATTERN, nextSession } from "../../../lib/schedule";
import { callApi } from "../api-client";

const DAYS = [
  ["Mon", "Senin"],
  ["Tue", "Selasa"],
  ["Wed", "Rabu"],
  ["Thu", "Kamis"],
  ["Fri", "Jumat"],
  ["Sat", "Sabtu"],
  ["Sun", "Minggu"],
];

const format = (options) => new Intl.DateTimeFormat("id-ID", { timeZone: "Asia/Jakarta", ...options });
const longDate = format({ weekday: "long", day: "numeric", month: "long" });
const time = format({ hour: "2-digit", minute: "2-digit" });

function describeNext(form, now) {
  if (!form.enabled) return "Jadwal mati. Bot tidak akan join sampai dinyalakan lagi.";
  const durationMin = Number(form.durationMin);
  const validDuration = durationMin >= DURATION.min && durationMin <= DURATION.max;
  if (!form.days.length || !TIME_PATTERN.test(form.start) || !validDuration) {
    return "Lengkapi hari, jam, dan lama sesi.";
  }
  const next = nextSession({ ...form, durationMin }, now);
  return `Berikutnya ${longDate.format(next.start)}, pukul ${time.format(next.start)} sampai ${time.format(next.end)} WIB.`;
}

function Field({ label, hint, error, children }) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
      {error ? <small className="error">{error}</small> : hint && <small>{hint}</small>}
    </label>
  );
}

function BotPanel({ running, check, dirty }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function run(action) {
    setBusy(true);
    const result = await callApi("/api/bot", { action });
    setError(result.message);
    router.refresh();
    setBusy(false);
  }

  return (
    <section className="panel">
      <h2>Bot</h2>
      {running ? (
        <>
          <p className="live">{running.message}</p>
          <p className="muted">
            {running.kind === "uji"
              ? "Uji coba keluar sendiri sekitar 1 menit setelah masuk."
              : "Kalau dihentikan, bot tidak masuk lagi untuk sesi ini."}
          </p>
          <button type="button" className="danger" disabled={busy} onClick={() => run("stop")}>
            Hentikan bot
          </button>
        </>
      ) : (
        <>
          <p className="muted">
            Bot masuk ke meeting di atas sekitar 1 menit dengan nama yang tersimpan, jadi peserta lain bisa
            melihatnya.
          </p>
          <button type="button" disabled={busy || dirty} onClick={() => run("test")}>
            Uji join sekarang
          </button>
          {dirty && <small> Simpan perubahan dulu.</small>}
          <p className="muted">
            Cek server memastikan form join Zoom bisa muncul di server ini, tanpa masuk ke meeting.
          </p>
          <button type="button" disabled={busy || check.running} onClick={() => run("check")}>
            {check.running ? "Mengecek… (bisa 2 menit)" : "Cek server"}
          </button>
          {check.output && <pre>{check.output.trim()}</pre>}
        </>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}

export default function SettingsForm({ initial, now, running, check }) {
  const router = useRouter();
  const [saved, setSaved] = useState(initial);
  const [form, setForm] = useState(initial);
  const [errors, setErrors] = useState({});
  const [notice, setNotice] = useState(null);
  const [busy, setBusy] = useState(false);

  const dirty = JSON.stringify(form) !== JSON.stringify(saved);

  function update(patch) {
    setForm((f) => ({ ...f, ...patch }));
    setErrors((e) => Object.fromEntries(Object.entries(e).filter(([key]) => !(key in patch))));
    setNotice(null);
  }

  // urutan hari dibuat tetap supaya mencentang ulang tidak dianggap perubahan
  function toggleDay(code) {
    update({ days: DAY_CODES.filter((d) => (d === code) !== form.days.includes(d)) });
  }

  async function save(event) {
    event.preventDefault();
    setBusy(true);
    const result = await callApi("/api/settings", form, "PUT");
    setBusy(false);
    setErrors(result.errors || {});
    if (result.ok) {
      setSaved(result.settings);
      setForm(result.settings);
      router.refresh();
    }
    setNotice(result.ok ? { ok: true, text: "Tersimpan." } : { ok: false, text: result.message });
  }

  async function logout() {
    await callApi("/api/logout", {});
    router.refresh();
  }

  const text = (key) => ({
    value: form[key],
    onChange: (e) => update({ [key]: e.target.value }),
    "aria-invalid": !!errors[key],
  });

  return (
    <>
      <form onSubmit={save} noValidate>
        <section className="panel">
          <div className="row">
            <h2>Jadwal</h2>
            <label className="switch">
              <input
                type="checkbox"
                role="switch"
                checked={form.enabled}
                onChange={(e) => update({ enabled: e.target.checked })}
              />
              <span>{form.enabled ? "Aktif" : "Mati"}</span>
            </label>
          </div>

          <fieldset className="days">
            <legend>Hari</legend>
            {DAYS.map(([code, label]) => (
              <label key={code}>
                <input type="checkbox" checked={form.days.includes(code)} onChange={() => toggleDay(code)} />
                <span>{label}</span>
              </label>
            ))}
            {errors.days && <small className="error">{errors.days}</small>}
          </fieldset>

          <div className="pair">
            <Field label="Jam mulai (WIB)" error={errors.start}>
              <input type="time" {...text("start")} />
            </Field>
            <Field label="Lama di meeting (menit)" error={errors.durationMin}>
              <input type="number" inputMode="numeric" min={DURATION.min} max={DURATION.max} {...text("durationMin")} />
            </Field>
          </div>
          <p className="muted">{describeNext(form, now)}</p>
        </section>

        <section className="panel">
          <h2>Meeting</h2>
          <Field
            label="Link undangan Zoom"
            hint="Tempel link lengkap. ID meeting dan kodenya diambil otomatis."
            error={errors.meetingLink}
          >
            <input type="url" autoComplete="off" spellCheck={false} {...text("meetingLink")} />
          </Field>
          <div className="pair">
            <Field label="Nama tampil" hint="Terlihat di daftar peserta." error={errors.displayName}>
              <input type="text" autoComplete="off" {...text("displayName")} />
            </Field>
            <Field label="Passcode (opsional)" hint="Dipakai kalau Zoom tetap memintanya." error={errors.passcode}>
              <input type="text" autoComplete="off" spellCheck={false} {...text("passcode")} />
            </Field>
          </div>
        </section>

        <div className="actions">
          <button className="primary" disabled={busy || !dirty}>
            {busy ? "Menyimpan…" : "Simpan"}
          </button>
          <p role="status" className={notice?.ok === false ? "error" : "muted"}>
            {notice?.text || (dirty ? "Ada perubahan yang belum disimpan." : "")}
          </p>
        </div>
      </form>

      <BotPanel running={running} check={check} dirty={dirty} />

      <p>
        <button type="button" className="link" onClick={logout}>
          Keluar
        </button>
      </p>
    </>
  );
}
