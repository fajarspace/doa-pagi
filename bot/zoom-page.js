// Membaca dan mengendalikan halaman Zoom Web Client.

const NAME_FIELD = '#input-for-name, input[placeholder*="name" i], input[aria-label*="name" i]';

// Membuka halaman join; belum masuk ke meeting.
async function openMeeting(browser, config, timeout) {
  // Izinkan mic/kamera di level browser: di headless prompt "Allow" tidak
  // pernah terjawab dan bot tertahan di overlay izin.
  const context = browser.defaultBrowserContext();
  for (const origin of [`https://${config.domain}`, "https://zoom.us", "https://app.zoom.us"]) {
    await context.overridePermissions(origin, ["microphone", "camera"]).catch(() => {});
  }
  const page = await browser.newPage();
  // UA headless bawaan sering ditolak Zoom. Versinya mengikuti browser asli
  // supaya tidak lama-lama dianggap browser usang.
  const ua = (await browser.userAgent()).replace("HeadlessChrome", "Chrome");
  await page.setUserAgent(ua);

  const query = config.pwd ? `?pwd=${encodeURIComponent(config.pwd)}` : "";
  const url = `https://${config.domain}/wc/join/${config.meetingId}${query}`;
  // Tidak menunggu "network idle": halaman Zoom terus mengirim telemetri, jadi
  // di server lambat kondisi itu bisa tidak pernah tercapai.
  await page.goto(url, { waitUntil: "domcontentloaded", timeout });
  return page;
}

const REJECTED =
  /allowed capacity|maximum number of attendees|meeting (is|has been) locked|(unable|failed|fail) to join (this|the) meeting|sign in to join|authorized attendees only/i;

// Urutan pengecekan penting: footer meeting (tombol "Leave", "Join Audio") sudah
// ada di DOM selagi overlay "Joining Meeting..." atau dialog penolakan masih
// tampil. Tombol "Leave" saja bukan bukti; kalau Zoom menampilkan jumlah peserta,
// angkanya harus minimal 1 (bot sendiri).
function classify({ text, hasLeave, hasForm, participants }) {
  if (/you have been removed|removed you from/i.test(text)) return "removed";
  if (/meeting has been ended|meeting has ended|meeting is over/i.test(text)) return "ended";
  if (/(incorrect|wrong|invalid) passcode|passcode (is )?(incorrect|wrong)/i.test(text)) return "bad-passcode";
  if (/automated bots? (are|is)(n['’]t| not) allowed/i.test(text)) return "bots-not-allowed";
  if (REJECTED.test(text)) return "rejected";
  if (/host will let you in|let you in soon|please wait, the meeting host/i.test(text)) return "waiting-room";
  if (/waiting for (the )?host to start|waiting for the host|meeting has not started/i.test(text)) return "waiting-host";
  if (/joining meeting/i.test(text)) return "connecting";
  if (hasLeave) return participants === 0 ? "connecting" : "in-meeting";
  if (hasForm) return "form";
  return "unknown";
}

async function readScreen(page) {
  const raw = await page.evaluate(() => {
    const visible = (el) => !!el && el.getClientRects().length > 0;
    const count = document
      .querySelector('[aria-label*="participants list" i]')
      ?.getAttribute("aria-label")
      .match(/\[(\d+)\]/);
    return {
      text: (document.body?.innerText || "").replace(/\s+/g, " ").trim(),
      hasLeave: !!document.querySelector('button[aria-label="Leave"], .footer__leave-btn-container'),
      hasForm: visible(document.querySelector("#input-for-name, .preview-join-button")),
      participants: count ? Number(count[1]) : null,
    };
  });
  return { ...raw, state: classify(raw) };
}

// Matikan kamera & mic — di halaman preview dan setelah masuk meeting. Tanpa ini
// bot tampil dengan video palsu Chrome (lingkaran hijau) dan bunyi bip.
async function setMediaOff(page, log) {
  try {
    const acted = await page.evaluate(() => {
      const out = [];
      for (const b of document.querySelectorAll("button")) {
        const label = `${b.getAttribute("aria-label") || ""} ${b.innerText || ""}`.toLowerCase().trim();
        if (/stop video|stop my video|turn off camera/.test(label)) {
          b.click();
          out.push("kamera");
        } else if (/\bmute\b/.test(label) && !/\bunmute\b/.test(label)) {
          b.click();
          out.push("mic");
        }
      }
      return out;
    });
    if (acted.length) log(`Dimatikan: ${acted.join(", ")}`);
  } catch {}
}

// Mengembalikan null kalau tombol Join berhasil diklik, atau alasan gagalnya.
async function clickJoin(page) {
  for (let i = 0; i < 20; i++) {
    const result = await page.evaluate(() => {
      const byText = [...document.querySelectorAll('button, [role="button"]')].find((el) =>
        /^(join|gabung)\b/i.test((el.innerText || "").trim()),
      );
      const btn = document.querySelector(".preview-join-button") || byText;
      if (!btn) return "Tombol Join tidak ditemukan";
      if (btn.disabled || /disabled/.test(btn.className)) return "Tombol Join tidak aktif";
      btn.click();
      return null;
    });
    if (!result) return null;
    if (i === 19) return result;
    await new Promise((r) => setTimeout(r, 1000));
  }
}

module.exports = { NAME_FIELD, openMeeting, classify, readScreen, setMediaOff, clickJoin };
