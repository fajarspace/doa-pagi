import { getStatus } from "../../../../lib/status";

export const dynamic = "force-dynamic";

// Untuk monitor uptime dan verifikasi deploy: 503 kalau penjadwal mati.
export async function GET() {
  const { schedulerAlive, running, next, sessions, problems } = getStatus();
  const last = sessions.find((s) => s.status !== "running");
  return Response.json(
    {
      ok: schedulerAlive && problems.length === 0,
      schedulerAlive,
      problems,
      running: running && { id: running.id, phase: running.phase, message: running.message },
      next: next && new Date(next.start).toISOString(),
      last: last ? { id: last.id, status: last.status, message: last.message } : null,
    },
    { status: schedulerAlive ? 200 : 503 },
  );
}
