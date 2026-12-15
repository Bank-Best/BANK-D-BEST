/* Test SKB Bank-Dbest — model CAT seperti SKD.
   PENTING: SKB masih Coming Soon untuk peserta. Modul ini hanya pratinjau
   Admin Dek M sesudah login admin (klik avatar + login admin Bang Best),
   sampai Bang Best mengizinkan dibuka untuk peserta. */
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
      const participantRaw = localStorage.getItem("cat_skd_logged_user_v1");
      const participant = participantRaw ? JSON.parse(participantRaw) : null;
      if (participant && participant.nama && String(participant.username || "").trim().toLowerCase() === "admin_dbest") return true;
      const raw = localStorage.getItem("dbest_desk_admin_session_v1") || sessionStorage.getItem("dbest_desk_admin_session_v1");
      const parsed = raw ? JSON.parse(raw) : null;
      return Boolean(parsed && parsed.loggedIn === true && parsed.username === "admin_dbest" && !parsed.viaParticipantLogin);
    } catch (e) { return false; }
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
  const CALCULATION_FIELDS = { KEUANGAN: true };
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
    if (!isAdmin()) { alert("Arena SKB masih Coming Soon untuk peserta. Pratinjau ini hanya untuk Admin Dek M sesudah login admin."); return; }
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
  function historyKey() { return "bankdbest_skb_history_admin_v1"; }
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
    if (!isAdmin()) {
      try { sessionStorage.setItem("bankbest_pending_admin_target", "skb"); } catch (e) {}
      if (window.location.hash.toLowerCase() !== "#skb-admin") window.location.hash = "skb-admin";
      else if (typeof openBankBestDeepLink_ === "function") openBankBestDeepLink_("skb-admin");
      return;
    }
    if (typeof showScreen === "function") showScreen("skb");
    ["setupScreen", "examScreen", "resultScreen", "dashboardScreen", "profileScreen", "reviewSection"].forEach(function (id) {
      const s = el(id); if (s) s.classList.add("hidden");
    });
    const panel = el("chatPanel"); if (panel) panel.classList.add("hidden");
    const sec = el("skbDashboardScreen");
    if (sec) { sec.classList.remove("hidden"); sec.scrollIntoView({ behavior: "smooth", block: "start" }); }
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
      headerBtn.textContent = admin ? "🎯 Arena SKB (Pratinjau Admin)" : "Arena SKB • Coming Soon";
      headerBtn.classList.toggle("border", admin);
      headerBtn.classList.toggle("border-[#d4af37]", admin);
      headerBtn.classList.toggle("font-extrabold", admin);
    }
  }

  window.openSkbAdminPreview = openPreview;
  window.openSkbFromHeader = openPreview;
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
    setInterval(refreshAdminButton, 1000);
    const sel = el("skbTrackSelect");
    if (sel) sel.addEventListener("change", updateSetupInfo);
    const mode = el("skbModeSelect");
    if (mode) mode.addEventListener("change", updateSetupInfo);
    const special = el("skbSpecialDuration");
    if (special) special.addEventListener("change", updateSetupInfo);
  });
})();
