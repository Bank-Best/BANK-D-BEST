/* Test SKB Bank-Dbest — model CAT seperti SKD.
   Arena SKB resmi dibuka 21 Desember 2026 atas keputusan Bang Best,
   khusus peserta yang lulus SKD dan disetujui Dek M. Peserta
   mengunggah bukti nilai SKD asli BKN, Dek M meneruskan ke Bang Best,
   Bang Best bilang yes/no. Admin admin_dbest langsung masuk. */
(function () {
  "use strict";
  const BANK = window.SKB_BANK || {};
  const LABELS = window.SKB_BANK_LABELS || {};
  let session = null;
  let timerId = null;

  function isAdmin() {
    try {
      if (typeof deskAdminLoggedIn !== "undefined" && deskAdminLoggedIn) return true;
    } catch (e) {}
    try {
      // Akun pemilik/Admin dikenal aplikasi: admin_dbest, best_d, admin,
      // serta nama Best D Pamungkas. Normalisasi kapital/spasi/simbol agar
      // sesi tersimpan Bang Best tetap dikenali. Peserta biasa tetap gerbang.
      const norm = function (v) { return String(v || "").trim().toLowerCase().replace(/[^a-z0-9]/g, ""); };
      const bypassUsernames = ["admindbest", "bestd", "admin", "bangbest"];
      const participantRaw = localStorage.getItem("cat_skd_logged_user_v1");
      const participant = participantRaw ? JSON.parse(participantRaw) : null;
      if (participant && participant.nama &&
          (bypassUsernames.includes(norm(participant.username)) ||
           norm(participant.nama) === "bestdpamungkas")) return true;
      const raw = localStorage.getItem("dbest_desk_admin_session_v1") || sessionStorage.getItem("dbest_desk_admin_session_v1");
      const parsed = raw ? JSON.parse(raw) : null;
      return Boolean(parsed && parsed.loggedIn === true && norm(parsed.username) === "admindbest");
    } catch (e) { return false; }
  }
  function participant() {
    try {
      const raw = localStorage.getItem("cat_skd_logged_user_v1");
      const parsed = raw ? JSON.parse(raw) : null;
      return parsed && parsed.nama ? parsed : null;
    } catch (e) { return null; }
  }
  // Gerbang persetujuan SKB: peserta mengajukan bukti nilai SKD asli BKN,
  // Dek M meneruskan ke Bang Best, Bang Best bilang yes/no. Pengajuan dan
  // keputusan disimpan lewat kanal chat Admin yang sudah ada (PesanChat),
  // jadi bukti hanya terlihat peserta pengaju dan Admin, bukan publik.
  let skbAccessStatus = "unknown"; // unknown|none|pending|approved|rejected
  let skbProofData = "";
  function myKey() {
    const user = participant();
    return user ? String(user.username || user.nama || "").trim().replace(/\s+/g, "").toLowerCase() : "";
  }
  function statusCacheKey() {
    const key = myKey();
    return key ? "bankdbest_skb_access_status_v1_" + key : "";
  }
  function cachedAccessStatus() {
    const key = statusCacheKey();
    if (!key) return "unknown";
    try {
      const parsed = JSON.parse(localStorage.getItem(key) || "null");
      return parsed && ["none", "pending", "approved", "rejected"].includes(parsed.status) ? parsed.status : "unknown";
    } catch (e) { return "unknown"; }
  }
  function setAccessStatus(status) {
    skbAccessStatus = status;
    const key = statusCacheKey();
    if (key) {
      try { localStorage.setItem(key, JSON.stringify({ status: status, dicekPada: new Date().toISOString() })); } catch (e) {}
    }
    refreshSkbGate();
  }
  // Jalan 1: lulus tryout SKD Paket Lengkap 110 soal di Bank Best,
  // nilai ambang batas aplikasi TWK >= 65, TIU >= 80, TKP >= 166.
  const SKD_PG = { twk: 65, tiu: 80, tkp: 166 };
  let skbTryoutPass = null; // {twk,tiu,tkp,total,sumber}
  function isPassingRecord(rec) {
    if (!rec) return false;
    const full = (Array.isArray(rec.questions) && rec.questions.length >= 110) ||
      /paket lengkap/i.test(String(rec.mode || ""));
    return full && Number(rec.twk || 0) >= SKD_PG.twk &&
      Number(rec.tiu || 0) >= SKD_PG.tiu && Number(rec.tkp || 0) >= SKD_PG.tkp;
  }
  function recordSummary(rec, sumber) {
    return { twk: Number(rec.twk || 0), tiu: Number(rec.tiu || 0), tkp: Number(rec.tkp || 0),
      total: Number(rec.total || 0) || Number(rec.twk || 0) + Number(rec.tiu || 0) + Number(rec.tkp || 0), sumber: sumber };
  }
  function checkLocalTryoutPass() {
    const key = myKey();
    if (!key) return null;
    try {
      const flag = JSON.parse(localStorage.getItem("bankdbest_skb_lulus_tryout_v1_" + key) || "null");
      if (flag && flag.twk >= SKD_PG.twk && flag.tiu >= SKD_PG.tiu && flag.tkp >= SKD_PG.tkp) {
        return recordSummary(flag, "tryout Bank Best");
      }
    } catch (e) {}
    const user = participant();
    for (const storeKey of ["cat_skd_exam_history_v1", "cat_skd_exam_history_backup_v1"]) {
      try {
        const history = JSON.parse(localStorage.getItem(storeKey) || "[]");
        if (!Array.isArray(history)) continue;
        const mine = history.filter(function (rec) {
          const recKey = String(rec.username || "").trim().replace(/\s+/g, "").toLowerCase();
          return recKey ? recKey === key : String(rec.nama || "").trim().toLowerCase() === String(user && user.nama || "").trim().toLowerCase();
        });
        const passing = mine.filter(isPassingRecord)
          .sort(function (a, b) { return Number(b.total || 0) - Number(a.total || 0); })[0];
        if (passing) return recordSummary(passing, "tryout Bank Best");
        if (mine.length && !skbTryoutBest) {
          const best = mine.slice().sort(function (a, b) { return Number(b.total || 0) - Number(a.total || 0); })[0];
          if (best) skbTryoutBest = recordSummary(best, "tryout Bank Best");
        }
      } catch (e) {}
    }
    return null;
  }
  let skbTryoutBest = null;
  async function checkRekapTryoutPass() {
    const key = myKey();
    const user = participant();
    const url = endpoint();
    if (!key || !url) return null;
    try {
      const res = await fetch(url + "?mode=rekap&t=" + Date.now());
      const json = await res.json();
      const rows = json && Array.isArray(json.rekap) ? json.rekap : [];
      const mine = rows.filter(function (rec) {
        const recKey = String(rec.username || "").trim().replace(/\s+/g, "").toLowerCase();
        return recKey ? recKey === key
          : String(rec.nama || "").trim().toLowerCase() === String(user && user.nama || "").trim().toLowerCase();
      });
      const passing = mine.filter(isPassingRecord)
        .sort(function (a, b) { return Number(b.total || 0) - Number(a.total || 0); })[0];
      if (passing) return recordSummary(passing, "tryout Bank Best (rekap)");
      if (mine.length && !skbTryoutBest) {
        const best = mine.slice().sort(function (a, b) { return Number(b.total || 0) - Number(a.total || 0); })[0];
        if (best) skbTryoutBest = recordSummary(best, "tryout Bank Best (rekap)");
      }
    } catch (e) {}
    return null;
  }
  function canEnterSkb() {
    if (isAdmin()) return true;
    if (!skbTryoutPass) skbTryoutPass = checkLocalTryoutPass();
    if (skbTryoutPass) return true;
    const status = skbAccessStatus !== "unknown" ? skbAccessStatus : cachedAccessStatus();
    return status === "approved";
  }
  function gateStatusMessage(status) {
    if (status === "pending") return "⏳ Pengajuanmu sudah diterima dan sedang diperiksa Dek M. Arena SKB terbuka sesudah disetujui Dek M ya.";
    if (status === "rejected") return "Pengajuan akses SKB kamu belum disetujui Dek M. Periksa lagi bukti nilai SKD asli dari BKN dan nilai yang kamu isi, lalu kirim pengajuan baru bila ada perbaikan. Sambil menunggu, latihan di Arena SKD ya.";
    if (status === "approved") return "✅ Akses SKB kamu sudah disetujui Dek M. Selamat latihan Arena SKB!";
    return "";
  }
  function refreshSkbGate() {
    const gate = el("skbGateBox");
    const body = el("skbWorkspaceBody");
    const open = canEnterSkb();
    if (gate) gate.classList.toggle("hidden", open);
    if (body) body.classList.toggle("hidden", !open);
    const tryoutEl = el("skbTryoutStatusText");
    if (tryoutEl) {
      if (skbTryoutPass) {
        tryoutEl.textContent = "✅ Kamu lulus tryout SKD Bank Best (TWK " + skbTryoutPass.twk + " • TIU " + skbTryoutPass.tiu + " • TKP " + skbTryoutPass.tkp + " • Total " + skbTryoutPass.total + "). Arena SKB terbuka.";
      } else if (skbTryoutBest) {
        tryoutEl.textContent = "Hasil tryout terbaikmu: TWK " + skbTryoutBest.twk + " • TIU " + skbTryoutBest.tiu + " • TKP " + skbTryoutBest.tkp + " • Total " + skbTryoutBest.total + ". Belum memenuhi ambang batas, semangat latihan lagi ya.";
      } else {
        tryoutEl.textContent = "Belum ada hasil tryout Paket Lengkap yang memenuhi ambang batas untuk akunmu.";
      }
    }
    const statusEl = el("skbAccessStatusText");
    if (statusEl) {
      const status = skbAccessStatus !== "unknown" ? skbAccessStatus : cachedAccessStatus();
      const msg = gateStatusMessage(status);
      statusEl.textContent = msg;
      statusEl.className = "rounded-xl border p-3 font-bold " + (status === "approved"
        ? "bg-emerald-50 border-emerald-200 text-emerald-900"
        : status === "rejected"
          ? "bg-rose-50 border-rose-200 text-rose-900"
          : "bg-amber-50 border-amber-200 text-amber-950");
      statusEl.classList.toggle("hidden", !msg);
    }
    return open;
  }
  function endpoint() {
    return typeof GOOGLE_SCRIPT_URL !== "undefined" ? String(GOOGLE_SCRIPT_URL || "").trim() : "";
  }
  function msgTime(m, index) {
    const t = Date.parse(m && m.waktu || "");
    return Number.isFinite(t) ? t : index;
  }
  function deriveAccessStatus(messages, key) {
    let latest = null;
    (messages || []).forEach(function (m, index) {
      const from = String(m.pengirim_key || "").trim().replace(/\s+/g, "").toLowerCase();
      const to = String(m.penerima_key || "").trim().replace(/\s+/g, "").toLowerCase();
      const text = String(m.pesan || "");
      let status = "";
      if (from === key && to === "admin_dbest" && text.indexOf("[PENGAJUAN SKB]") !== -1) status = "pending";
      else if (from === "admin_dbest" && to === key && text.indexOf("[SKB-DISETUJUI]") !== -1) status = "approved";
      else if (from === "admin_dbest" && to === key && text.indexOf("[SKB-DITOLAK]") !== -1) status = "rejected";
      if (!status) return;
      const t = msgTime(m, index);
      if (!latest || t >= latest.t) latest = { status: status, t: t };
    });
    return latest ? latest.status : "none";
  }
  async function fetchSkbAccessStatus() {
    if (isAdmin()) { refreshSkbGate(); return "approved"; }
    if (!skbTryoutPass) skbTryoutPass = checkLocalTryoutPass();
    if (!skbTryoutPass) {
      const fromRekap = await checkRekapTryoutPass();
      if (fromRekap) skbTryoutPass = fromRekap;
    }
    if (skbTryoutPass) { refreshSkbGate(); return "approved"; }
    const key = myKey();
    const url = endpoint();
    if (!key || !url) { refreshSkbGate(); return skbAccessStatus; }
    try {
      const res = await fetch(url + "?mode=chat&user=" + encodeURIComponent(key) + "&t=" + Date.now());
      const json = await res.json();
      if (json && json.status === "sukses" && Array.isArray(json.chat)) {
        setAccessStatus(deriveAccessStatus(json.chat, key));
      }
    } catch (e) { refreshSkbGate(); }
    return skbAccessStatus;
  }
  function updateScoreTotal() {
    const twk = Number(el("skbScoreTwk")?.value || 0);
    const tiu = Number(el("skbScoreTiu")?.value || 0);
    const tkp = Number(el("skbScoreTkp")?.value || 0);
    const total = el("skbScoreTotal");
    if (total) total.value = String(twk + tiu + tkp);
    return { twk: twk, tiu: tiu, tkp: tkp, total: twk + tiu + tkp };
  }
  async function handleProofChange(event) {
    const file = event && event.target && event.target.files && event.target.files[0];
    const status = el("skbGateStatus");
    skbProofData = "";
    const preview = el("skbProofPreview");
    if (preview) preview.classList.add("hidden");
    if (!file) return;
    if (!/^image\/(jpeg|jpg|png|webp)$/i.test(file.type)) {
      if (status) { status.textContent = "Bukti harus gambar JPG, PNG, atau WEBP."; status.className = "font-bold text-rose-700"; status.classList.remove("hidden"); }
      return;
    }
    try {
      if (typeof compressChatImageFile_ !== "function") throw new Error("Kompres gambar tidak tersedia di browser ini.");
      const compressed = await compressChatImageFile_(file);
      skbProofData = compressed.dataUrl;
      if (preview) { preview.src = skbProofData; preview.classList.remove("hidden"); }
      if (status) { status.textContent = "Bukti siap dikirim (" + compressed.width + "×" + compressed.height + "px, sudah dikompres)."; status.className = "font-bold text-emerald-700"; status.classList.remove("hidden"); }
    } catch (err) {
      if (status) { status.textContent = err.message || "Gagal memproses gambar bukti."; status.className = "font-bold text-rose-700"; status.classList.remove("hidden"); }
    }
  }
  async function submitAccessRequest() {
    const status = el("skbGateStatus");
    const btn = el("skbSubmitAccessBtn");
    function fail(msg) {
      if (status) { status.textContent = msg; status.className = "font-bold text-rose-700"; status.classList.remove("hidden"); }
    }
    const user = participant();
    if (!user || isAdmin()) { fail("Login peserta dulu ya, lalu kirim pengajuan akses SKB."); return; }
    const scores = updateScoreTotal();
    if (!(scores.twk >= 0 && scores.twk <= 150 && scores.tiu >= 0 && scores.tiu <= 175 && scores.tkp >= 0 && scores.tkp <= 225) || scores.total <= 0) {
      fail("Isi nilai TWK (0–150), TIU (0–175), dan TKP (0–225) sesuai bukti nilai SKD BKN ya.");
      return;
    }
    if (!skbProofData) { fail("Unggah dulu bukti nilai SKD asli dari BKN (foto/screenshot)."); return; }
    const url = endpoint();
    if (!url) { fail("Backend Bank Best belum terhubung. Coba lagi nanti ya."); return; }
    if (btn) { btn.disabled = true; btn.textContent = "Mengirim pengajuan…"; }
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify({
          action: "send_chat",
          kategori_desk: "Pengajuan SKB - Menunggu Persetujuan Dek M",
          nama_pengirim: user.nama || user.username,
          pengirim_key: myKey(),
          nama_penerima: "Dek M",
          penerima_key: "admin_dbest",
          pesan: "[PENGAJUAN SKB] Mohon persetujuan Dek M untuk membuka Arena SKB.\n" +
            "Nama: " + (user.nama || "-") + "\nUsername: " + (user.username || myKey()) + "\n" +
            "Nilai SKD BKN: TWK " + scores.twk + " • TIU " + scores.tiu + " • TKP " + scores.tkp + " • Total " + scores.total + "\n" +
            "Bukti nilai SKD asli BKN terlampir pada gambar pengajuan ini.",
          gambar_data: skbProofData
        })
      });
      const json = await res.json();
      if (!json || json.status !== "sukses") throw new Error((json && json.pesan) || "Pengajuan gagal terkirim.");
      setAccessStatus("pending");
      if (status) { status.textContent = "✅ Pengajuan terkirim. Dek M memeriksa bukti dan nilaimu. Arena SKB terbuka sesudah disetujui Dek M."; status.className = "font-bold text-emerald-700"; status.classList.remove("hidden"); }
    } catch (err) {
      fail(err.message || "Pengajuan gagal terkirim. Periksa koneksi lalu coba lagi.");
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = "Kirim Pengajuan ke Dek M"; }
    }
  }

  // Request Soal SKB: peserta minta bidang/jabatan yang belum ada.
  // Masuk kanal chat Admin kategori "Request Soal SKB", antrean Admin
  // terpisah, tidak tampil ke peserta lain/publik.
  function openRequestForm() {
    if (typeof showScreen === "function") showScreen("request-skb");
    ["setupScreen", "examScreen", "resultScreen", "dashboardScreen", "profileScreen", "reviewSection", "skbDashboardScreen", "requestSkbScreen"].forEach(function (id) {
      const sec = el(id); if (sec) sec.classList.add("hidden");
    });
    const panel = el("chatPanel"); if (panel) panel.classList.add("hidden");
    const user = participant();
    const nameEl = el("skbRequestName"); if (nameEl) nameEl.value = user ? (user.nama || "") : "";
    const userEl = el("skbRequestUsername"); if (userEl) userEl.value = user ? (user.username || myKey()) : "";
    const sec = el("requestSkbScreen");
    if (sec) { sec.classList.remove("hidden"); sec.scrollIntoView({ behavior: "smooth", block: "start" }); }
    const field = el("skbRequestField"); if (field) setTimeout(function () { field.focus({ preventScroll: true }); }, 250);
  }
  async function submitQuestionRequest(event) {
    if (event) event.preventDefault();
    const status = el("skbRequestStatus");
    const btn = el("skbRequestSubmitBtn");
    function fail(msg) {
      if (status) { status.textContent = msg; status.className = "font-bold text-rose-700"; status.classList.remove("hidden"); }
    }
    const user = participant();
    if (!user) { fail("Login peserta dulu ya, lalu kirim request soal SKB."); return; }
    const field = String(el("skbRequestField")?.value || "").trim();
    const agency = String(el("skbRequestAgency")?.value || "").trim();
    const count = String(el("skbRequestCount")?.value || "100").trim();
    const note = String(el("skbRequestNote")?.value || "").trim();
    if (field.length < 3) { fail("Tulis bidang/jabatan soal SKB yang kamu minta ya."); return; }
    const url = endpoint();
    if (!url) { fail("Backend Bank Best belum terhubung. Coba lagi nanti ya."); return; }
    if (btn) { btn.disabled = true; btn.textContent = "Mengirim request…"; }
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify({
          action: "send_chat",
          kategori_desk: "Request Soal SKB",
          nama_pengirim: user.nama || user.username,
          pengirim_key: myKey(),
          nama_penerima: "Dek M",
          penerima_key: "admin_dbest",
          pesan: "[REQUEST SOAL SKB] Mohon ditambahkan soal SKB bidang/jabatan berikut.\n" +
            "Nama: " + (user.nama || "-") + "\nUsername: " + (user.username || myKey()) + "\n" +
            "Bidang/Jabatan: " + field + "\nInstansi Tujuan: " + (agency || "-") + "\n" +
            "Jumlah Soal Diharapkan: " + count + " soal\nCatatan: " + (note || "-"),
          gambar_data: ""
        })
      });
      const json = await res.json();
      if (!json || json.status !== "sukses") throw new Error((json && json.pesan) || "Request gagal terkirim.");
      if (status) {
        status.textContent = "✅ Request terkirim, terima kasih Kak. Dek M mencatat dan menyiapkan soal " + field + "; bila sudah ditambah ke Arena SKB, Dek M kabari lewat Tanya Dek M ya.";
        status.className = "font-bold text-emerald-700"; status.classList.remove("hidden");
      }
      ["skbRequestField", "skbRequestAgency", "skbRequestNote"].forEach(function (id) { const f = el(id); if (f) f.value = ""; });
    } catch (err) {
      fail(err.message || "Request gagal terkirim. Periksa koneksi lalu coba lagi.");
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = "Kirim Request ke Dek M"; }
    }
  }
  function parseQuestionRequest(m) {
    const text = String(m.pesan || "");
    const grab = function (re) { const hit = text.match(re); return hit ? hit[1].trim() : ""; };
    return {
      nama: grab(/Nama:\s*(.+)/) || m.nama_pengirim || "-",
      username: grab(/Username:\s*(.+)/) || m.pengirim_key || "-",
      bidang: grab(/Bidang\/Jabatan:\s*(.+)/) || "-",
      instansi: grab(/Instansi Tujuan:\s*(.+)/) || "-",
      jumlah: grab(/Jumlah Soal Diharapkan:\s*(.+)/) || "-",
      catatan: grab(/Catatan:\s*([\s\S]+)/) || "-",
      waktu: m.waktu || ""
    };
  }
  function renderRequestQueue(messages) {
    const wrap = el("skbRequestAdminQueueWrapper");
    const list = el("skbRequestAdminQueue");
    const summary = el("skbRequestAdminQueueSummary");
    if (!wrap || !list) return;
    if (!isAdmin()) { wrap.classList.add("hidden"); return; }
    wrap.classList.remove("hidden");
    const doneKeys = {};
    (messages || []).forEach(function (m) {
      const from = String(m.pengirim_key || "").trim().replace(/\s+/g, "").toLowerCase();
      const text = String(m.pesan || "");
      if (from === "admin_dbest" && text.indexOf("[REQUEST SOAL SKB - SELESAI]") !== -1) {
        const hit = text.match(/Request:\s*(.+)/);
        if (hit) doneKeys[hit[1].trim().toLowerCase()] = true;
      }
    });
    const items = (messages || []).map(function (m, index) { return { msg: m, t: msgTime(m, index) }; })
      .filter(function (item) {
        const from = String(item.msg.pengirim_key || "").trim().replace(/\s+/g, "").toLowerCase();
        const to = String(item.msg.penerima_key || "").trim().replace(/\s+/g, "").toLowerCase();
        const cat = String(item.msg.kategori_desk || "").trim().toLowerCase();
        return to === "admin_dbest" && from !== "admin_dbest" &&
          (cat.startsWith("request soal skb") || String(item.msg.pesan || "").indexOf("[REQUEST SOAL SKB]") !== -1);
      })
      .map(function (item) { item.data = parseQuestionRequest(item.msg); return item; })
      .sort(function (a, b) { return b.t - a.t; });
    const waiting = items.filter(function (i) { return !doneKeys[(i.data.username + "|" + i.data.bidang).toLowerCase()]; }).length;
    if (summary) summary.textContent = items.length + " request soal SKB • " + waiting + " menunggu disiapkan Dek M • terbaru paling atas";
    list.replaceChildren();
    if (!items.length) {
      const empty = document.createElement("div");
      empty.className = "bg-white border border-slate-200 rounded-lg p-3 text-slate-600 text-center";
      empty.textContent = "Belum ada request soal SKB dari peserta.";
      list.appendChild(empty);
      return;
    }
    items.forEach(function (item) {
      const done = Boolean(doneKeys[(item.data.username + "|" + item.data.bidang).toLowerCase()]);
      const card = document.createElement("div");
      card.className = "bg-white border " + (done ? "border-slate-300" : "border-2 border-[#d4af37]") + " rounded-lg p-3 space-y-1.5 select-text";
      card.innerHTML =
        '<div class="flex flex-wrap items-center justify-between gap-2"><strong class="text-slate-900">📝 ' + esc(item.data.bidang) + '</strong>' +
        '<span class="text-[10px] font-extrabold px-2 py-0.5 rounded-full ' + (done ? "bg-emerald-100 text-emerald-900" : "bg-amber-100 text-amber-900") + '">' + (done ? "✅ Soal sudah ditambah" : "⏳ Menunggu disiapkan Dek M") + "</span></div>" +
        '<div class="font-semibold text-slate-700">' + esc(item.data.nama) + " (@" + esc(item.data.username) + ") • " + esc(item.data.instansi) + " • minta " + esc(item.data.jumlah) + "</div>" +
        '<div class="text-slate-600">Catatan: ' + esc(item.data.catatan) + "</div>" +
        '<div class="text-[11px] text-slate-500">' + esc(item.data.waktu) + "</div>";
      list.appendChild(card);
    });
  }
  function parsePengajuan(m) {
    const text = String(m.pesan || "");
    const grab = function (re) { const hit = text.match(re); return hit ? hit[1].trim() : ""; };
    return {
      nama: grab(/Nama:\s*(.+)/) || m.nama_pengirim || "-",
      username: grab(/Username:\s*(.+)/) || m.pengirim_key || "-",
      nilai: grab(/Nilai SKD BKN:\s*(.+)/) || "-",
      waktu: m.waktu || "",
      gambar: /^data:image\/(jpeg|jpg|png|webp);base64,/i.test(String(m.gambar_data || "")) ? m.gambar_data : ""
    };
  }
  async function decideAccess(participantKey, participantName, approved) {
    const url = endpoint();
    if (!url || !isAdmin()) return;
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({
        action: "send_chat",
        kategori_desk: "Pengajuan SKB - Keputusan Dek M",
        nama_pengirim: "Dek M",
        pengirim_key: "admin_dbest",
        nama_penerima: participantName || participantKey,
        penerima_key: participantKey,
        pesan: approved
          ? "[SKB-DISETUJUI] Selamat Kak, pengajuan Arena SKB Kakak sudah disetujui Dek M. Silakan buka Arena SKB dan mulai latihan SKB ya. Semangat!"
          : "[SKB-DITOLAK] Mohon maaf Kak, pengajuan Arena SKB Kakak belum disetujui Dek M. Periksa lagi bukti nilai SKD asli dari BKN dan nilai yang Kakak isi, lalu kirim pengajuan baru bila ada perbaikan ya.",
        gambar_data: ""
      })
    });
    const json = await res.json();
    if (!json || json.status !== "sukses") throw new Error((json && json.pesan) || "Keputusan gagal terkirim.");
    await loadAdminQueue();
  }
  async function loadAdminQueue() {
    const wrap = el("skbAdminQueueWrapper");
    const list = el("skbAdminQueue");
    const summary = el("skbAdminQueueSummary");
    if (!wrap || !list) return;
    if (!isAdmin()) { wrap.classList.add("hidden"); return; }
    wrap.classList.remove("hidden");
    const url = endpoint();
    if (!url) { if (summary) summary.textContent = "Backend belum terhubung."; return; }
    try {
      const res = await fetch(url + "?mode=chat&user=admin_dbest&t=" + Date.now());
      const json = await res.json();
      const messages = json && Array.isArray(json.chat) ? json.chat : [];
      renderRequestQueue(messages);
      const latestByUser = {};
      messages.forEach(function (m, index) {
        const from = String(m.pengirim_key || "").trim().replace(/\s+/g, "").toLowerCase();
        const to = String(m.penerima_key || "").trim().replace(/\s+/g, "").toLowerCase();
        const text = String(m.pesan || "");
        if (to === "admin_dbest" && from !== "admin_dbest" && text.indexOf("[PENGAJUAN SKB]") !== -1) {
          const t = msgTime(m, index);
          if (!latestByUser[from] || t >= latestByUser[from].t) latestByUser[from] = { msg: m, t: t, key: from };
        }
      });
      const items = Object.values(latestByUser).map(function (item) {
        item.status = deriveAccessStatus(messages, item.key);
        item.data = parsePengajuan(item.msg);
        return item;
      }).sort(function (a, b) { return b.t - a.t; });
      const pending = items.filter(function (i) { return i.status === "pending"; }).length;
      if (summary) summary.textContent = items.length + " pengajuan SKB • " + pending + " menunggu pemeriksaan Dek M • terbaru paling atas";
      list.replaceChildren();
      if (!items.length) {
        const empty = document.createElement("div");
        empty.className = "bg-white border border-slate-200 rounded-lg p-3 text-slate-600 text-center";
        empty.textContent = "Belum ada pengajuan akses SKB dari peserta.";
        list.appendChild(empty);
        return;
      }
      items.forEach(function (item) {
        const card = document.createElement("div");
        card.className = "bg-white border " + (item.status === "pending" ? "border-2 border-[#d4af37]" : "border-slate-300") + " rounded-lg p-3 space-y-2 select-text";
        const badge = item.status === "approved" ? "✅ Disetujui Dek M" : item.status === "rejected" ? "❌ Belum disetujui" : "⏳ Menunggu pemeriksaan Dek M";
        card.innerHTML =
          '<div class="flex flex-wrap items-center justify-between gap-2"><strong class="text-slate-900">' + esc(item.data.nama) + " (@" + esc(item.data.username) + ')</strong>' +
          '<span class="text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-amber-100 text-amber-900">' + badge + "</span></div>" +
          '<div class="font-semibold text-slate-700">Nilai SKD BKN: ' + esc(item.data.nilai) + "</div>" +
          '<div class="text-[11px] text-slate-500">' + esc(item.data.waktu) + "</div>" +
          (item.data.gambar ? '<img src="' + item.data.gambar + '" alt="Bukti nilai SKD ' + esc(item.data.nama) + '" class="max-h-80 w-auto rounded-xl border border-slate-300" />' : '<div class="font-bold text-rose-700">Bukti gambar tidak terlampir.</div>');
        const row = document.createElement("div");
        row.className = "flex flex-wrap gap-2";
        const yesBtn = document.createElement("button");
        yesBtn.type = "button";
        yesBtn.className = "px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold transition";
        yesBtn.textContent = "✅ Yes — Buka SKB";
        yesBtn.onclick = async function () { yesBtn.disabled = true; try { await decideAccess(item.key, item.data.nama, true); } catch (e) { alert(e.message); yesBtn.disabled = false; } };
        const noBtn = document.createElement("button");
        noBtn.type = "button";
        noBtn.className = "px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-extrabold transition";
        noBtn.textContent = "❌ No — Tetap Terkunci";
        noBtn.onclick = async function () { noBtn.disabled = true; try { await decideAccess(item.key, item.data.nama, false); } catch (e) { alert(e.message); noBtn.disabled = false; } };
        row.append(yesBtn, noBtn);
        card.appendChild(row);
        list.appendChild(card);
      });
    } catch (e) {
      if (summary) summary.textContent = "Gagal memuat pengajuan SKB. Tekan Muat Ulang Pengajuan.";
    }
  }
  function el(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function fields() { return Object.keys(BANK).filter(function (k) { return Array.isArray(BANK[k]) && BANK[k].length; }); }
  // Aturan SKB CAT CPNS 2026 (KepmenPANRB 674/2026):
  // jabatan dominan perhitungan 80 soal, tidak dominan perhitungan 100 soal,
  // 90 menit (120 menit disabilitas sensorik netra kebutuhan khusus),
  // benar 5, salah/kosong 0, nilai maksimal 400/500.
  const CALCULATION_FIELDS = { KEUANGAN: true, STATISTIK: true };
  function skbRule(key) {
    const calc = Boolean(CALCULATION_FIELDS[key]);
    const questions = calc ? 80 : 100;
    return { calculation: calc, questions: questions, minutes: 90, specialMinutes: 120, maxScore: questions * 5 };
  }
  function sessionPlan(key, mode) {
    const count = (BANK[key] || []).length;
    const rule = skbRule(key);
    if (mode === "latihan") return { used: Math.min(10, count), minutes: 15, maxScore: Math.min(10, count) * 5, rule: rule };
    const special = Boolean(el("skbSpecialDuration") && el("skbSpecialDuration").checked);
    return { used: Math.min(rule.questions, count), minutes: special ? rule.specialMinutes : rule.minutes, maxScore: Math.min(rule.questions, count) * 5, rule: rule, special: special };
  }
  function totalQuestions() { return fields().reduce(function (n, k) { return n + BANK[k].length; }, 0); }

  function syncTrackOptions() {
    const sel = el("skbTrackSelect");
    if (!sel) return;
    const current = sel.value;
    sel.replaceChildren();
    fields().forEach(function (key) {
      const opt = document.createElement("option");
      opt.value = key;
      opt.textContent = (LABELS[key] || key) + " (" + BANK[key].length + " soal)";
      sel.appendChild(opt);
    });
    if (fields().includes(current)) sel.value = current;
    updateSetupInfo();
  }
  function updateSetupInfo() {
    const sel = el("skbTrackSelect");
    const mode = el("skbModeSelect") ? el("skbModeSelect").value : "tryout";
    const key = sel ? sel.value : fields()[0];
    const count = (BANK[key] || []).length;
    const plan = sessionPlan(key, mode);
    const info = el("skbSetupInfo");
    if (info) info.textContent = mode === "latihan"
      ? (LABELS[key] || key) + ": bank " + count + " soal • Latihan singkat " + plan.used + " soal acak • " + plan.minutes + " menit • benar 5, salah/kosong 0 • nilai maksimal " + plan.maxScore + " • pembahasan langsung"
      : (LABELS[key] || key) + " (" + (plan.rule.calculation ? "jabatan dominan perhitungan" : "jabatan tidak dominan perhitungan") + "): bank " + count + " soal • Tryout " + plan.used + " soal acak dari bank • " + plan.minutes + " menit" + (plan.special ? " (durasi khusus)" : "") + " • benar 5, salah/kosong 0 • nilai maksimal " + plan.maxScore + " • pembahasan sesudah selesai";
    const label = el("skbActiveTrackLabel");
    if (label) label.textContent = LABELS[key] || key;
    const countEl = el("skbQuestionCountIndicator");
    if (countEl) countEl.textContent = "Bank Soal SKB: " + totalQuestions() + " soal • " + fields().length + " bidang";
  }
  function shuffle(list) {
    const a = list.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }
  function stopTimer() { if (timerId) { clearInterval(timerId); timerId = null; } }
  function fmtTime(sec) {
    sec = Math.max(0, sec);
    return String(Math.floor(sec / 60)).padStart(2, "0") + ":" + String(sec % 60).padStart(2, "0");
  }
  function renderTimer() {
    const t = el("skbTimerText");
    if (t && session) t.textContent = fmtTime(session.remainingSec);
  }
  function startTimer() {
    stopTimer();
    renderTimer();
    timerId = setInterval(function () {
      if (!session || session.finished) { stopTimer(); return; }
      session.remainingSec -= 1;
      renderTimer();
      if (session.remainingSec <= 0) finish(true);
    }, 1000);
  }

  function start() {
    if (!canEnterSkb()) {
      refreshSkbGate();
      alert("Arena SKB terbuka bila kamu lulus tryout SKD Paket Lengkap di Bank Best (TWK \u2265 65, TIU \u2265 80, TKP \u2265 166), atau bukti nilai SKD BKN kamu disetujui Dek M.");
      const gate = el("skbGateBox");
      if (gate) gate.scrollIntoView({ behavior: "smooth", block: "start" });
      return;
    }
    syncTrackOptions();
    const key = el("skbTrackSelect").value;
    const mode = el("skbModeSelect").value;
    const pool = shuffle(BANK[key] || []);
    const plan = sessionPlan(key, mode);
    session = {
      field: key, mode: mode, questions: pool.slice(0, plan.used),
      answers: {}, doubtful: {}, index: 0, finished: false,
      remainingSec: plan.minutes * 60, maxScore: plan.maxScore,
      startedAt: Date.now()
    };
    el("skbSetupBox").classList.add("hidden");
    el("skbResultBox").classList.add("hidden");
    el("skbExamBox").classList.remove("hidden");
    renderQuestion();
    startTimer();
    el("skbExamBox").scrollIntoView({ behavior: "smooth", block: "start" });
  }
  function renderNav() {
    const nav = el("skbNavGrid");
    if (!nav || !session) return;
    nav.replaceChildren();
    session.questions.forEach(function (q, i) {
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = String(i + 1);
      let cls = "w-9 h-9 rounded-lg text-xs font-extrabold border transition ";
      if (i === session.index) cls += "bg-[#6d1220] text-white border-[#d4af37]";
      else if (session.doubtful[q.id]) cls += "bg-amber-300 text-amber-950 border-amber-500";
      else if (session.answers[q.id]) cls += "bg-emerald-600 text-white border-emerald-700";
      else cls += "bg-white text-slate-700 border-slate-300 hover:bg-amber-50";
      b.className = cls;
      b.onclick = function () { session.index = i; renderQuestion(); };
      nav.appendChild(b);
    });
    const answered = Object.keys(session.answers).length;
    const prog = el("skbProgressText");
    if (prog) prog.textContent = "Terjawab " + answered + " dari " + session.questions.length + " soal";
  }
  function renderQuestion() {
    if (!session) return;
    const q = session.questions[session.index];
    el("skbQuestionMeta").textContent = (session.mode === "latihan" ? "Latihan SKB" : "Tryout SKB") + " • " + (LABELS[session.field] || session.field) + " • Soal " + (session.index + 1) + " dari " + session.questions.length;
    el("skbQuestionText").textContent = q.question;
    const wrap = el("skbOptionsWrap");
    wrap.replaceChildren();
    ["A", "B", "C", "D", "E"].forEach(function (letter) {
      if (!q.options[letter]) return;
      const picked = session.answers[q.id] === letter;
      const b = document.createElement("button");
      b.type = "button";
      b.className = picked
        ? "w-full text-left px-4 py-3 rounded-xl bg-[#6d1220] text-white border-2 border-[#d4af37] text-sm font-semibold transition"
        : "w-full text-left px-4 py-3 rounded-xl bg-white hover:bg-amber-50 text-slate-800 border border-slate-300 text-sm transition";
      b.textContent = letter + ". " + q.options[letter];
      b.onclick = function () { session.answers[q.id] = letter; renderQuestion(); };
      wrap.appendChild(b);
    });
    const doubt = el("skbDoubtBtn");
    if (doubt) doubt.textContent = session.doubtful[q.id] ? "★ Ragu-ragu (aktif)" : "☆ Tandai Ragu-ragu";
    const exp = el("skbInlineExplanation");
    if (exp) {
      if (session.mode === "latihan" && session.answers[q.id]) {
        const ok = session.answers[q.id] === q.answer;
        exp.className = "rounded-xl border p-3 text-xs " + (ok ? "bg-emerald-50 border-emerald-200 text-emerald-950" : "bg-rose-50 border-rose-200 text-rose-950");
        exp.innerHTML = "<strong>" + (ok ? "Benar." : "Belum tepat. Kunci: " + esc(q.answer) + ".") + "</strong> " + esc(q.explanation);
        exp.classList.remove("hidden");
      } else exp.classList.add("hidden");
    }
    el("skbPrevBtn").disabled = session.index === 0;
    el("skbNextBtn").textContent = session.index === session.questions.length - 1 ? "Soal Terakhir" : "Berikutnya →";
    renderNav();
    renderTimer();
  }
  function move(delta) {
    if (!session) return;
    session.index = Math.min(session.questions.length - 1, Math.max(0, session.index + delta));
    renderQuestion();
  }
  function toggleDoubt() {
    if (!session) return;
    const q = session.questions[session.index];
    session.doubtful[q.id] = !session.doubtful[q.id];
    renderQuestion();
  }
  function historyKey() {
    if (isAdmin()) return "bankdbest_skb_history_admin_v1";
    const user = participant();
    const name = user ? String(user.username || user.nama || "").trim().toLowerCase() : "peserta";
    return "bankdbest_skb_history_v1_" + name;
  }
  function loadHistory() {
    try { return JSON.parse(localStorage.getItem(historyKey()) || "[]"); } catch (e) { return []; }
  }
  function renderHistory() {
    const box = el("skbHistoryList");
    if (!box) return;
    const list = loadHistory();
    if (!list.length) { box.innerHTML = '<div class="text-slate-500">Belum ada riwayat Arena SKB.</div>'; return; }
    box.innerHTML = list.slice(0, 10).map(function (h) {
      return '<div class="flex flex-wrap justify-between gap-2 border-b border-slate-100 py-2"><span>' + esc(h.waktu) + " • " + esc(h.bidang) + " • " + esc(h.mode) + '</span><strong class="text-[#6d1220]">' + esc(h.skor) + (h.maks ? "/" + esc(h.maks) : "") + " (" + esc(h.benar) + "/" + esc(h.total) + " benar)</strong></div>";
    }).join("");
    const latest = el("skbLatestScoreBadge");
    if (latest && list[0]) latest.textContent = list[0].skor + (list[0].maks ? "/" + list[0].maks : "") + " (" + list[0].benar + "/" + list[0].total + " benar)";
  }
  function finish(auto) {
    if (!session || session.finished) return;
    if (!auto && !confirm("Selesai dan hitung skor Arena SKB sekarang?")) return;
    session.finished = true;
    stopTimer();
    let benar = 0, salah = 0, kosong = 0;
    session.questions.forEach(function (q) {
      if (!session.answers[q.id]) kosong++;
      else if (session.answers[q.id] === q.answer) benar++;
      else salah++;
    });
    const skor = benar * 5;
    const maks = session.questions.length * 5;
    const waktu = new Date().toLocaleString("id-ID", { dateStyle: "medium", timeStyle: "short" });
    const hist = loadHistory();
    hist.unshift({ waktu: waktu, bidang: LABELS[session.field] || session.field, mode: session.mode === "latihan" ? "Latihan" : "Tryout", skor: skor, maks: maks, benar: benar, salah: salah, kosong: kosong, total: session.questions.length });
    try { localStorage.setItem(historyKey(), JSON.stringify(hist.slice(0, 30))); } catch (e) {}
    el("skbExamBox").classList.add("hidden");
    el("skbSetupBox").classList.remove("hidden");
    const result = el("skbResultBox");
    result.classList.remove("hidden");
    el("skbResultSummary").innerHTML =
      '<div class="text-3xl font-black text-[#6d1220]">' + skor + '<span class="text-base text-slate-500">/' + maks + '</span></div>' +
      '<div class="text-xs font-bold text-slate-700 mt-1">Benar ' + benar + " × 5 • Salah " + salah + " × 0 • Kosong " + kosong + " × 0 • " + session.questions.length + " soal • " + esc(LABELS[session.field] || session.field) + (auto ? " • waktu habis" : "") + "</div>";
    el("skbReviewList").innerHTML = session.questions.map(function (q, i) {
      const picked = session.answers[q.id] || "Kosong";
      const ok = picked === q.answer;
      return '<div class="rounded-xl border p-3 text-xs ' + (ok ? "bg-emerald-50 border-emerald-200" : "bg-amber-50 border-amber-200") + '">' +
        '<div class="font-extrabold text-slate-900">' + (i + 1) + ". " + esc(q.question) + "</div>" +
        '<div class="mt-1">Jawaban: <strong>' + esc(picked) + "</strong> • Kunci: <strong>" + esc(q.answer) + ". " + esc(q.options[q.answer]) + "</strong></div>" +
        '<div class="mt-1 text-slate-700">' + esc(q.explanation) + "</div></div>";
    }).join("");
    const calc = el("skbCalcSkbInput");
    if (calc) { calc.value = String(session.questions.length ? Math.round((benar / session.questions.length) * 1000) / 10 : 0); calculate(); }
    const scoreText = el("skbPracticeScoreText");
    if (scoreText) scoreText.textContent = "Skor SKB: " + skor + "/" + maks + " (" + benar + "/" + session.questions.length + " benar)";
    renderHistory();
    result.scrollIntoView({ behavior: "smooth", block: "start" });
  }
  function calculate() {
    const skd = Math.max(0, Math.min(550, Number(el("skbCalcSkdInput")?.value || 0)));
    const skb = Math.max(0, Math.min(100, Number(el("skbCalcSkbInput")?.value || 0)));
    const wSkd = Number(el("skbWeightSkdSelect")?.value || 40);
    const wSkb = Number(el("skbWeightSkbSelect")?.value || 60);
    const norm = (skd / 550) * 100;
    const totalW = wSkd + wSkb;
    const finalScore = totalW > 0 ? ((norm * wSkd) + (skb * wSkb)) / totalW : 0;
    if (el("skbFinalScoreHighlight")) el("skbFinalScoreHighlight").textContent = finalScore.toFixed(2);
    if (el("skbCompositeResultBox")) el("skbCompositeResultBox").innerHTML =
      "Skor SKD ternormalisasi: <strong>" + norm.toFixed(2) + "</strong>/100 • Nilai SKB: <strong>" + skb.toFixed(2) +
      "</strong>/100 • Estimasi nilai akhir (" + wSkd + "% SKD + " + wSkb + '% SKB): <span class="text-[#6d1220] font-extrabold text-sm">' + finalScore.toFixed(2) + "</span>";
  }
  function openPreview() {
    if (typeof showScreen === "function") showScreen("skb");
    ["setupScreen", "examScreen", "resultScreen", "dashboardScreen", "profileScreen", "reviewSection"].forEach(function (id) {
      const s = el(id); if (s) s.classList.add("hidden");
    });
    const panel = el("chatPanel"); if (panel) panel.classList.add("hidden");
    const sec = el("skbDashboardScreen");
    if (sec) { sec.classList.remove("hidden"); sec.scrollIntoView({ behavior: "smooth", block: "start" }); }
    refreshSkbGate();
    if (isAdmin()) loadAdminQueue(); else fetchSkbAccessStatus();
    syncTrackOptions();
    calculate();
    renderHistory();
  }
  function refreshAdminButton() {
    const admin = isAdmin();
    const btn = el("skbAdminPreviewBtn");
    if (btn) btn.classList.toggle("hidden", !admin);
    const headerBtn = el("skbHeaderBtn");
    if (headerBtn) {
      headerBtn.textContent = "🎯 Arena SKB • Resmi Dibuka";
      headerBtn.classList.add("border", "border-[#d4af37]", "font-extrabold");
    }
    refreshSkbGate();
  }

  window.openSkbAdminPreview = openPreview;
  window.openSkbFromHeader = openPreview;
  window.submitSkbAccessRequest = submitAccessRequest;
  window.handleSkbProofChange = handleProofChange;
  window.updateSkbScoreTotal = updateScoreTotal;
  window.loadSkbAdminQueue = loadAdminQueue;
  window.openSkbQuestionRequest = openRequestForm;
  window.submitSkbQuestionRequest = submitQuestionRequest;
  window.fetchSkbAccessStatus = fetchSkbAccessStatus;
  window.refreshSkbGate = refreshSkbGate;
  window.startSkbExam = start;
  window.skbPrevQuestion = function () { move(-1); };
  window.skbNextQuestion = function () { move(1); };
  window.skbToggleDoubt = toggleDoubt;
  window.finishSkbExam = function () { finish(false); };
  window.calculateSkbCompositeScore = calculate;
  window.renderSkbPracticeQuestions = updateSetupInfo;
  window.submitSkbPractice = function () { finish(false); };
  window.refreshSkbAdminPreviewButton = refreshAdminButton;
  window.SKB_QUESTION_BANK = BANK;

  document.addEventListener("DOMContentLoaded", function () {
    syncTrackOptions();
    renderHistory();
    refreshAdminButton();
    refreshSkbGate();
    if (isAdmin()) loadAdminQueue(); else if (participant()) fetchSkbAccessStatus();
    setInterval(refreshAdminButton, 1000);
    const sel = el("skbTrackSelect");
    if (sel) sel.addEventListener("change", updateSetupInfo);
    const mode = el("skbModeSelect");
    if (mode) mode.addEventListener("change", updateSetupInfo);
    const special = el("skbSpecialDuration");
    if (special) special.addEventListener("change", updateSetupInfo);
  });
})();
