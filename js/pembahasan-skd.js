/* Pembahasan Soal SKD — menelusuri Bank Soal SKD yang sama dengan Arena SKD */
(function (global) {
  "use strict";
  var PAGE_SIZE = 10;
  var SUBTESTS = ["TWK", "TIU", "TKP"];

  function norm(s) { return String(s || "").toLowerCase(); }
  function subtestOf(q) { return String((q && q.subtest) || "").trim().toUpperCase(); }
  function filterQuestions(bank, subtest, keyword) {
    var kw = norm(keyword).trim();
    return (Array.isArray(bank) ? bank : []).filter(function (q) {
      if (subtest && subtest !== "SEMUA" && subtestOf(q) !== subtest) return false;
      if (!kw) return true;
      var hay = norm(q.category) + " " + norm(q.question) + " " +
        (Array.isArray(q.options) ? q.options.map(norm).join(" ") : "");
      return kw.split(/\s+/).every(function (w) { return hay.indexOf(w) !== -1; });
    });
  }
  function counts(bank) {
    var c = { TWK: 0, TIU: 0, TKP: 0, total: 0, kosong: { TWK: 0, TIU: 0, TKP: 0 } };
    (Array.isArray(bank) ? bank : []).forEach(function (q) {
      var s = subtestOf(q);
      if (SUBTESTS.indexOf(s) === -1) return;
      c[s]++; c.total++;
      if (!String(q.explanation || "").trim()) c.kosong[s]++;
    });
    return c;
  }
  function paginate(list, page, size) {
    size = size || PAGE_SIZE;
    var pages = Math.max(1, Math.ceil(list.length / size));
    var p = Math.min(Math.max(1, page || 1), pages);
    return { page: p, pages: pages, items: list.slice((p - 1) * size, p * size) };
  }
  function answerIndex(q) {
    if (subtestOf(q) === "TKP") {
      var scores = Array.isArray(q.scores) ? q.scores : [];
      var best = -1, bestScore = -Infinity;
      scores.forEach(function (s, i) { if (Number(s) > bestScore) { bestScore = Number(s); best = i; } });
      return best;
    }
    return typeof q.answer === "number" ? q.answer : -1;
  }

  function caraCepat(q) {
    var s = subtestOf(q), kat = norm(q && q.category), soal = norm(q && q.question);
    if (s === "TKP") return "Pilih tindakan paling aktif, jujur, melayani, dan sesuai aturan. Hindari pilihan yang aman untuk diri sendiri, berbagi kata sandi, titip absen, atau mengabaikan warga. Target ±45 detik.";
    if (/deret/.test(kat + soal)) return "Cek selisih antarangka dulu, lalu selisih kedua. Bila belum pola, cek kali/tambah bergantian. Target ±45 detik, lewat 60 detik tandai ragu dan lanjut.";
    if (/perbandingan|berbalik|senilai|pekerja|petugas|hari/.test(kat + soal)) return "Tentukan senilai atau berbalik nilai. Berbalik nilai: kalikan kondisi awal lalu bagi target. Sederhanakan sebelum mengalikan besar. Target ±45 detik.";
    if (/silogisme|semua|sebagian/.test(kat + soal)) return "Coret istilah tengah yang sama, jaga kata semua/sebagian persis. Kesimpulan tidak boleh lebih luas dari premis. Target ±40 detik.";
    if (/persen|untung|rugi|diskon|bunga/.test(kat + soal)) return "Ubah persen jadi pecahan sederhana (10%=1/10, 25%=1/4, 50%=1/2) lalu hitung dari nilai dasar yang ditanya. Target ±45 detik.";
    if (/analogi|sinonim|antonim|kata/.test(kat + soal)) return "Tentukan hubungan kata pertama dulu (fungsi, sebab-akibat, lawan, bagian-keseluruhan), lalu terapkan hubungan yang sama ke pilihan. Target ±35 detik.";
    if (s === "TWK") return "Cari kata kunci soal, eliminasi pilihan yang bertentangan dengan Pancasila, UUD 1945, atau aturan. Jangan pilih hanya karena terdengar paling patriotik. Target ±40 detik.";
    if (s === "TIU") return "Sederhanakan angka dan eliminasi pilihan mustahil sebelum hitung penuh. Lewat 60 detik: tandai ragu, lanjut, kembali bila sisa waktu.";
    return "Baca kata kunci, eliminasi pilihan yang jelas salah, lalu pilih yang paling sesuai. Target ±45 detik.";
  }
  global.PembahasanSKD = {
    PAGE_SIZE: PAGE_SIZE, SUBTESTS: SUBTESTS,
    filterQuestions: filterQuestions, counts: counts,
    paginate: paginate, answerIndex: answerIndex, subtestOf: subtestOf, caraCepat: caraCepat
  };

  if (typeof document === "undefined") return;

  var state = { bank: [], subtest: "TWK", keyword: "", page: 1, filtered: [], openIndex: -1 };
  var $ = function (id) { return document.getElementById(id); };
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  var LETTERS = ["A", "B", "C", "D", "E"];

  function renderCounts() {
    var c = counts(state.bank);
    SUBTESTS.forEach(function (s) {
      var el = $("count" + s);
      if (el) el.textContent = c[s].toLocaleString("id-ID") + " soal";
    });
    var total = $("totalSoal");
    if (total) total.textContent = c.total.toLocaleString("id-ID") + " soal SKD";
  }

  function renderList() {
    state.filtered = filterQuestions(state.bank, state.subtest, state.keyword);
    var pg = paginate(state.filtered, state.page);
    state.page = pg.page;
    var box = $("daftarSoal");
    if (!state.filtered.length) {
      box.innerHTML = '<div class="panel kosong">Tidak ada soal yang cocok. Coba kata kunci lain ya.</div>';
    } else {
      box.innerHTML = pg.items.map(function (q, i) {
        var idx = (pg.page - 1) * PAGE_SIZE + i;
        var preview = String(q.question || "").replace(/\s+/g, " ").slice(0, 140);
        return '<button type="button" class="soal-item" data-idx="' + idx + '">' +
          '<span class="badge">' + esc(subtestOf(q)) + '</span>' +
          '<span class="kategori">' + esc(q.category || "Umum") + '</span>' +
          '<span class="preview">' + esc(preview) + (String(q.question || "").length > 140 ? "…" : "") + '</span>' +
          '</button>';
      }).join("");
      Array.prototype.forEach.call(box.querySelectorAll(".soal-item"), function (btn) {
        btn.addEventListener("click", function () { openQuestion(Number(btn.dataset.idx)); });
      });
    }
    $("infoHalaman").textContent = state.filtered.length
      ? "Menampilkan " + pg.items.length + " dari " + state.filtered.length.toLocaleString("id-ID") +
        " soal • Halaman " + pg.page + " dari " + pg.pages
      : "";
    $("btnPrevPage").disabled = pg.page <= 1;
    $("btnNextPage").disabled = pg.page >= pg.pages;
    $("listView").classList.remove("hidden");
    $("detailView").classList.add("hidden");
  }

  function openQuestion(idx) {
    if (idx < 0 || idx >= state.filtered.length) return;
    state.openIndex = idx;
    var q = state.filtered[idx];
    var kunci = answerIndex(q);
    var isTkp = subtestOf(q) === "TKP";
    var media = (q.svg && typeof sanitizeQuestionMedia === "function")
      ? sanitizeQuestionMedia(q.svg) : "";
    var options = (Array.isArray(q.options) ? q.options : []).map(function (opt, i) {
      var benar = i === kunci;
      var skor = isTkp && Array.isArray(q.scores) ? q.scores[i] : null;
      return '<div class="opsi' + (benar ? " benar" : "") + '">' +
        '<b>' + LETTERS[i] + '.</b> ' + esc(opt) +
        (skor != null ? ' <span class="skor">Skor ' + esc(skor) + '</span>' : "") +
        (benar ? ' <span class="kunci-label">' + (isTkp ? "Skor tertinggi" : "Kunci jawaban") + '</span>' : "") +
        '</div>';
    }).join("");
    var pembahasan = String(q.explanation || "").trim();
    $("detailSoal").innerHTML =
      '<div class="detail-head"><span class="badge">' + esc(subtestOf(q)) + '</span>' +
      '<span class="kategori">' + esc(q.category || "Umum") + '</span>' +
      '<span class="posisi">Soal ' + (idx + 1) + ' dari ' + state.filtered.length + '</span></div>' +
      (media ? '<div class="media">' + media + '</div>' : "") +
      '<p class="pertanyaan">' + esc(q.question || "") + '</p>' +
      '<div class="opsi-list">' + options + '</div>' +
      '<div class="pembahasan"><h2>Pembahasan</h2><p>' +
      esc(pembahasan || "Pembahasan belum tersedia untuk soal ini.") + '</p></div>' +
      '<div class="pembahasan" style="background:#dbeafe;border-color:#fb923c"><h2>⚡ Cara Cepat Dek M</h2><p>' +
      esc(caraCepat(q)) + '</p><p style="margin-top:8px"><a href="belajar-skd.html">Modul singkat + Drill 45 detik Gratis</a></p></div>';
    $("btnPrevSoal").disabled = idx <= 0;
    $("btnNextSoal").disabled = idx >= state.filtered.length - 1;
    $("listView").classList.add("hidden");
    $("detailView").classList.remove("hidden");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function setSubtest(s) {
    state.subtest = s; state.page = 1;
    SUBTESTS.forEach(function (x) {
      var btn = $("tab" + x);
      if (btn) { btn.classList.toggle("active", x === s); btn.setAttribute("aria-pressed", x === s ? "true" : "false"); }
    });
    renderList();
  }

  function init() {
    var user = null;
    try {
      var raw = localStorage.getItem("cat_skd_logged_user_v1");
      user = raw ? JSON.parse(raw) : null;
    } catch (e) {}
    if (!user || !user.nama) {
      window.location.replace("./#pembahasan-skd");
      return;
    }
    SUBTESTS.forEach(function (s) {
      var btn = $("tab" + s);
      if (btn) btn.addEventListener("click", function () { setSubtest(s); });
    });
    var cari = $("cariSoal");
    var timer = null;
    cari.addEventListener("input", function () {
      clearTimeout(timer);
      timer = setTimeout(function () {
        state.keyword = cari.value; state.page = 1; renderList();
      }, 250);
    });
    $("btnPrevPage").addEventListener("click", function () { state.page--; renderList(); });
    $("btnNextPage").addEventListener("click", function () { state.page++; renderList(); });
    $("btnKembali").addEventListener("click", renderList);
    $("btnPrevSoal").addEventListener("click", function () { openQuestion(state.openIndex - 1); });
    $("btnNextSoal").addEventListener("click", function () { openQuestion(state.openIndex + 1); });

    var selesai = function () {
      state.bank = (typeof questionBank !== "undefined" && Array.isArray(questionBank)) ? questionBank : [];
      renderCounts();
      $("statusMuat").textContent = state.bank.length
        ? "Pilih subtes, cari kata kunci, lalu ketuk soal untuk melihat kunci dan pembahasannya."
        : "Bank soal belum bisa dimuat. Coba muat ulang halaman ini ya.";
      setSubtest("TWK");
    };
    if (typeof muatBankSoalDariSheet === "function") {
      Promise.resolve(muatBankSoalDariSheet()).then(selesai, selesai);
    } else { selesai(); }
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})(typeof window !== "undefined" ? window : globalThis);
