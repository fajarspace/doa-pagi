import { isConfigured, MIN_LENGTH } from "../../../lib/auth";
import { getSettings, meetingLink } from "../../../lib/settings";
import { getStatus } from "../../../lib/status";
import { isLoggedIn } from "../../server/guard";
import AutoRefresh from "../auto-refresh";
import Header from "../header";
import LoginForm from "./login-form";
import SettingsForm from "./settings-form";

export const dynamic = "force-dynamic";
export const metadata = { title: "Pengaturan — Doa Pagi" };

function Content({ loggedIn }) {
  if (!isConfigured()) {
    return (
      <section className="panel">
        <p className="title">Halaman ini belum punya password</p>
        <p>
          Tambahkan variabel <code>ADMIN_PASSWORD</code> (minimal {MIN_LENGTH} huruf) di pengaturan environment
          hosting atau file <code>.env</code>, lalu restart app.
        </p>
      </section>
    );
  }
  if (!loggedIn) return <LoginForm />;

  const { domain, meetingId, pwd, ...settings } = getSettings();
  const { now, running, schedulerAlive } = getStatus();
  return (
    <>
      <AutoRefresh seconds={5} />
      {!schedulerAlive && (
        <p className="problem">
          Penjadwal tidak berjalan, jadi bot tidak akan join. Jalankan app dengan <code>npm start</code> atau{" "}
          <code>npm run dev</code>.
        </p>
      )}
      <SettingsForm
        initial={{ ...settings, meetingLink: meetingLink({ domain, meetingId, pwd }) }}
        now={now}
        check={{ ...globalThis.__doaPagi?.check }}
        running={running && { message: running.message, kind: running.kind }}
      />
    </>
  );
}

export default async function SettingsPage() {
  const loggedIn = await isLoggedIn();
  return (
    <>
      <Header title="Pengaturan" path="/pengaturan" />
      <Content loggedIn={loggedIn} />
    </>
  );
}
