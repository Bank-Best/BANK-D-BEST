/* Tryout Akbar SKD — diumumkan 28 Desember 2026, dibuka 1 Januari 2027.
   Cara mengaktifkan nanti (satu tempat ini saja):
   1. enabled: true
   2. startAt / endAt: isi jendela pengerjaan format ISO dengan zona WIB,
      contoh "2027-01-03T09:00:00+07:00" s.d. "2027-01-03T21:00:00+07:00".
   3. Ganti seed bila paket soal event berikutnya harus berbeda.
   Selama enabled:false atau di luar jendela, peserta tidak bisa memulai. */
const TRYOUT_AKBAR_CONFIG = {
  enabled: true,
  eventId: "tryout-akbar-skd-1",
  title: "Tryout Akbar SKD",
  startAt: "2027-01-01T00:00:00+07:00",
  endAt: "2027-01-01T23:59:59+07:00",
  seed: "bank-dbest-tryout-akbar-skd-1",
  durationMinutes: 100,
  quota: { TWK: 30, TIU: 35, TKP: 45 }
};

function tryoutAkbarStatus(nowMs) {
  const cfg = TRYOUT_AKBAR_CONFIG;
  const now = typeof nowMs === "number" ? nowMs : Date.now();
  const start = cfg.startAt ? Date.parse(cfg.startAt) : NaN;
  const end = cfg.endAt ? Date.parse(cfg.endAt) : NaN;
  if (!cfg.enabled || !isFinite(start) || !isFinite(end)) {
    return { state: "coming", canStart: false,
      message: "Segera Hadir — Tryout Akbar SKD sedang disiapkan Dek M. Jadwalnya belum diumumkan, latihan reguler di Arena SKD tetap bisa dipakai." };
  }
  if (now < start) {
    return { state: "scheduled", canStart: false,
      message: "Tryout Akbar SKD dibuka " + new Date(start).toLocaleString("id-ID", { timeZone: "Asia/Jakarta", dateStyle: "full", timeStyle: "short" }) + " WIB. Latihan reguler tetap bisa dipakai." };
  }
  if (now > end) {
    return { state: "closed", canStart: false,
      message: "Tryout Akbar SKD edisi ini sudah selesai. Hasil dan peringkatnya ada di Dashboard. Latihan reguler tetap bisa dipakai." };
  }
  return { state: "open", canStart: true,
    message: "Tryout Akbar SKD sedang dibuka. Satu kali pengerjaan per akun, 110 soal, 100 menit." };
}

/* RNG deterministik dari seed: paket yang sama untuk semua peserta. */
function tryoutAkbarRng_(seedText) {
  let h = 2166136261;
  const s = String(seedText || "");
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  let a = h >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function buildTryoutAkbarQuestionSet() {
  const cfg = TRYOUT_AKBAR_CONFIG;
  const source = (typeof ensureQuestionBankReady_ === "function")
    ? ensureQuestionBankReady_()
    : ((typeof questionBank !== "undefined" && Array.isArray(questionBank)) ? questionBank : []);
  const out = [];
  ["TWK", "TIU", "TKP"].forEach(function (subName) {
    const official = (typeof SKD_2026_OFFICIAL_CATEGORIES !== "undefined")
      ? SKD_2026_OFFICIAL_CATEGORIES[subName] : null;
    const all = source
      .filter(q => String(q.subtest || "").trim().toUpperCase() === subName)
      .map(q => ({ ...q, options: Array.isArray(q.options) ? [...q.options] : [] }))
      .sort((x, y) => String(x.id || x.question).localeCompare(String(y.id || y.question)));
    const isOfficial = q => !official || official.has(
      (typeof canonicalSkd2026Category_ === "function")
        ? canonicalSkd2026Category_(subName, q.category) : String(q.category || "").trim());
    const pool = all.filter(isOfficial);
    const rand = tryoutAkbarRng_(cfg.seed + "|" + subName);
    const shuffleSeeded = arr => {
      for (let i = arr.length - 1; i > 0; i--) {
        const j = Math.floor(rand() * (i + 1));
        const tmp = arr[i]; arr[i] = arr[j]; arr[j] = tmp;
      }
      return arr;
    };
    shuffleSeeded(pool);
    const picked = pool.slice(0, cfg.quota[subName]);
    if (picked.length < cfg.quota[subName]) {
      /* Bank bawaan cadangan: lengkapi dari soal subtes yang sama agar tetap 110. */
      const pickedIds = new Set(picked.map(q => q.id || q.question));
      const rest = shuffleSeeded(all.filter(q => !pickedIds.has(q.id || q.question)));
      picked.push(...rest.slice(0, cfg.quota[subName] - picked.length));
    }
    out.push(...picked);
  });
  return out;
}

function tryoutAkbarDoneKey_(username) {
  return "bankdbest_tryout_akbar_done_" + TRYOUT_AKBAR_CONFIG.eventId + "_" +
    String(username || "").trim().replace(/\s+/g, "").toLowerCase();
}

function tryoutAkbarAlreadyDone_(username) {
  if (!username) return false;
  try {
    if (localStorage.getItem(tryoutAkbarDoneKey_(username))) return true;
  } catch (e) {}
  try {
    if (typeof getHistoryKey === "function") {
      const hist = JSON.parse(localStorage.getItem(getHistoryKey()) || "[]");
      return hist.some(h => String(h.mode || "").indexOf("Tryout Akbar SKD") === 0 &&
        String(h.username || "").trim().toLowerCase() === String(username).trim().toLowerCase());
    }
  } catch (e) {}
  return false;
}

function startTryoutAkbar() {
  const status = tryoutAkbarStatus();
  if (!status.canStart) { alert(status.message); return; }
  if (typeof isExamActive !== "undefined" && isExamActive) return;
  const username = (typeof loggedUser !== "undefined" && loggedUser) ? (loggedUser.username || "") : "";
  if (!username) { alert("Silakan login akun peserta terlebih dahulu sebelum mengikuti Tryout Akbar SKD."); return; }
  if (tryoutAkbarAlreadyDone_(username)) {
    alert("Kamu sudah mengerjakan Tryout Akbar SKD edisi ini. Satu akun hanya satu kali pengerjaan. Hasilmu ada di Dashboard.");
    return;
  }
  const questions = buildTryoutAkbarQuestionSet();
  const totalQuota = TRYOUT_AKBAR_CONFIG.quota.TWK + TRYOUT_AKBAR_CONFIG.quota.TIU + TRYOUT_AKBAR_CONFIG.quota.TKP;
  if (questions.length !== totalQuota) {
    alert("Paket soal Tryout Akbar belum lengkap. Silakan muat ulang halaman atau hubungi Dek M.");
    return;
  }
  window.__tryoutAkbarPending = {
    questions: questions,
    label: "Tryout Akbar SKD • Paket Khusus (100 Menit)",
    durationMinutes: TRYOUT_AKBAR_CONFIG.durationMinutes,
    eventId: TRYOUT_AKBAR_CONFIG.eventId,
    username: username
  };
  const dur = document.getElementById("durationSelect");
  if (dur) dur.value = "100";
  const focus = document.getElementById("subtestFocusSelect");
  if (focus) focus.value = "ALL";
  const order = document.getElementById("orderSelect");
  if (order) order.value = "standard";
  if (typeof startExam === "function") startExam();
  if (typeof isExamActive === "undefined" || !isExamActive) {
    window.__tryoutAkbarPending = null;
  }
}

function renderTryoutAkbarCard() {
  const status = tryoutAkbarStatus();
  const badge = document.getElementById("tryoutAkbarBadge");
  const desc = document.getElementById("tryoutAkbarDesc");
  const btn = document.getElementById("tryoutAkbarBtn");
  if (badge) badge.textContent = status.state === "open" ? "Sedang Dibuka" :
    (status.state === "closed" ? "Sudah Selesai" : (status.state === "scheduled" ? "Dibuka 1 Jan 2027" : "Segera Hadir"));
  if (desc) desc.textContent = status.message;
  if (btn) {
    btn.disabled = !status.canStart;
    btn.textContent = status.canStart ? "Mulai Tryout Akbar SKD" : (status.state === "scheduled" ? "Dibuka 1 Januari 2027" : (status.state === "closed" ? "Sudah Selesai" : "Segera Hadir"));
    btn.className = status.canStart
      ? "w-full bg-gradient-to-r from-amber-500 to-yellow-500 hover:from-amber-600 hover:to-yellow-600 text-white font-extrabold py-3 px-6 rounded-xl shadow-md transition text-base"
      : "w-full bg-slate-200 text-slate-500 font-extrabold py-3 px-6 rounded-xl text-base cursor-not-allowed";
  }
}

if (typeof document !== "undefined") {
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", renderTryoutAkbarCard);
  } else {
    renderTryoutAkbarCard();
  }
}
