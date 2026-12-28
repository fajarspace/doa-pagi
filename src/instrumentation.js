// Dipanggil Next.js sekali saat server menyala. Hosting yang mengenali proyek
// Next.js sering menjalankan `next start` langsung, melewati app.js — tanpa ini
// halaman web tampil normal tapi bot tidak pernah join.
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs" && process.env.NEXT_PHASE !== "phase-production-build") {
    const { startScheduler } = await import("../lib/scheduler");
    startScheduler();
  }
}
