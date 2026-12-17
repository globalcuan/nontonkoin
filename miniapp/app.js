/*
 * NontonKoin — Telegram Mini App (pratinjau)
 *
 * Batas yang disengaja, jangan dihapus diam-diam:
 * 1. Saldo hanya hidup di localStorage HP pengguna. Siapa pun bisa
 *    mengubahnya, jadi angka ini tidak boleh dipakai membayar orang.
 *    Saldo sungguhan butuh backend yang memverifikasi HMAC initData
 *    Telegram, menyimpan buku besar koin, dan menerima postback iklan.
 * 2. initDataUnsafe di sini hanya untuk tampilan (nama, foto, kode
 *    referral). Namanya sendiri sudah memperingatkan: belum terverifikasi.
 * 3. Callback iklan di frontend cukup untuk memberi tahu pengguna, tetapi
 *    Monetag sendiri menyarankan postback server untuk memberi mata uang
 *    yang punya nilai ekonomi. Karena itu klaim di bawah tetap berlabel demo.
 */
(function () {
  "use strict";

  var config = window.NONTONKOIN_CONFIG || {};
  var rewards = config.rewards || { adView: 25, checkIn: 20, dailyMission: 30, referral: 100 };
  var dailyAdLimit = config.dailyAdLimit || 10;
  var missionAdTarget = config.missionAdTarget || 3;
  var simulationSeconds = config.simulationSeconds || 8;
  var withdrawMinimum = config.withdrawMinimum || 5000;
  var monetag = config.monetag || {};
  var adLive = Boolean(monetag.sdkSrc && monetag.zoneId);

  var tg = window.Telegram && window.Telegram.WebApp ? window.Telegram.WebApp : null;
  var inTelegram = Boolean(tg && tg.initData);
  var tgUser = (tg && tg.initDataUnsafe && tg.initDataUnsafe.user) || null;
  var startParam = (tg && tg.initDataUnsafe && tg.initDataUnsafe.start_param) || "";

  function $(id) { return document.getElementById(id); }
  function formatNumber(value) { return Number(value || 0).toLocaleString("id-ID"); }

  /* ---------- Identitas ---------- */
  function guestId() {
    var key = "nontonkoin_guest_id";
    var saved = null;
    try { saved = window.localStorage.getItem(key); } catch (e) { saved = null; }
    if (saved) return saved;
    saved = "tamu" + Math.random().toString(36).slice(2, 9);
    try { window.localStorage.setItem(key, saved); } catch (e) { /* mode privat */ }
    return saved;
  }

  var userId = tgUser && tgUser.id ? String(tgUser.id) : guestId();

  /* ---------- State lokal ---------- */
  function todayWib() {
    try {
      return new Intl.DateTimeFormat("en-CA", {
        timeZone: "Asia/Jakarta", year: "numeric", month: "2-digit", day: "2-digit"
      }).format(new Date());
    } catch (e) {
      return new Date().toISOString().slice(0, 10);
    }
  }

  function freshState() {
    return {
      version: 1,
      balance: 0,
      totalEarned: 0,
      history: [],
      daily: { date: todayWib(), checkIn: false, watches: 0, missionClaimed: false },
      referrer: null,
      createdAt: new Date().toISOString()
    };
  }

  var storageKey = "nontonkoin_miniapp_v1_" + userId;
  var state = freshState();

  function loadState() {
    try {
      var raw = window.localStorage.getItem(storageKey);
      if (raw) {
        var parsed = JSON.parse(raw);
        if (parsed && typeof parsed === "object") {
          state = Object.assign(freshState(), parsed);
          state.daily = Object.assign(freshState().daily, parsed.daily || {});
          if (!Array.isArray(state.history)) state.history = [];
        }
      }
    } catch (e) { state = freshState(); }

    if (state.daily.date !== todayWib()) {
      state.daily = { date: todayWib(), checkIn: false, watches: 0, missionClaimed: false };
    }
    // Aturan Julian (17 Des 2026): kalau tidak ada iklannya, koin jangan
    // masuk. Kredit simulasi lama dicabut, bukan dibiarkan di saldo.
    var simToday = 0;
    state.history = state.history.filter(function (entry) {
      var isSim = entry && /simulasi/i.test(entry.label || "");
      if (!isSim) return true;
      state.balance = Math.max(0, state.balance - (entry.amount || 0));
      state.totalEarned = Math.max(0, state.totalEarned - (entry.amount || 0));
      if (entry.at && entry.at.slice(0, 10) >= state.daily.date) simToday += 1;
      return false;
    });
    if (simToday) state.daily.watches = Math.max(0, state.daily.watches - simToday);
    // Kode pengajak hanya dicatat sekali, dan bukan bukti apa pun tanpa server.
    if (!state.referrer && /^ref_[A-Za-z0-9_-]{1,40}$/.test(startParam)) {
      var candidate = startParam.slice(4);
      if (candidate !== userId) state.referrer = candidate;
    }
    saveState();
  }

  function saveState() {
    try { window.localStorage.setItem(storageKey, JSON.stringify(state)); } catch (e) { /* penuh/privat */ }
  }

  function credit(amount, label) {
    state.balance += amount;
    state.totalEarned += amount;
    state.history.unshift({ label: label, amount: amount, at: new Date().toISOString(), status: "Demo" });
    state.history = state.history.slice(0, 100);
    saveState();
    render();
  }

  /* ---------- Telegram ---------- */
  function haptic(type) {
    if (tg && tg.HapticFeedback && tg.HapticFeedback.notificationOccurred) {
      tg.HapticFeedback.notificationOccurred(type || "success");
    }
  }

  var currentPage = "home";

  function syncTelegramButtons() {
    if (!tg) return;
    if (tg.BackButton) {
      if (currentPage === "home") tg.BackButton.hide(); else tg.BackButton.show();
    }
    if (tg.MainButton) {
      if (currentPage === "referral") {
        tg.MainButton.setText("Bagikan link referral");
        tg.MainButton.show();
      } else {
        tg.MainButton.hide();
      }
    }
  }

  function initTelegram() {
    if (tg && tg.colorScheme) document.documentElement.dataset.theme = tg.colorScheme;
    if (!tg) return;
    tg.ready();
    tg.expand();
    if (tg.setHeaderColor) { try { tg.setHeaderColor("secondary_bg_color"); } catch (e) { /* klien lama */ } }
    if (tg.onEvent) {
      tg.onEvent("themeChanged", function () {
        if (tg.colorScheme) document.documentElement.dataset.theme = tg.colorScheme;
      });
      tg.onEvent("backButtonClicked", function () { showPage("home"); });
      tg.onEvent("mainButtonClicked", function () { shareReferral(); });
    }
  }

  /* ---------- Navigasi ---------- */
  function showPage(name) {
    currentPage = name;
    ["home", "tasks", "referral", "withdraw", "history"].forEach(function (page) {
      $("page-" + page).classList.toggle("is-active", page === name);
    });
    Array.prototype.forEach.call(document.querySelectorAll(".tabbar button"), function (button) {
      button.classList.toggle("is-active", button.dataset.page === name);
    });
    window.scrollTo(0, 0);
    syncTelegramButtons();
  }

  var toastTimer = null;
  function toast(message) {
    var el = $("toast");
    el.textContent = message;
    el.hidden = false;
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(function () { el.hidden = true; }, 2600);
  }

  /* ---------- Referral ---------- */
  function referralLink() {
    var bot = (config.botUsername || "").replace(/^@/, "");
    if (!bot) return "";
    var base = "https://t.me/" + bot + (config.appShortName ? "/" + config.appShortName : "");
    return base + "?startapp=ref_" + encodeURIComponent(userId);
  }

  function shareReferral() {
    var link = referralLink();
    var text = "Aku lagi nyoba NontonKoin di Telegram: tonton iklan, kumpulkan koin. Masih versi pratinjau, jadi saldonya belum bisa ditarik.";
    var url = "https://t.me/share/url?url=" + encodeURIComponent(link) + "&text=" + encodeURIComponent(text);
    if (tg && tg.openTelegramLink && inTelegram) tg.openTelegramLink(url);
    else window.open(url, "_blank", "noopener");
  }

  function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () { toast("Link referral tersalin."); }, function () { fallbackCopy(); });
    } else fallbackCopy();
    function fallbackCopy() {
      var input = $("referralLink");
      input.select();
      input.setSelectionRange(0, input.value.length);
      toast("Link ditandai — salin manual ya.");
    }
  }

  /* ---------- Iklan ---------- */
  var monetagReady = false;

  function loadMonetag() {
    if (!adLive) return;
    var script = document.createElement("script");
    script.src = monetag.sdkSrc;
    script.dataset.zone = String(monetag.zoneId);
    script.dataset.sdk = "show_" + monetag.zoneId;
    script.async = true;
    script.onload = function () { monetagReady = typeof window["show_" + monetag.zoneId] === "function"; render(); };
    script.onerror = function () { monetagReady = false; render(); };
    document.head.appendChild(script);
  }

  function quotaLeft() { return Math.max(0, dailyAdLimit - state.daily.watches); }

  function finishWatch(label) {
    state.daily.watches += 1;
    credit(rewards.adView, label);
    haptic("success");
    toast("+" + formatNumber(rewards.adView) + " koin demo masuk ke saldo lokal.");
  }

  function showRealAd() {
    var show = window["show_" + monetag.zoneId];
    if (typeof show !== "function") { toast("Iklan belum siap. Coba lagi sebentar lagi."); return; }
    var button = $("watchButton");
    button.disabled = true;
    button.textContent = "Memuat…";
    // ymid unik per tayangan: inilah kunci yang nanti dipakai backend
    // mencocokkan postback Monetag dan menolak klaim ganda.
    var ymid = userId + "_" + Date.now() + "_" + Math.random().toString(36).slice(2, 8);
    show({ ymid: ymid, requestVar: "tombol_tonton" }).then(function (result) {
      button.disabled = false;
      if (result && result.reward_event_type === "valued") {
        finishWatch("Iklan rewarded selesai");
      } else if (result && result.reward_event_type === "non_valued") {
        toast("Iklan tampil, tapi jaringan tidak menghitungnya berbayar. Koin tidak ditambah.");
        render();
      } else {
        // Zone tanpa reward postback tidak mengembalikan data. Jangan
        // mengarang keberhasilan yang tidak dikonfirmasi.
        toast("Iklan selesai, tapi jaringannya tidak mengirim konfirmasi. Koin tidak ditambah.");
        render();
      }
    }).catch(function () {
      button.disabled = false;
      toast("Iklan tidak tersedia saat ini.");
      render();
    });
  }

  var simTimer = null;
  var simElapsed = 0;
  var simLast = 0;
  var simDone = false;

  function renderSimulation() {
    var total = simulationSeconds * 1000;
    var capped = Math.min(simElapsed, total);
    $("adProgress").style.width = (capped / total * 100) + "%";
    $("adTimer").textContent = Math.floor(capped / 1000) + " / " + simulationSeconds + " detik";
  }

  function stopSimulation() {
    window.clearInterval(simTimer);
    simTimer = null;
    $("adModal").hidden = true;
  }

  function showSimulation() {
    simElapsed = 0;
    simDone = false;
    simLast = Date.now();
    $("adClaimButton").disabled = true;
    $("adModalTitle").textContent = "Simulasi iklan NontonKoin";
    $("adModalText").textContent = "Tunggu sampai selesai. Ini bukan iklan sungguhan dan tidak menghasilkan uang.";
    $("adModal").hidden = false;
    renderSimulation();
    simTimer = window.setInterval(function () {
      var now = Date.now();
      if (!document.hidden) simElapsed += now - simLast;
      simLast = now;
      renderSimulation();
      if (simElapsed >= simulationSeconds * 1000 && !simDone) {
        simDone = true;
        window.clearInterval(simTimer);
        simTimer = null;
        $("adModalTitle").textContent = "Simulasi selesai";
        $("adModalText").textContent = "Beginilah alurnya nanti: klaim baru terbuka setelah tontonan tuntas.";
        $("adClaimButton").disabled = false;
        haptic("success");
      }
    }, 100);
  }

  /* ---------- Render ---------- */
  function taskRows() {
    return [
      {
        done: state.daily.checkIn,
        title: "Check-in harian",
        detail: state.daily.checkIn ? "Sudah diambil hari ini" : "Ambil bonus harianmu di Beranda",
        reward: "+" + formatNumber(rewards.checkIn)
      },
      {
        done: state.daily.watches >= missionAdTarget,
        title: "Selesaikan " + missionAdTarget + " tontonan",
        detail: state.daily.watches + " dari " + missionAdTarget + " selesai hari ini",
        reward: "Misi"
      },
      {
        done: state.daily.missionClaimed,
        title: "Klaim bonus misi",
        detail: state.daily.missionClaimed ? "Sudah diklaim hari ini" : "Terbuka setelah check-in dan " + missionAdTarget + " tontonan",
        reward: "+" + formatNumber(rewards.dailyMission)
      },
      {
        done: false,
        title: "Ajak seorang teman",
        detail: "Bonus referral menunggu backend, jadi belum dihitung",
        reward: "+" + formatNumber(rewards.referral)
      }
    ];
  }

  function renderTasks(element, rows) {
    element.innerHTML = "";
    rows.forEach(function (row) {
      var li = document.createElement("li");
      var tick = document.createElement("span");
      tick.className = "tick" + (row.done ? " done" : "");
      tick.textContent = "✓";
      var body = document.createElement("div");
      body.className = "task-body";
      var title = document.createElement("strong");
      title.textContent = row.title;
      var detail = document.createElement("small");
      detail.textContent = row.detail;
      body.appendChild(title);
      body.appendChild(detail);
      var reward = document.createElement("span");
      reward.className = "reward";
      reward.textContent = row.reward;
      li.appendChild(tick);
      li.appendChild(body);
      li.appendChild(reward);
      element.appendChild(li);
    });
  }

  function render() {
    var percent = Math.min(100, Math.round(state.balance / withdrawMinimum * 100));
    $("balanceValue").textContent = formatNumber(state.balance);
    $("withdrawBalance").textContent = formatNumber(state.balance);
    $("progressBar").style.width = percent + "%";
    $("withdrawBar").style.width = percent + "%";
    $("progressPercent").textContent = percent + "%";
    $("progressText").textContent = state.balance >= withdrawMinimum
      ? "Ambang demo tercapai, penarikan belum dibuka"
      : "Kurang " + formatNumber(withdrawMinimum - state.balance) + " koin demo lagi";

    var checkIn = $("checkInButton");
    checkIn.disabled = state.daily.checkIn;
    checkIn.textContent = state.daily.checkIn ? "Check-in selesai" : "Check-in +" + formatNumber(rewards.checkIn);

    var left = quotaLeft();
    $("quotaText").textContent = left
      ? "Kuota hari ini: " + state.daily.watches + " dari " + dailyAdLimit + " tontonan terpakai."
      : "Kuota tontonan hari ini habis. Kembali lagi besok setelah tengah malam WIB.";
    $("mainAdTitle").textContent = adLive ? "Iklan rewarded Monetag" : "Iklan belum tersedia";
    $("mainAdText").textContent = adLive
      ? (monetagReady ? "Koin demo hanya masuk bila jaringan mengonfirmasi tayangannya berbayar" : "Memuat jaringan iklan…")
      : "Koin hanya masuk dari iklan sungguhan yang dikonfirmasi berbayar.";

    var watch = $("watchButton");
    watch.disabled = !left || !adLive || !monetagReady;
    watch.textContent = left ? "Tonton" : "Habis";

    var missionReady = state.daily.checkIn && state.daily.watches >= missionAdTarget && !state.daily.missionClaimed;
    var mission = $("missionButton");
    mission.disabled = !missionReady;
    mission.textContent = state.daily.missionClaimed
      ? "Bonus misi sudah diklaim"
      : "Klaim bonus misi +" + formatNumber(rewards.dailyMission);

    renderTasks($("missionSummary"), taskRows().slice(0, 3));
    renderTasks($("taskList"), taskRows());

    $("referralLink").value = referralLink();
    if (state.referrer) {
      $("referrerHint").hidden = false;
      $("referrerHint").textContent = "Kamu membuka app ini dari link teman. Kodenya tersimpan di HP ini dan akan dikirim ke server begitu backend hidup.";
    }

    var withdraw = $("withdrawButton");
    withdraw.disabled = true;
    if (!config.backendLive) {
      withdraw.textContent = "Penarikan belum dibuka";
      $("withdrawHint").textContent = state.balance >= withdrawMinimum
        ? "Saldomu sudah melewati ambang, tetapi ini masih koin demo di HP. Belum ada yang bisa dibayarkan."
        : "Butuh " + formatNumber(withdrawMinimum) + " koin, dan backend harus hidup dulu sebelum pengajuan apa pun diterima.";
    }

    var list = $("historyList");
    list.innerHTML = "";
    $("historyEmpty").hidden = state.history.length > 0;
    state.history.forEach(function (item) {
      var li = document.createElement("li");
      var body = document.createElement("div");
      body.className = "task-body";
      var title = document.createElement("strong");
      title.textContent = item.label;
      var when = document.createElement("small");
      try {
        when.textContent = new Intl.DateTimeFormat("id-ID", {
          timeZone: "Asia/Jakarta", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit"
        }).format(new Date(item.at)) + " WIB";
      } catch (e) { when.textContent = item.at; }
      body.appendChild(title);
      body.appendChild(when);
      var amount = document.createElement("span");
      amount.className = "history-amount";
      amount.textContent = "+" + formatNumber(item.amount);
      var status = document.createElement("small");
      status.textContent = item.status || "Demo";
      amount.appendChild(status);
      li.appendChild(body);
      li.appendChild(amount);
      list.appendChild(li);
    });
  }

  function renderUser() {
    if (tgUser) {
      $("userName").textContent = [tgUser.first_name, tgUser.last_name].filter(Boolean).join(" ") || tgUser.username || "Pengguna Telegram";
      if (tgUser.photo_url) {
        $("userPhoto").src = tgUser.photo_url;
        $("userPhoto").hidden = false;
      }
    } else {
      $("userName").textContent = "Tamu";
      $("previewText").textContent = "Dibuka di luar Telegram, jadi kamu masuk sebagai tamu. Koin demo tetap tersimpan di browser ini saja dan belum bisa ditarik.";
    }
    if (adLive) {
      $("previewText").textContent = "Iklan sudah tersambung, tetapi koin masih tersimpan di HP ini saja. Penarikan dibuka setelah saldo pindah ke server.";
    }
  }

  /* ---------- Kejadian ---------- */
  Array.prototype.forEach.call(document.querySelectorAll(".tabbar button"), function (button) {
    button.addEventListener("click", function () { showPage(button.dataset.page); });
  });
  Array.prototype.forEach.call(document.querySelectorAll("[data-goto]"), function (button) {
    button.addEventListener("click", function () { showPage(button.dataset.goto); });
  });

  $("checkInButton").addEventListener("click", function () {
    if (state.daily.checkIn) return;
    state.daily.checkIn = true;
    credit(rewards.checkIn, "Check-in harian");
    haptic("success");
    toast("Check-in berhasil. +" + formatNumber(rewards.checkIn) + " koin demo.");
  });

  $("missionButton").addEventListener("click", function () {
    if (!(state.daily.checkIn && state.daily.watches >= missionAdTarget) || state.daily.missionClaimed) return;
    state.daily.missionClaimed = true;
    credit(rewards.dailyMission, "Bonus misi harian");
    haptic("success");
    toast("Misi hari ini tuntas. +" + formatNumber(rewards.dailyMission) + " koin demo.");
  });

  $("watchButton").addEventListener("click", function () {
    if (!quotaLeft()) return;
    if (adLive) showRealAd(); else toast("Iklan belum tersedia, jadi koin tidak ditambah.");
  });

  $("adCancelButton").addEventListener("click", function () {
    stopSimulation();
    if (!simDone) toast("Simulasi ditutup sebelum selesai, jadi tidak ada koin.");
  });

  $("adClaimButton").addEventListener("click", function () {
    if (!simDone) return;
    stopSimulation();
    toast("Simulasi tidak memberi koin. Koin hanya dari iklan sungguhan.");
  });

  $("copyReferralButton").addEventListener("click", function () { copyText(referralLink()); });
  $("shareReferralButton").addEventListener("click", shareReferral);

  $("resetButton").addEventListener("click", function () {
    var message = "Hapus saldo dan riwayat demo di HP ini?";
    function doReset() {
      var referrer = state.referrer;
      state = freshState();
      state.referrer = referrer;
      saveState();
      render();
      toast("Data demo sudah direset.");
    }
    if (tg && tg.showConfirm && inTelegram) tg.showConfirm(message, function (ok) { if (ok) doReset(); });
    else if (window.confirm(message)) doReset();
  });

  document.addEventListener("visibilitychange", function () {
    // Timer simulasi berhenti saat app tidak terlihat, sama seperti
    // validasi yang nanti dipakai iklan sungguhan.
    simLast = Date.now();
    if (!document.hidden && state.daily.date !== todayWib()) {
      state.daily = { date: todayWib(), checkIn: false, watches: 0, missionClaimed: false };
      saveState();
      render();
    }
  });

  initTelegram();
  loadState();
  renderUser();
  loadMonetag();
  render();
  syncTelegramButtons();
})();
