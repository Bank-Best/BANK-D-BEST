let examQuestions = [];
let examActiveFilter = "ALL";
const examSessionStorageKey =
  typeof SESSION_STORAGE_KEY !== "undefined" ? SESSION_STORAGE_KEY : "cat_skd_active_session_v1";

function ensureQuestionBankReady_() {
  if (typeof questionBank !== "undefined" && Array.isArray(questionBank) && questionBank.length > 0) {
    return questionBank;
  }
  if (typeof buildDefaultQuestionBank === "function") {
    const built = buildDefaultQuestionBank();
    if (typeof questionBank !== "undefined") {
      questionBank = built;
    }
    return built;
  }
  return [];
}

function getQuestionScoreForAnswer(question, ansIndex) {
  if (!question || ansIndex === null || ansIndex === undefined || ansIndex < 0) return 0;
  const sub = String(question.subtest || "").toUpperCase();
  if (sub === "TKP") {
    const scores = Array.isArray(question.scores) ? question.scores : [1, 2, 3, 4, 5];
    return Number(scores[ansIndex] || 0);
  }
  return Number(ansIndex) === Number(question.answer) ? 5 : 0;
}

function formatSecondsToClock(sec) {
  const safe = Math.max(0, Math.floor(Number(sec || 0)));
  const mins = Math.floor(safe / 60);
  const rem = safe % 60;
  return `${String(mins).padStart(2, "0")}:${String(rem).padStart(2, "0")}`;
}

function recordCurrentQuestionDuration() {
  if (!isExamActive || !currentQuestionEnteredAt) return;
  if (!Array.isArray(questionDurations) || typeof currentIndex !== "number") return;
  const elapsedSec = Math.max(0, (Date.now() - currentQuestionEnteredAt) / 1000);
  questionDurations[currentIndex] = Number(questionDurations[currentIndex] || 0) + elapsedSec;
  currentQuestionEnteredAt = Date.now();
}

function saveExamSessionState() {
  if (!isExamActive) return;
  recordCurrentQuestionDuration();
  try {
    const state = {
      examQuestions,
      userAnswers,
      doubtFlags,
      questionDurations,
      currentIndex,
      examActiveFilter,
      remainingSeconds,
      examEndTime,
      participantName,
      participantEducation,
      appliedFormation,
      appliedInstitution,
      examModeLabel,
      examStartedAt,
      username: (typeof loggedUser !== "undefined" && loggedUser) ? (loggedUser.username || "") : "",
      tryoutEventId: String(examModeLabel || "").indexOf("Tryout Akbar SKD") === 0 &&
        typeof TRYOUT_AKBAR_CONFIG !== "undefined" ? TRYOUT_AKBAR_CONFIG.eventId : ""
    };
    localStorage.setItem(examSessionStorageKey, JSON.stringify(state));
    if (state.tryoutEventId && state.username && typeof tryoutAkbarSessionKey_ === "function") {
      localStorage.setItem(tryoutAkbarSessionKey_(state.username), JSON.stringify(state));
    }
  } catch (err) {
    console.warn("Gagal menyimpan sesi ujian lokal:", err);
  }
}

function clearExamSessionState() {
  try {
    localStorage.removeItem(examSessionStorageKey);
    if (typeof loggedUser !== "undefined" && loggedUser && loggedUser.username &&
        typeof tryoutAkbarSessionKey_ === "function" &&
        String(typeof examModeLabel !== "undefined" ? examModeLabel : "").indexOf("Tryout Akbar SKD") === 0) {
      localStorage.removeItem(tryoutAkbarSessionKey_(loggedUser.username));
    }
  } catch (err) {}
}

function resumeTryoutAkbarSession_(saved) {
  if (!saved || !Array.isArray(saved.examQuestions) || saved.examQuestions.length !== 110) return false;
  examQuestions = saved.examQuestions;
  userAnswers = Array.isArray(saved.userAnswers) ? saved.userAnswers : new Array(examQuestions.length).fill(null);
  doubtFlags = Array.isArray(saved.doubtFlags) ? saved.doubtFlags : new Array(examQuestions.length).fill(false);
  questionDurations = Array.isArray(saved.questionDurations) ? saved.questionDurations : new Array(examQuestions.length).fill(0);
  currentIndex = Number(saved.currentIndex || 0);
  examActiveFilter = saved.examActiveFilter || "ALL";
  examEndTime = Number(saved.examEndTime || 0);
  remainingSeconds = Math.max(0, Math.round((examEndTime - Date.now()) / 1000));
  participantName = saved.participantName || loggedUser?.nama || "Peserta";
  participantEducation = saved.participantEducation || loggedUser?.pendidikan || "-";
  appliedFormation = saved.appliedFormation || "-";
  appliedInstitution = saved.appliedInstitution || "-";
  examModeLabel = saved.examModeLabel || "Tryout Akbar SKD • Paket Khusus (100 Menit)";
  examStartedAt = Number(saved.examStartedAt || Date.now());
  isExamActive = true;
  const hpName = document.getElementById("headerParticipantName");
  const hpMode = document.getElementById("headerExamMode");
  if (hpName) hpName.textContent = participantName;
  if (hpMode) hpMode.textContent = examModeLabel;
  document.body.classList.add("exam-mode-active");
  if (typeof closeChatPanel === "function") closeChatPanel();
  showScreen("exam");
  renderExamQuestion();
  startTimerLoop();
  saveExamSessionState();
  return true;
}

// Kategori resmi SKD 2026 (KepmenPANRB 674/2026). Soal lama berlabel
// "Latihan Tambahan" tetap ada di bank/review, tetapi tidak masuk tryout.
const SKD_2026_OFFICIAL_CATEGORIES = {
  TWK: new Set([
    "Nasionalisme",
    "Integritas",
    "Bela Negara",
    "Empat Konsensus Kebangsaan",
    "Bahasa Indonesia"
  ]),
  TIU: new Set([
    "Verbal - Silogisme",
    "Verbal - Penalaran Induktif",
    "Verbal - Analitis",
    "Numerik - Berhitung",
    "Numerik - Deret Angka",
    "Numerik - Perbandingan Kuantitatif",
    "Numerik - Soal Cerita",
    "Figural - Serial",
    "Figural - Analogi",
    "Figural - Penalaran Matriks"
  ]),
  TKP: new Set([
    "Pelayanan Publik",
    "Jejaring Kerja",
    "Sosial Budaya",
    "Adaptasi TIK",
    "Profesionalisme",
    "Anti Radikalisme"
  ])
};

function canonicalSkd2026Category_(subName, category) {
  const cat = String(category || "").trim();
  const aliases = {
    "Pilar Negara": "Empat Konsensus Kebangsaan",
    "Bahasa Negara": "Bahasa Indonesia",
    "Teknologi Informasi & Komunikasi": "Adaptasi TIK"
  };
  if (aliases[cat]) return aliases[cat];
  if (subName === "TIU" && cat.startsWith("Figural -") &&
      !SKD_2026_OFFICIAL_CATEGORIES.TIU.has(cat) &&
      !cat.includes("Ketidaksamaan")) {
    return cat.includes("Analogi") ? "Figural - Analogi" : "Figural - Serial";
  }
  return cat;
}

function buildExamQuestionSet(focusMode, orderMode) {
  const source = ensureQuestionBankReady_();
  const focusUpper = String(focusMode || "ALL").toUpperCase();

  // Kuota standar per subtes (total 110 soal: 30 TWK, 35 TIU, 45 TKP)
  const quotaBySubtest = {
    TWK: 30,
    TIU: 35,
    TKP: 45
  };

  const pickFromSubtest = (subName, maxCount) => {
    const official = SKD_2026_OFFICIAL_CATEGORIES[subName];
    const pool = source
      .filter(q => String(q.subtest || "").trim().toUpperCase() === subName)
      .filter(q => !official || official.has(canonicalSkd2026Category_(subName, q.category)))
      .map(q => ({ ...q, options: Array.isArray(q.options) ? [...q.options] : [] }));

    // Selalu acak dari bank soal (misalnya 739 soal) agar variasi soal berganti tiap sesi
    const randomized = shuffleArray(pool);
    const sliced = typeof maxCount === "number" && maxCount > 0
      ? randomized.slice(0, maxCount)
      : randomized;

    return orderMode === "standard" ? sliced : shuffleArray(sliced);
  };

  if (focusUpper === "TWK" || focusUpper === "TIU" || focusUpper === "TKP") {
    return pickFromSubtest(focusUpper, quotaBySubtest[focusUpper]);
  }

  return [
    ...pickFromSubtest("TWK", quotaBySubtest.TWK),
    ...pickFromSubtest("TIU", quotaBySubtest.TIU),
    ...pickFromSubtest("TKP", quotaBySubtest.TKP)
  ];
}

function startTimerLoop() {
  if (timerInterval) {
    clearInterval(timerInterval);
    timerInterval = null;
  }

  const updateClock = () => {
    const nowMs = Date.now();
    remainingSeconds = Math.max(0, Math.round((examEndTime - nowMs) / 1000));
    const clockEl = document.getElementById("timerDisplay");
    if (clockEl) {
      clockEl.textContent = formatSecondsToClock(remainingSeconds);
      clockEl.className = remainingSeconds <= 300
        ? "font-mono font-bold text-lg text-rose-400 animate-pulse"
        : "font-mono font-bold text-lg text-emerald-400";
    }

    if (remainingSeconds <= 0) {
      clearInterval(timerInterval);
      timerInterval = null;
      finishExam(true);
    }
  };

  updateClock();
  timerInterval = setInterval(() => {
    updateClock();
    if (isExamActive) {
      saveExamSessionState();
    }
  }, 1000);
}

function renderExamQuestion() {
  if (!Array.isArray(examQuestions) || examQuestions.length === 0) return;
  if (currentIndex < 0) currentIndex = 0;
  if (currentIndex >= examQuestions.length) currentIndex = examQuestions.length - 1;

  currentQuestionEnteredAt = Date.now();
  const q = examQuestions[currentIndex];

  const badgeEl = document.getElementById("questionSubtestBadge");
  const catEl = document.getElementById("questionCategoryLabel");
  const numEl = document.getElementById("questionNumberTitle");
  const textEl = document.getElementById("questionText");
  const mediaEl = document.getElementById("questionMedia");
  const optsEl = document.getElementById("optionsContainer");
  const prevBtn = document.getElementById("prevBtn");
  const nextBtn = document.getElementById("nextBtn");
  const doubtBtn = document.getElementById("doubtBtn");

  if (badgeEl) badgeEl.textContent = q.subtest || "TWK";
  if (catEl) catEl.textContent = q.category || "Umum";
  if (numEl) numEl.textContent = `Soal No. ${currentIndex + 1} dari ${examQuestions.length}`;
  if (textEl) textEl.textContent = q.question || "";

  if (mediaEl) {
    const mediaHtml = typeof sanitizeQuestionMedia === "function" ? sanitizeQuestionMedia(q.svg || "") : "";
    if (mediaHtml) {
      mediaEl.innerHTML = mediaHtml;
      mediaEl.classList.remove("hidden");
    } else {
      mediaEl.innerHTML = "";
      mediaEl.classList.add("hidden");
    }
  }

  if (optsEl) {
    optsEl.replaceChildren();
    const letters = ["A", "B", "C", "D", "E"];
    const selectedIdx = userAnswers[currentIndex];
    const optionsArr = Array.isArray(q.options) ? q.options : [];

    optionsArr.forEach((optText, idx) => {
      const isChecked = Number(selectedIdx) === idx;
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = isChecked
        ? "w-full text-left p-3.5 rounded-xl border-2 border-blue-600 bg-blue-50/80 text-slate-900 text-sm font-semibold flex items-start gap-3 transition"
        : "w-full text-left p-3.5 rounded-xl border border-slate-200 hover:border-blue-400 hover:bg-slate-50 text-slate-800 text-sm flex items-start gap-3 transition";

      const badge = document.createElement("span");
      badge.className = isChecked
        ? "w-6 h-6 rounded-lg bg-blue-600 text-white text-xs font-extrabold flex items-center justify-center shrink-0 mt-0.5"
        : "w-6 h-6 rounded-lg bg-slate-100 text-slate-700 text-xs font-bold flex items-center justify-center shrink-0 mt-0.5";
      badge.textContent = letters[idx] || String(idx + 1);

      const label = document.createElement("span");
      label.className = "leading-relaxed";
      label.textContent = optText || "";

      btn.append(badge, label);
      btn.onclick = () => selectOption(idx);
      optsEl.appendChild(btn);
    });
  }

  if (prevBtn) prevBtn.disabled = currentIndex === 0;
  if (nextBtn) {
    nextBtn.textContent = currentIndex === examQuestions.length - 1
      ? "Simpan & Tinjau Selesai ✓"
      : "Simpan & Lanjutkan →";
  }
  if (doubtBtn) {
    const isDoubt = Boolean(doubtFlags[currentIndex]);
    doubtBtn.className = isDoubt
      ? "px-4 py-2 rounded-xl bg-amber-400 border border-amber-500 text-slate-950 text-sm font-extrabold"
      : "px-4 py-2 rounded-xl bg-amber-100 border border-amber-300 text-amber-900 text-sm font-semibold hover:bg-amber-200";
  }

  renderQuestionNavGrid();
  saveExamSessionState();
}

function renderQuestionNavGrid() {
  const gridEl = document.getElementById("questionGrid");
  const counterEl = document.getElementById("answeredCounter");
  if (!gridEl) return;

  const answeredTotal = userAnswers.filter(a => a !== null && a !== undefined && a >= 0).length;
  if (counterEl) {
    counterEl.textContent = `${answeredTotal} / ${examQuestions.length} Dijawab`;
  }

  gridEl.replaceChildren();
  examQuestions.forEach((q, idx) => {
    const sub = String(q.subtest || "TWK").toUpperCase();
    if (examActiveFilter !== "ALL" && sub !== examActiveFilter) return;

    const isCurrent = idx === currentIndex;
    const isDoubt = Boolean(doubtFlags[idx]);
    const isAnswered = userAnswers[idx] !== null && userAnswers[idx] !== undefined && userAnswers[idx] >= 0;

    let colorCls = "bg-rose-500 text-white hover:bg-rose-600";
    if (isDoubt) {
      colorCls = "bg-amber-400 text-slate-950 hover:bg-amber-500";
    } else if (isAnswered) {
      colorCls = "bg-emerald-500 text-white hover:bg-emerald-600";
    }

    const activeRing = isCurrent ? " ring-2 ring-blue-600 ring-offset-1" : "";
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `h-9 rounded-lg text-xs font-extrabold transition ${colorCls}${activeRing}`;
    btn.textContent = String(idx + 1);
    btn.onclick = () => jumpToQuestion(idx);
    gridEl.appendChild(btn);
  });
}

function filterNav(filterVal) {
  examActiveFilter = filterVal || "ALL";
  document.querySelectorAll(".nav-filter-btn").forEach(btn => {
    const active = btn.dataset.filter === examActiveFilter;
    btn.className = active
      ? "nav-filter-btn flex-1 py-1.5 text-xs font-bold rounded-lg bg-slate-800 text-white"
      : "nav-filter-btn flex-1 py-1.5 text-xs font-bold rounded-lg bg-slate-100 text-slate-700";
  });
  renderQuestionNavGrid();
}

function selectOption(optionIdx) {
  if (!isExamActive) return;
  userAnswers[currentIndex] = Number(optionIdx);
  renderExamQuestion();
}

function toggleDoubt() {
  if (!isExamActive) return;
  doubtFlags[currentIndex] = !doubtFlags[currentIndex];
  renderExamQuestion();
}

function prevQuestion() {
  if (!isExamActive) return;
  recordCurrentQuestionDuration();
  if (currentIndex > 0) {
    currentIndex--;
    renderExamQuestion();
  }
}

function saveAndNext() {
  if (!isExamActive) return;
  recordCurrentQuestionDuration();
  if (currentIndex < examQuestions.length - 1) {
    currentIndex++;
    renderExamQuestion();
  } else {
    confirmFinishExam();
  }
}

function jumpToQuestion(targetIdx) {
  if (!isExamActive) return;
  if (targetIdx < 0 || targetIdx >= examQuestions.length) return;
  recordCurrentQuestionDuration();
  currentIndex = targetIdx;
  renderExamQuestion();
}

function confirmFinishExam() {
  if (!isExamActive) return;
  const answeredTotal = userAnswers.filter(a => a !== null && a !== undefined && a >= 0).length;
  const doubtTotal = doubtFlags.filter(Boolean).length;
  const unansweredTotal = examQuestions.length - answeredTotal;

  const msg =
    `Selesaikan ujian sekarang?
` +
    `• Terjawab: ${answeredTotal} / ${examQuestions.length} soal
` +
    `• Belum terjawab: ${unansweredTotal} soal
` +
    `• Ditandai Ragu-Ragu: ${doubtTotal} soal`;

  if (confirm(msg)) {
    finishExam(false);
  }
}

function computeExamScores(questionsList, answersList) {
  let twk = 0;
  let tiu = 0;
  let tkp = 0;

  (questionsList || []).forEach((q, idx) => {
    const ans = Array.isArray(answersList) ? answersList[idx] : null;
    const pts = getQuestionScoreForAnswer(q, ans);
    const sub = String(q.subtest || "TWK").toUpperCase();
    if (sub === "TWK") twk += pts;
    else if (sub === "TIU") tiu += pts;
    else if (sub === "TKP") tkp += pts;
  });

  const total = twk + tiu + tkp;
  const hasTwk = (questionsList || []).some(q => String(q.subtest || "").toUpperCase() === "TWK");
  const hasTiu = (questionsList || []).some(q => String(q.subtest || "").toUpperCase() === "TIU");
  const hasTkp = (questionsList || []).some(q => String(q.subtest || "").toUpperCase() === "TKP");

  const passTwk = !hasTwk || twk >= 65;
  const passTiu = !hasTiu || tiu >= 80;
  const passTkp = !hasTkp || tkp >= 166;
  const statusPg = passTwk && passTiu && passTkp ? "LULUS PG" : "TIDAK LULUS PG";

  return { twk, tiu, tkp, total, passTwk, passTiu, passTkp, statusPg };
}

async function sendScoreToGoogleSheet(payload) {
  const statusTextEl = document.getElementById("sheetSyncText");
  const retryBtn = document.getElementById("retrySyncBtn");
  const endpoint = typeof GOOGLE_SCRIPT_URL !== "undefined" ? String(GOOGLE_SCRIPT_URL || "").trim() : "";

  if (!endpoint || endpoint.includes("TEMPEL_URL")) {
    if (statusTextEl) statusTextEl.textContent = "Mode Lokal: Hasil tersimpan di browser (GOOGLE_SCRIPT_URL belum diatur).";
    if (retryBtn) retryBtn.classList.add("hidden");
    return;
  }

  if (statusTextEl) statusTextEl.textContent = "Mengirim rekap skor ke Google Sheets...";
  if (retryBtn) retryBtn.classList.add("hidden");

  try {
    const res = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify(payload)
    });
    const json = await res.json();
    if (json && json.status === "sukses") {
      if (statusTextEl) statusTextEl.textContent = "Tersimpan ke Google Sheets (RekapSkor).";
      if (retryBtn) retryBtn.classList.add("hidden");
    } else {
      if (statusTextEl) statusTextEl.textContent = "Gagal mengirim ke Sheet: " + ((json && json.pesan) || "respons tidak sesuai.");
      if (retryBtn) retryBtn.classList.remove("hidden");
    }
  } catch (err) {
    if (statusTextEl) statusTextEl.textContent = "Belum terkirim ke Google Sheets (cek koneksi atau deployment Web App).";
    if (retryBtn) retryBtn.classList.remove("hidden");
  }
}

async function retrySendToSheet() {
  if (!lastExamPayload) return;
  await sendScoreToGoogleSheet(lastExamPayload);
}

function finishExam(isAutoTimeout = false) {
  if (!isExamActive) return;
  recordCurrentQuestionDuration();
  isExamActive = false;
  document.body.classList.remove("exam-mode-active");

  if (timerInterval) {
    clearInterval(timerInterval);
    timerInterval = null;
  }
  clearExamSessionState();

  if (typeof resetPostExamSurveySessionState_ === "function") {
    resetPostExamSurveySessionState_();
  }

  const scoreRes = computeExamScores(examQuestions, userAnswers);
  const anomalies = typeof checkInputAnomalyPreview === "function"
    ? checkInputAnomalyPreview(participantName, appliedFormation, appliedInstitution)
    : [];
  const warningText = anomalies.length > 0 ? anomalies.join("; ") : (isAutoTimeout ? "Waktu Habis" : "Normal");

  const nowIso = new Date().toISOString();
  const attemptRecord = {
    id: `att_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    nama: participantName,
    username: loggedUser?.username || "",
    pendidikan: participantEducation || "-",
    formasi: appliedFormation || "-",
    instansi: appliedInstitution || "-",
    mode: examModeLabel,
    twk: scoreRes.twk,
    tiu: scoreRes.tiu,
    tkp: scoreRes.tkp,
    total: scoreRes.total,
    status_pg: scoreRes.statusPg,
    warning: warningText,
    waktu: nowIso,
    waktuLabel: typeof formatShortDate === "function" ? formatShortDate(nowIso) : nowIso,
    questions: examQuestions.map(q => ({ ...q })),
    answers: [...userAnswers],
    durations: [...questionDurations],
    doubts: [...doubtFlags]
  };

  if (typeof saveAttemptToHistory === "function") {
    saveAttemptToHistory(attemptRecord);
  }

  if (String(examModeLabel || "").indexOf("Tryout Akbar SKD") === 0 &&
      typeof tryoutAkbarDoneKey_ === "function" && loggedUser?.username) {
    try {
      localStorage.setItem(tryoutAkbarDoneKey_(loggedUser.username),
        JSON.stringify({ total: scoreRes.total, waktu: nowIso }));
    } catch (err) {}
  }

  lastExamPayload = {
    nama: participantName,
    username: loggedUser?.username || "",
    pendidikan_terakhir: participantEducation || "-",
    formasi: appliedFormation || "-",
    instansi: appliedInstitution || "-",
    mode: examModeLabel,
    twk: scoreRes.twk,
    tiu: scoreRes.tiu,
    tkp: scoreRes.tkp,
    total: scoreRes.total,
    status_pg: scoreRes.statusPg,
    perangkat: navigator.userAgent || "-",
    ip_address: "-",
    warning: warningText
  };

  reviewQuestions = attemptRecord.questions;
  reviewAnswers = attemptRecord.answers;
  reviewDurations = attemptRecord.durations;
  reviewDoubts = attemptRecord.doubts;
  reviewMetaLabel = `${participantName} • ${examModeLabel} • Skor ${scoreRes.total}`;
  reviewOnlyWeakMode = false;

  const titleEl = document.getElementById("resultParticipantTitle");
  const formEl = document.getElementById("resultFormationInfo");
  const metaEl = document.getElementById("resultMetaInfo");
  const totalEl = document.getElementById("totalScoreDisplay");
  const badgeEl = document.getElementById("resultStatusBadge");
  const bannerEl = document.getElementById("resultBanner");
  const anonAlert = document.getElementById("userAnomalyAlert");
  const anonDetail = document.getElementById("userAnomalyDetail");

  if (titleEl) titleEl.textContent = `Hasil Simulasi Bank D-BEST — ${participantName}`;
  if (formEl) {
    formEl.textContent = `Formasi: ${appliedFormation || "-"} • Instansi: ${appliedInstitution || "-"} • Pendidikan: ${participantEducation || "-"}`;
  }
  if (metaEl) {
    metaEl.textContent = `Mode: ${examModeLabel} • ${isAutoTimeout ? "Selesai otomatis (waktu habis)" : "Disubmit peserta"} • ${attemptRecord.waktuLabel}`;
  }
  if (totalEl) totalEl.textContent = String(scoreRes.total);

  const isPass = scoreRes.statusPg === "LULUS PG";
  const isFullPass = isPass && examQuestions.length >= 110 &&
    scoreRes.twk >= 65 && scoreRes.tiu >= 80 && scoreRes.tkp >= 166;
  if (isFullPass && loggedUser?.username) {
    try {
      localStorage.setItem(
        "bankdbest_skb_lulus_tryout_v1_" + String(loggedUser.username).trim().replace(/\s+/g, "").toLowerCase(),
        JSON.stringify({ twk: scoreRes.twk, tiu: scoreRes.tiu, tkp: scoreRes.tkp, total: scoreRes.total, waktu: nowIso })
      );
    } catch (err) {}
  }
  if (badgeEl) {
    badgeEl.textContent = isFullPass ? scoreRes.statusPg + " • Arena SKB Terbuka 🎯" : scoreRes.statusPg;
  }
  const heroTitleEl = document.getElementById("resultHeroTitle");
  if (heroTitleEl) {
    heroTitleEl.textContent = examQuestions.length >= 110
      ? (isPass ? "LOLOS SKD" : "BELUM LOLOS SKD")
      : "HASIL LATIHAN SKD";
  }
  const heroMsgEl = document.getElementById("resultHeroMessage");
  if (heroMsgEl) {
    heroMsgEl.textContent = isPass
      ? "Skor Anda sudah menembus ambang batas. Pertahankan dan latih terus subtes yang paling lemah sampai hari tes."
      : "Skor Anda belum menembus semua ambang batas. Fokus latih subtes yang belum memenuhi, lalu coba lagi sampai lolos.";
  }
  const heroReviewEl = document.getElementById("heroReviewText");
  if (heroReviewEl) {
    heroReviewEl.textContent = "Pembahasan lengkap " + examQuestions.length + " soal";
  }
  window.__bankBestResultShareText =
    (examQuestions.length >= 110 ? (isPass ? "LOLOS SKD" : "BELUM LOLOS SKD") : "HASIL LATIHAN SKD") +
    " di Bank D-BEST: total " + scoreRes.total + "/550 (TWK " + scoreRes.twk + "/150, TIU " +
    scoreRes.tiu + "/175, TKP " + scoreRes.tkp + "/225). Berani tantang skor saya? Latihan SKD di Portal Bank Best.";

  const setSubtestScoreUI = (valId, badgeId, scoreVal, passed, pg) => {
    const vEl = document.getElementById(valId);
    const bEl = document.getElementById(badgeId);
    if (vEl) vEl.textContent = String(scoreVal);
    if (bEl) {
      bEl.textContent = (passed ? "Memenuhi" : "Belum") + " (\u2265" + pg + ")";
      bEl.className = "text-xs sm:text-sm font-bold " + (passed ? "text-white" : "text-amber-200");
    }
  };

  setSubtestScoreUI("twkScoreVal", "twkPassBadge", scoreRes.twk, scoreRes.passTwk, 65);
  setSubtestScoreUI("tiuScoreVal", "tiuPassBadge", scoreRes.tiu, scoreRes.passTiu, 80);
  setSubtestScoreUI("tkpScoreVal", "tkpPassBadge", scoreRes.tkp, scoreRes.passTkp, 166);

  if (anonAlert && anonDetail) {
    if (anomalies.length > 0) {
      anonDetail.textContent = anomalies.join(" • ");
      anonAlert.classList.remove("hidden");
    } else {
      anonAlert.classList.add("hidden");
      anonDetail.textContent = "";
    }
  }

  const alreadySurveyDone = typeof isMandatorySurveyCompleted === "function"
    ? isMandatorySurveyCompleted()
    : false;
  const postSurveyCard = document.getElementById("postExamSurveyDonationCard");
  if (postSurveyCard) {
    if (alreadySurveyDone) {
      postSurveyCard.classList.add("hidden");
    } else {
      postSurveyCard.classList.remove("hidden");
    }
  }

  const skbCard = document.getElementById("skbNextStepCard");
  if (skbCard) {
    skbCard.classList.remove("hidden");
    const t = document.getElementById("skbNextStepTitle");
    const tx = document.getElementById("skbNextStepText");
    const note = document.getElementById("skbNextStepNote");
    const lanjut = document.getElementById("skbLanjutBtn");
    const nanti = document.getElementById("skbNantiBtn");
    const lagi = document.getElementById("skbLatihanLagiBtn");
    const bukti = document.getElementById("skbBuktiBknBtn");
    if (isFullPass) {
      if (lanjut) lanjut.classList.remove("hidden");
      if (nanti) nanti.classList.remove("hidden");
      if (lagi) lagi.classList.add("hidden");
      if (bukti) bukti.classList.add("hidden");
    } else {
      if (t) t.textContent = "Belum lulus ambang batas SKD, tetap semangat ya 💪";
      if (tx) tx.textContent = "Arena SKB terbuka bila kamu lulus tryout SKD Paket Lengkap 110 soal di Bank Best (TWK \u2265 65, TIU \u2265 80, TKP \u2265 166), atau bukti nilai SKD asli BKN kamu disetujui Dek M.";
      if (note) note.textContent = "Latihan lagi di Arena SKD, atau unggah bukti SKD BKN di gerbang Arena SKB untuk diperiksa Dek M.";
      if (lanjut) lanjut.classList.add("hidden");
      if (nanti) nanti.classList.add("hidden");
      if (lagi) lagi.classList.remove("hidden");
      if (bukti) bukti.classList.remove("hidden");
    }
  }

  showScreen("result");
  if (typeof renderTimeAnalysisOnResult === "function") {
    renderTimeAnalysisOnResult();
  }
  sendScoreToGoogleSheet(lastExamPayload);
}

function startExam() {
  if (isExamActive) return;

  const nameInput = document.getElementById("participantNameInput");
  const eduSelect = document.getElementById("participantEducationSelect");
  const formInput = document.getElementById("appliedFormationInput");
  const instInput = document.getElementById("appliedInstitutionInput");
  const durSelect = document.getElementById("durationSelect");
  const orderSelect = document.getElementById("orderSelect");
  const focusSelect = document.getElementById("subtestFocusSelect");

  if (formInput && typeof applyAutoCapitalizeToInput === "function") {
    applyAutoCapitalizeToInput(formInput, true);
  }
  if (instInput && typeof applyAutoCapitalizeToInput === "function") {
    applyAutoCapitalizeToInput(instInput, true);
  }

  const nameVal = (nameInput?.value || loggedUser?.nama || "").trim();
  const eduVal = (
    eduSelect?.value ||
    document.getElementById("profileEducationSelect")?.value ||
    loggedUser?.pendidikan ||
    participantEducation ||
    ""
  ).trim();
  const formVal = (formInput?.value || "").trim();
  const instVal = (instInput?.value || "").trim();
  const durMinutes = Number(durSelect?.value || 100);
  const orderVal = orderSelect?.value || "standard";
  const focusVal = focusSelect?.value || "ALL";

  if (!nameVal) {
    alert("Silakan login atau daftar akun peserta terlebih dahulu sebelum memulai ujian.");
    return;
  }
  if (typeof hasDigitInParticipantName === "function" && hasDigitInParticipantName(nameVal)) {
    alert("Nama peserta tidak boleh mengandung angka. Gunakan huruf saja (simbol hanya tanda ').");
    return;
  }
  if (typeof hasDisallowedSymbolInParticipantName === "function" && hasDisallowedSymbolInParticipantName(nameVal)) {
    alert("Nama peserta hanya boleh menggunakan huruf dan tanda apostrof ('). Simbol lain tidak diperbolehkan.");
    return;
  }
  if (nameVal.length < 4) {
    alert("Nama lengkap peserta minimal 4 karakter.");
    return;
  }
  if (typeof findProfanityInName === "function" && findProfanityInName(nameVal).length > 0) {
    alert("Nama peserta mengandung kata yang tidak sopan.");
    return;
  }
  if (!eduVal) {
    alert("Pilih Pendidikan Terakhir terlebih dahulu.");
    if (eduSelect) eduSelect.focus();
    return;
  }
  const formLettersCount = formVal.replace(/[^A-Za-zÀ-ÖØ-öø-ÿ]/g, "").length;
  if (!formVal || formLettersCount < 7) {
    alert("Isi Formasi yang Dilamar minimal 7 huruf.");
    if (formInput) formInput.focus();
    return;
  }
  if (typeof findProfanityInName === "function" && findProfanityInName(formVal).length > 0) {
    alert("Formasi yang dilamar mengandung kata yang tidak sopan.");
    return;
  }
  const instLettersCount = instVal.replace(/[^A-Za-zÀ-ÖØ-öø-ÿ]/g, "").length;
  if (!instVal || instLettersCount < 7) {
    alert("Isi Instansi yang Dilamar minimal 7 huruf.");
    if (instInput) instInput.focus();
    return;
  }
  if (typeof findProfanityInName === "function" && findProfanityInName(instVal).length > 0) {
    alert("Instansi yang dilamar mengandung kata yang tidak sopan.");
    return;
  }

  const akbarPending = (typeof window !== "undefined" && window.__tryoutAkbarPending &&
    Array.isArray(window.__tryoutAkbarPending.questions) &&
    window.__tryoutAkbarPending.questions.length === 110)
    ? window.__tryoutAkbarPending : null;
  const built = akbarPending ? akbarPending.questions : buildExamQuestionSet(focusVal, orderVal);
  if (!built.length) {
    alert("Bank soal belum tersedia. Silakan muat ulang halaman.");
    return;
  }

  participantName = nameVal;
  participantEducation = eduVal;
  appliedFormation = formVal;
  appliedInstitution = instVal;

  const focusLabel = focusVal === "ALL" ? "Paket Lengkap" : `Fokus ${focusVal}`;
  const pathLabel = durMinutes === 130 ? "Netra" : "Reguler";
  examModeLabel = akbarPending ? akbarPending.label : `${pathLabel} • ${focusLabel} (${durMinutes} Menit)`;
  const effectiveDurMinutes = akbarPending ? akbarPending.durationMinutes : durMinutes;
  if (akbarPending) window.__tryoutAkbarPending = null;

  examQuestions = built;
  userAnswers = new Array(examQuestions.length).fill(null);
  doubtFlags = new Array(examQuestions.length).fill(false);
  questionDurations = new Array(examQuestions.length).fill(0);
  currentIndex = 0;
  examActiveFilter = "ALL";
  examStartedAt = Date.now();
  remainingSeconds = effectiveDurMinutes * 60;
  examEndTime = examStartedAt + remainingSeconds * 1000;
  if (akbarPending && akbarPending.deadlineCapMs) {
    examEndTime = Math.min(examEndTime, akbarPending.deadlineCapMs);
    remainingSeconds = Math.max(0, Math.round((examEndTime - examStartedAt) / 1000));
  }
  isExamActive = true;
  saveExamSessionState();

  const hpName = document.getElementById("headerParticipantName");
  const hpMode = document.getElementById("headerExamMode");
  if (hpName) hpName.textContent = participantName;
  if (hpMode) hpMode.textContent = examModeLabel;

  document.querySelectorAll(".nav-filter-btn").forEach(btn => {
    const active = btn.dataset.filter === "ALL";
    btn.className = active
      ? "nav-filter-btn flex-1 py-1.5 text-xs font-bold rounded-lg bg-slate-800 text-white"
      : "nav-filter-btn flex-1 py-1.5 text-xs font-bold rounded-lg bg-slate-100 text-slate-700";
  });

  document.body.classList.add("exam-mode-active");
  if (typeof closeChatPanel === "function") {
    closeChatPanel();
  } else {
    const chatEl = document.getElementById("chatPanel");
    if (chatEl) chatEl.classList.add("hidden");
  }
  showScreen("exam");
  startTimerLoop();
  renderExamQuestion();
}

function resetAndRestartFromSetup() {
  if (isExamActive) return;
  if (typeof requireSurveyBeforeAction === "function" && !requireSurveyBeforeAction("memulai simulasi baru")) {
    return;
  }
  const revSec = document.getElementById("reviewSection");
  if (revSec) revSec.classList.add("hidden");
  showScreen("setup");
}

function retryWrongAndDoubtQuestions() {
  if (isExamActive) return;
  if (typeof requireSurveyBeforeAction === "function" && !requireSurveyBeforeAction("mengulangi soal salah & ragu")) {
    return;
  }

  const srcQs = Array.isArray(reviewQuestions) && reviewQuestions.length ? reviewQuestions : examQuestions;
  const srcAns = Array.isArray(reviewAnswers) && reviewAnswers.length ? reviewAnswers : userAnswers;
  const srcDoubt = Array.isArray(reviewDoubts) && reviewDoubts.length ? reviewDoubts : doubtFlags;

  if (!Array.isArray(srcQs) || !srcQs.length) {
    alert("Belum ada data soal dari sesi sebelumnya untuk diulangi.");
    return;
  }

  const targetIndices = [];
  srcQs.forEach((q, idx) => {
    const ans = srcAns[idx];
    const isDoubt = Boolean(srcDoubt[idx]);
    const sub = String(q.subtest || "TWK").toUpperCase();
    let isWeak = ans === null || ans === undefined || ans < 0;

    if (!isWeak) {
      if (sub === "TKP") {
        const scores = Array.isArray(q.scores) ? q.scores : [1, 2, 3, 4, 5];
        const maxPt = Math.max(...scores.map(Number));
        isWeak = Number(scores[ans] || 0) < maxPt;
      } else {
        isWeak = Number(ans) !== Number(q.answer);
      }
    }

    if (isDoubt || isWeak) {
      targetIndices.push(idx);
    }
  });

  if (targetIndices.length === 0) {
    alert("Hebat! Tidak ada soal salah maupun ragu-ragu pada sesi ini.");
    return;
  }

  examQuestions = targetIndices.map(idx => ({
    ...srcQs[idx],
    options: Array.isArray(srcQs[idx].options) ? [...srcQs[idx].options] : []
  }));
  userAnswers = new Array(examQuestions.length).fill(null);
  doubtFlags = new Array(examQuestions.length).fill(false);
  questionDurations = new Array(examQuestions.length).fill(0);
  currentIndex = 0;
  examActiveFilter = "ALL";
  examStartedAt = Date.now();

  const durMinutes = Math.max(15, Math.ceil(examQuestions.length * 1.0));
  remainingSeconds = durMinutes * 60;
  examEndTime = examStartedAt + remainingSeconds * 1000;
  examModeLabel = `Ulangi Salah & Ragu (${examQuestions.length} Soal • ${durMinutes} Menit)`;
  isExamActive = true;

  const hpName = document.getElementById("headerParticipantName");
  const hpMode = document.getElementById("headerExamMode");
  if (hpName) hpName.textContent = participantName || (typeof getActiveUserFilterName === "function" ? getActiveUserFilterName() : "") || "Peserta";
  if (hpMode) hpMode.textContent = examModeLabel;

  const revSec = document.getElementById("reviewSection");
  if (revSec) revSec.classList.add("hidden");

  showScreen("exam");
  startTimerLoop();
  renderExamQuestion();
}

function populateReviewCategoryFilter(qsList) {
  const sel = document.getElementById("reviewCategoryFilter");
  if (!sel) return;
  const prevVal = sel.value || "ALL";
  const cats = Array.from(
    new Set((qsList || []).map(q => String(q.category || "Umum").trim()).filter(Boolean))
  ).sort((a, b) => a.localeCompare(b, "id"));

  sel.replaceChildren();
  const allOpt = document.createElement("option");
  allOpt.value = "ALL";
  allOpt.textContent = "Semua Kategori";
  sel.appendChild(allOpt);

  cats.forEach(c => {
    const opt = document.createElement("option");
    opt.value = c;
    opt.textContent = c;
    sel.appendChild(opt);
  });

  sel.value = cats.includes(prevVal) ? prevVal : "ALL";
}

function updateWeakFilterButtonUI() {
  const btn = document.getElementById("reviewOnlyWeakBtn");
  if (!btn) return;
  btn.className = reviewOnlyWeakMode
    ? "px-3 py-1 text-xs font-bold rounded-lg bg-rose-600 text-white border border-rose-700"
    : "px-3 py-1 text-xs font-bold rounded-lg bg-rose-50 text-rose-700 border border-rose-200 hover:bg-rose-100";
}

function toggleReviewWeakOnly() {
  reviewOnlyWeakMode = !reviewOnlyWeakMode;
  updateWeakFilterButtonUI();
  const activeSub = document.querySelector(".review-subtest-btn.active-subtest")?.dataset.subtest || "ALL";
  renderReview(activeSub);
}

function toggleReviewFavoriteOnly() {
  alert("Filter favorit belum diaktifkan pada sesi ini.");
}

async function tantangTemanHasil() {
  const text = window.__bankBestResultShareText ||
    "Latihan SKD di Bank D-BEST, Portal Bank Best. Berani coba?";
  const url = "https://bank-best.github.io/BANK-D-BEST/";
  try {
    if (navigator.share) {
      await navigator.share({ title: "Hasil Simulasi SKD Bank D-BEST", text: text, url: url });
      return;
    }
    throw new Error("share tidak tersedia");
  } catch (err) {
    if (err && err.name === "AbortError") return;
    try {
      await navigator.clipboard.writeText(text + " " + url);
      alert("Teks tantangan tersalin. Tempel dan kirim ke temanmu ya.");
    } catch (err2) {
      prompt("Salin teks tantangan ini:", text + " " + url);
    }
  }
}

function toggleReviewSection() {
  const sec = document.getElementById("reviewSection");
  if (!sec) return;
  const isHidden = sec.classList.contains("hidden");

  if (
    isHidden &&
    typeof requireSurveyBeforeAction === "function" &&
    !requireSurveyBeforeAction("membuka kunci jawaban & pembahasan")
  ) {
    return;
  }

  if (typeof setBackToDashboardButtonVisible === "function") {
    setBackToDashboardButtonVisible(false);
  }

  if (!Array.isArray(reviewQuestions) || reviewQuestions.length === 0) {
    reviewQuestions = ensureQuestionBankReady_().map(q => ({ ...q }));
    reviewAnswers = [];
    reviewDurations = [];
    reviewDoubts = [];
    reviewMetaLabel = "Kunci Jawaban & Pembahasan Bank D-BEST";
  }

  if (isHidden) {
    sec.classList.remove("hidden");
    const titleEl = document.getElementById("reviewSectionTitle");
    const subEl = document.getElementById("reviewSessionSubtitle");
    if (titleEl) titleEl.textContent = "Pembahasan Lengkap Soal Bank D-BEST";
    if (subEl) subEl.textContent = reviewMetaLabel;
    populateReviewCategoryFilter(reviewQuestions);
    updateWeakFilterButtonUI();
    renderReview("ALL");
    sec.scrollIntoView({ behavior: "smooth" });
  } else {
    sec.classList.add("hidden");
  }
}

function renderReview(subtestFilter = "ALL") {
  const listEl = document.getElementById("reviewList");
  const statsEl = document.getElementById("reviewSubtestStats");
  const catFilterEl = document.getElementById("reviewCategoryFilter");
  if (!listEl) return;

  const subFilter = String(subtestFilter || "ALL").toUpperCase();
  const catFilter = catFilterEl?.value || "ALL";

  document.querySelectorAll(".review-subtest-btn").forEach(btn => {
    const isActive = String(btn.dataset.subtest || "").toUpperCase() === subFilter;
    btn.classList.toggle("active-subtest", isActive);
    btn.className = isActive
      ? "review-subtest-btn active-subtest px-3 py-1 text-xs font-bold rounded-lg bg-slate-800 text-white"
      : "review-subtest-btn px-3 py-1 text-xs font-bold rounded-lg bg-slate-100 text-slate-700";
  });

  if (statsEl) {
    const sc = computeExamScores(reviewQuestions, reviewAnswers);
    statsEl.innerHTML = `
      <div class="bg-slate-50 border border-slate-200 rounded-lg p-2.5"><strong>TWK:</strong> ${sc.twk} / 150 (PG 65)</div>
      <div class="bg-slate-50 border border-slate-200 rounded-lg p-2.5"><strong>TIU:</strong> ${sc.tiu} / 175 (PG 80)</div>
      <div class="bg-slate-50 border border-slate-200 rounded-lg p-2.5"><strong>TKP:</strong> ${sc.tkp} / 225 (PG 166)</div>
    `;
  }

  const letters = ["A", "B", "C", "D", "E"];
  listEl.replaceChildren();

  let renderedCount = 0;

  (reviewQuestions || []).forEach((q, idx) => {
    const sub = String(q.subtest || "TWK").toUpperCase();
    const cat = String(q.category || "Umum").trim();
    const ans = Array.isArray(reviewAnswers) ? reviewAnswers[idx] : null;
    const durSec = Math.round(Number((Array.isArray(reviewDurations) ? reviewDurations[idx] : 0) || 0));

    if (subFilter !== "ALL" && sub !== subFilter) return;
    if (catFilter !== "ALL" && cat !== catFilter) return;

    let isCorrectOrMax = false;
    let ptsEarned = 0;

    if (ans !== null && ans !== undefined && ans >= 0) {
      ptsEarned = getQuestionScoreForAnswer(q, ans);
      if (sub === "TKP") {
        const scores = Array.isArray(q.scores) ? q.scores : [1, 2, 3, 4, 5];
        const maxPt = Math.max(...scores.map(Number));
        isCorrectOrMax = ptsEarned >= maxPt;
      } else {
        isCorrectOrMax = Number(ans) === Number(q.answer);
      }
    }

    if (reviewOnlyWeakMode && isCorrectOrMax) return;

    renderedCount++;
    const card = document.createElement("div");
    card.className = "border border-slate-200 rounded-xl p-4 space-y-2.5 bg-slate-50/50";

    const header = document.createElement("div");
    header.className = "flex flex-wrap items-center justify-between gap-2 text-xs";
    header.innerHTML = `
      <div class="flex items-center gap-2">
        <span class="font-extrabold text-slate-800">Soal No. ${idx + 1}</span>
        <span class="px-2 py-0.5 rounded bg-blue-100 text-blue-800 font-bold">${escapeHtml(sub)}</span>
        <span class="text-slate-500 font-medium">${escapeHtml(cat)}</span>
      </div>
      <div class="flex items-center gap-2">
        <span class="text-slate-500 font-mono">${durSec} dtk</span>
        <span class="px-2 py-0.5 rounded font-bold ${isCorrectOrMax ? "bg-emerald-100 text-emerald-800" : "bg-rose-100 text-rose-800"}">
          Poin: ${ptsEarned}
        </span>
      </div>
    `;

    const prompt = document.createElement("div");
    prompt.className = "text-sm font-semibold text-slate-800 whitespace-pre-line";
    prompt.textContent = q.question || "";

    const optsBox = document.createElement("div");
    optsBox.className = "space-y-1.5 text-xs";
    (q.options || []).forEach((optText, oIdx) => {
      const isUserPick = Number(ans) === oIdx;
      const isKey = sub !== "TKP" && Number(q.answer) === oIdx;
      const tkpPt = sub === "TKP" ? Number((q.scores || [])[oIdx] || 0) : null;

      let rowCls = "bg-white border border-slate-200 text-slate-700";
      if (isKey || (sub === "TKP" && tkpPt === 5)) {
        rowCls = "bg-emerald-50 border border-emerald-300 text-emerald-950 font-semibold";
      } else if (isUserPick && !isKey && sub !== "TKP") {
        rowCls = "bg-rose-50 border border-rose-300 text-rose-900 font-semibold";
      }

      const row = document.createElement("div");
      row.className = `px-3 py-2 rounded-lg flex items-center justify-between gap-2 ${rowCls}`;
      const ptSuffix = tkpPt !== null ? ` (Poin ${tkpPt})` : (isKey ? " (Kunci)" : "");
      const pickSuffix = isUserPick ? " • Jawaban Anda" : "";
      row.innerHTML = `<span><strong>${letters[oIdx] || oIdx + 1}.</strong> ${escapeHtml(optText || "")}</span><span class="text-[11px] shrink-0">${escapeHtml(ptSuffix + pickSuffix)}</span>`;
      optsBox.appendChild(row);
    });

    const expBox = document.createElement("div");
    expBox.className = "bg-blue-50/70 border border-blue-200 rounded-lg p-3 text-xs text-slate-700 leading-relaxed";
    expBox.innerHTML = `<strong class="text-blue-900">Pembahasan:</strong> ${escapeHtml(q.explanation || "Pembahasan belum tersedia untuk soal ini.")}`;

    card.append(header, prompt, optsBox, expBox);
    listEl.appendChild(card);
  });

  if (renderedCount === 0) {
    const empty = document.createElement("div");
    empty.className = "text-center text-xs text-slate-500 py-6";
    empty.textContent = "Tidak ada soal yang cocok dengan filter review saat ini.";
    listEl.appendChild(empty);
  }
}

function togglePostExamSurveyForm(forceOpen = false) {
  const form = document.getElementById("postExamSurveyForm");
  if (!form) return;
  if (forceOpen) {
    form.classList.remove("hidden");
    form.scrollIntoView({ behavior: "smooth", block: "center" });
    document.getElementById("surveyFeedbackInput")?.focus();
  } else {
    form.classList.toggle("hidden");
  }
}

function dismissPostExamPrompt() {
  const card = document.getElementById("postExamSurveyDonationCard");
  const bar = document.getElementById("reopenSurveyDonationBar");
  if (card) card.classList.add("hidden");
  if (bar) bar.classList.remove("hidden");
}

function reopenPostExamPrompt(showForm = false) {
  const card = document.getElementById("postExamSurveyDonationCard");
  const bar = document.getElementById("reopenSurveyDonationBar");
  const form = document.getElementById("postExamSurveyForm");
  if (card) card.classList.remove("hidden");
  if (bar) bar.classList.add("hidden");
  if (showForm && form) form.classList.remove("hidden");
}

async function submitPostExamSurvey(event) {
  if (event) event.preventDefault();

  const statusElEarly = document.getElementById("postExamSurveyStatus");
  if (typeof hasAccountCompletedSurvey_ === "function" && hasAccountCompletedSurvey_()) {
    if (typeof markAccountSurveyCompleted_ === "function") {
      markAccountSurveyCompleted_();
    }
    if (statusElEarly) {
      statusElEarly.textContent = "Akun ini sudah mengisi Survei SKM (1 akun = 1 survei); pembahasan soal sudah terbuka.";
      statusElEarly.className = "text-xs font-semibold text-emerald-700";
      statusElEarly.classList.remove("hidden");
    }
    return;
  }

  const feedbackEl = document.getElementById("surveyFeedbackInput");
  const contactEl = document.getElementById("surveyContactInput");
  const statusEl = document.getElementById("postExamSurveyStatus");
  const submitBtn = document.getElementById("submitSurveyBtn");

  const feedbackText = (feedbackEl?.value || "").trim();
  const contactText = (contactEl?.value || "").trim();

  if (feedbackText.length < 4) {
    if (statusEl) {
      statusEl.textContent = "Tuliskan saran atau masukan minimal 4 karakter.";
      statusEl.className = "text-xs font-semibold text-rose-600";
      statusEl.classList.remove("hidden");
    }
    return;
  }

  const uVals = [
    Number(document.getElementById("postSkmU1")?.value || 3),
    Number(document.getElementById("postSkmU2")?.value || 3),
    Number(document.getElementById("postSkmU3")?.value || 3),
    Number(document.getElementById("postSkmU4")?.value || 3),
    Number(document.getElementById("postSkmU5")?.value || 3),
    Number(document.getElementById("postSkmU6")?.value || 3),
    Number(document.getElementById("postSkmU7")?.value || 3),
    Number(document.getElementById("postSkmU8")?.value || 3),
    Number(document.getElementById("postSkmU9")?.value || 3)
  ];

  const surveyIndex = typeof calculateSurveyIndex_ === "function"
    ? calculateSurveyIndex_(uVals)
    : { nrr: Number((uVals.reduce((a, b) => a + b, 0) / 9).toFixed(3)), ikm: 0 };
  const avgNrr = surveyIndex.nrr;
  const ikmVal = surveyIndex.ikm || Number((avgNrr * 25).toFixed(2));
  const reporter = participantName || loggedUser?.nama || "Peserta Ujian";
  const accKey = typeof safeAccountKey === "function"
    ? safeAccountKey(loggedUser?.username || loggedUser?.email || reporter)
    : String(reporter).trim().toLowerCase();

  if (typeof saveSurveyToLocalHistory === "function") {
    saveSurveyToLocalHistory({
      id: `skm_post_${Date.now()}`,
      waktu: new Date().toISOString(),
      accountKey: accKey,
      nama: reporter,
      kontak: contactText || "-",
      unsur: uVals,
      nrr: avgNrr,
      ikm: ikmVal,
      catatan: feedbackText
    });
  }
  if (typeof markAccountSurveyCompleted_ === "function") {
    markAccountSurveyCompleted_(accKey);
  } else if (typeof markPostExamSurveyCompleted_ === "function") {
    markPostExamSurveyCompleted_();
  }
  if (typeof renderDashboardSurveySummary === "function") {
    renderDashboardSurveySummary();
  }

  const endpoint = typeof GOOGLE_SCRIPT_URL !== "undefined" ? String(GOOGLE_SCRIPT_URL || "").trim() : "";
  const summaryMeta =
    `U1:${uVals[0]} | U2:${uVals[1]} | U3:${uVals[2]} | U4:${uVals[3]} | U5:${uVals[4]} | ` +
    `U6:${uVals[5]} | U7:${uVals[6]} | U8:${uVals[7]} | U9:${uVals[8]} ` +
    `(Indeks tertimbang:${avgNrr}/4, Konversi skala 100/IKM:${ikmVal}) • Kontak:${contactText || "-"} • Mode:${examModeLabel}`;

  if (!endpoint || endpoint.includes("TEMPEL_URL")) {
    if (feedbackEl) feedbackEl.value = "";
    if (statusEl) {
      statusEl.textContent = `Terima kasih ${reporter} (Indeks rata-rata tertimbang ${avgNrr}/4 • Konversi skala 100/IKM ${ikmVal}). Survei 9 unsur tersimpan untuk akun ini; review soal sudah terbuka.`;
      statusEl.className = "text-xs font-semibold text-emerald-700";
      statusEl.classList.remove("hidden");
    }
    return;
  }

  if (submitBtn) {
    submitBtn.disabled = true;
    submitBtn.textContent = "Mengirim...";
  }

  try {
    const res = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({
        action: "submit_survey_skm",
        nomor_soal: 0,
        subtest: "SURVEI_SKM_9",
        category: "Survei Kepuasan Masyarakat 9 Unsur PermenPANRB 14/2017 (Pasca Ujian)",
        question: summaryMeta.slice(0, 450),
        catatan: `${feedbackText} [Indeks tertimbang: ${avgNrr}/4 | Konversi skala 100/IKM: ${ikmVal}]`,
        pelapor: reporter,
        username: loggedUser?.username || accKey,
        u1: uVals[0], u2: uVals[1], u3: uVals[2],
        u4: uVals[3], u5: uVals[4], u6: uVals[5],
        u7: uVals[6], u8: uVals[7], u9: uVals[8],
        nrr: avgNrr,
        ikm: ikmVal
      })
    });
    const json = await res.json();
    if (statusEl) {
      if (json && json.status === "sukses") {
        if (feedbackEl) feedbackEl.value = "";
        statusEl.textContent = `Terima kasih! Survei 9 unsur SKM (Indeks rata-rata tertimbang ${avgNrr}/4 • Konversi skala 100/IKM ${ikmVal}) terkirim ke Google Sheets; pembahasan soal kini bisa dibuka.`;
        statusEl.className = "text-xs font-semibold text-emerald-700";
      } else {
        statusEl.textContent = "Survei tersimpan lokal, namun belum terkonfirmasi server: " + ((json && json.pesan) || "coba lagi.");
        statusEl.className = "text-xs font-semibold text-amber-700";
      }
      statusEl.classList.remove("hidden");
    }
  } catch (err) {
    if (statusEl) {
      statusEl.textContent = `Survei tersimpan lokal (Indeks rata-rata tertimbang ${avgNrr}/4 • Konversi skala 100/IKM ${ikmVal}), namun gagal mengirim ke server. Periksa koneksi internet.`;
      statusEl.className = "text-xs font-semibold text-amber-700";
      statusEl.classList.remove("hidden");
    }
  } finally {
    if (submitBtn) {
      submitBtn.disabled = false;
      submitBtn.textContent = "Kirim Survei SKM";
    }
  }
}

function initializeAppOnLoad() {
  ensureQuestionBankReady_();

  if (typeof updateQuestionStatsUI === "function") {
    updateQuestionStatsUI("Sumber Soal: Bank Soal Bawaan (110 soal unik)");
  }
  if (typeof bindInstitutionAutoCapitalize === "function") {
    bindInstitutionAutoCapitalize();
  }
  if (typeof loadLoggedUserFromStorage === "function") {
    loadLoggedUserFromStorage();
  }
  if (typeof applyLoggedUserToUI === "function") {
    applyLoggedUserToUI();
  }
  if (typeof updateRestoreHistoryButtons === "function") {
    updateRestoreHistoryButtons();
  }
  if (typeof muatBankSoalDariSheet === "function") {
    muatBankSoalDariSheet();
  }
  if (typeof startVisitorTrackingLoop_ === "function") {
    startVisitorTrackingLoop_();
  }

  try {
    const rawSession = localStorage.getItem(examSessionStorageKey);
    if (rawSession) {
      const saved = JSON.parse(rawSession);
      const nowMs = Date.now();
      const isAkbarSession = saved && (saved.tryoutEventId ||
        String(saved.examModeLabel || "").indexOf("Tryout Akbar SKD") === 0);
      if (isAkbarSession) {
        // Resume Tryout Akbar lewat tombol Lanjutkan di kartunya (per username),
        // termasuk sesudah 22.19 selama belum deadline. Jangan hapus sesinya.
        showScreen("setup");
        if (typeof renderTryoutAkbarCard === "function") renderTryoutAkbarCard();
        return;
      }
      if (
        saved &&
        Array.isArray(saved.examQuestions) &&
        saved.examQuestions.length > 0 &&
        Number(saved.examEndTime || 0) > nowMs &&
        (!saved.username || !loggedUser?.username ||
          String(saved.username).toLowerCase() === String(loggedUser.username).toLowerCase())
      ) {
        if (confirm("Ditemukan sesi ujian yang belum selesai di browser ini. Lanjutkan ujian yang tersimpan?")) {
          examQuestions = saved.examQuestions;
          userAnswers = Array.isArray(saved.userAnswers) ? saved.userAnswers : new Array(examQuestions.length).fill(null);
          doubtFlags = Array.isArray(saved.doubtFlags) ? saved.doubtFlags : new Array(examQuestions.length).fill(false);
          questionDurations = Array.isArray(saved.questionDurations) ? saved.questionDurations : new Array(examQuestions.length).fill(0);
          currentIndex = Number(saved.currentIndex || 0);
          examActiveFilter = saved.examActiveFilter || "ALL";
          examEndTime = Number(saved.examEndTime);
          remainingSeconds = Math.max(1, Math.round((examEndTime - nowMs) / 1000));
          participantName = saved.participantName || loggedUser?.nama || "Peserta";
          participantEducation = saved.participantEducation || loggedUser?.pendidikan || "-";
          appliedFormation = saved.appliedFormation || "-";
          appliedInstitution = saved.appliedInstitution || "-";
          examModeLabel = saved.examModeLabel || "Reguler (100 Menit)";
          examStartedAt = Number(saved.examStartedAt || nowMs);
          isExamActive = true;

          const hpName = document.getElementById("headerParticipantName");
          const hpMode = document.getElementById("headerExamMode");
          if (hpName) hpName.textContent = participantName;
          if (hpMode) hpMode.textContent = examModeLabel;

          document.body.classList.add("exam-mode-active");
          if (typeof closeChatPanel === "function") {
            closeChatPanel();
          } else {
            const chatEl = document.getElementById("chatPanel");
            if (chatEl) chatEl.classList.add("hidden");
          }
          showScreen("exam");
          startTimerLoop();
          renderExamQuestion();
          return;
        } else {
          clearExamSessionState();
        }
      } else {
        clearExamSessionState();
      }
    }
  } catch (err) {
    clearExamSessionState();
  }

  showScreen("setup");
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", initializeAppOnLoad);
} else {
  initializeAppOnLoad();
}
