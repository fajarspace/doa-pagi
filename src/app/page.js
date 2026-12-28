import Link from "next/link";
import { getStatus } from "../../lib/status";
import { tailLog } from "../../lib/log";
import { isLoggedIn } from "../server/guard";
import AutoRefresh from "./auto-refresh";
import ClearLog from "./clear-log";
import Header from "./header";

export const dynamic = "force-dynamic";

const fmt = (options) => new Intl.DateTimeFormat("id-ID", { timeZone: "Asia/Jakarta", ...options });
const dateTime = fmt({ weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });
const shortDate = fmt({ weekday: "short", day: "numeric", month: "short" });
const time = fmt({ hour: "2-digit", minute: "2-digit" });

const STATUS_LABEL = {
  running: "Berjalan",
  done: "Berhasil",
  failed: "Gagal",
  interrupted: "Terputus",
  stopped: "Dihentikan",
};

const DAY_LABEL = { Mon: "Sen", Tue: "Sel", Wed: "Rab", Thu: "Kam", Fri: "Jum", Sat: "Sab", Sun: "Min" };

function describeSchedule({ enabled, days, start, durationMin }) {
  if (!enabled) return "Jadwal dimatikan";
  return `${days.map((d) => DAY_LABEL[d]).join(", ")} pukul ${start.replace(":", ".")} WIB, ${durationMin} menit`;
}

function describeEntry(s, now) {
  if (s.joinedAt) return `masuk ${time.format(s.joinedAt)}`;
  if (s.status !== "running") return `tidak sempat masuk · ${time.format(s.startedAt)}`;
  const seconds = Math.round((now - s.startedAt) / 1000);
  return `belum masuk · sudah ${seconds < 60 ? `${seconds} detik` : `${Math.floor(seconds / 60)} menit ${seconds % 60} detik`}`;
}

function headline({ schedulerAlive, running, next, schedule }) {
  if (running) return { tone: "running", title: running.message };
  if (!schedulerAlive) return { tone: "failed", title: "Penjadwal tidak berjalan" };
  if (!schedule.enabled) return { tone: "idle", title: "Jadwal dimatikan" };
  return { tone: "idle", title: next ? `Menunggu ${dateTime.format(next.start)} WIB` : "Tidak ada jadwal" };
}

export default async function StatusPage() {
  const loggedIn = await isLoggedIn();
  const status = getStatus();
  const logLines = tailLog(40);
  const { tone, title } = headline(status);
  const { running, sessions, problems, selfPing, startedAt } = status;

  return (
    <>
      <AutoRefresh seconds={status.running ? 3 : 15} />
      <Header title="Doa Pagi" path="/" />

      <section className={`panel now ${tone}`}>
        <p className="title">{title}</p>
        <p className="muted">
          Sekarang {dateTime.format(status.now)} WIB
          {running?.participants ? ` · ${running.participants} peserta` : ""}
          {running ? ` · sampai ${time.format(running.endsAt)}` : ""}
        </p>
        <p className="muted">
          {describeSchedule(status.schedule)} · <Link href="/pengaturan">Ubah</Link>
        </p>
      </section>

      {problems.map((p) => (
        <p key={p} className="problem">
          {p}. <Link href="/pengaturan">Buka Pengaturan</Link>
        </p>
      ))}

      <section>
        <h2>Riwayat</h2>
        {sessions.length === 0 ? (
          <p className="muted">Belum ada sesi yang tercatat.</p>
        ) : (
          <ul className="sessions">
            {sessions.map((s) => (
              <li key={s.id}>
                <span className="date">
                  {shortDate.format(s.startedAt)}
                  {s.kind !== "jadwal" && <small> ({s.kind})</small>}
                </span>
                <span className={`badge ${s.status}`}>{STATUS_LABEL[s.status]}</span>
                <span className="detail">
                  {s.message}
                  <small>
                    {describeEntry(s, status.now)}
                    {s.attempts > 1 ? ` · ${s.attempts} percobaan` : ""}
                  </small>
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section>
        <div className="row log-head">
          <h2>Log terakhir</h2>
          {loggedIn && logLines.length > 0 && <ClearLog />}
        </div>
        <pre>{logLines.join("\n") || "(belum ada log)"}</pre>
      </section>

      <footer className="muted">
        {startedAt ? `App menyala sejak ${dateTime.format(startedAt)} WIB` : "Dijalankan tanpa penjadwal"}
        {selfPing ? ` · self-ping tiap ${selfPing.everyMin} menit (${selfPing.last || "belum ada"})` : ""}
      </footer>
    </>
  );
}
