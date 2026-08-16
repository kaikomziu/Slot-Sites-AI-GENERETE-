// =========================================================
// 目押しマスター — Slot Timing Practice
// =========================================================
(() => {
  "use strict";

  /* ---------- symbol definitions ---------- */
  const SYMBOLS = [
    { id: "seven",  ch: "7",   cls: "seven" },
    { id: "bar",    ch: "BAR", cls: "bar"   },
    { id: "cherry", ch: "🍒" },
    { id: "grape",  ch: "🍇" },
    { id: "bell",   ch: "🔔" },
    { id: "gem",    ch: "💎" },
    { id: "star",   ch: "⭐" },
    { id: "lemon",  ch: "🍋" },
  ];
  const PATTERN_LEN = 21;
  const MIN_TARGET_APPEAR = 3; // 難易度を下げるため、狙う絵柄は必ず3回以上出現させる

  // 難易度ごとの設定: speed=1秒あたりに流れるコマ数 / pullIn=判定の引き込み幅(コマ単位、片側)
  const DIFFICULTY = {
    easy:   { speed: 4,  pullIn: 1.6  },
    normal: { speed: 6,  pullIn: 1.15 },
    hard:   { speed: 9,  pullIn: 0.75 },
    oni:    { speed: 13, pullIn: 0.45 },
  };

  /* ---------- state ---------- */
  const REEL_COUNT = 3;
  let symbolsPerSec = DIFFICULTY.normal.speed;
  let currentDiffKey = "normal";
  let soundEnabled = true;
  let score = 0;
  let combo = 0;
  let roundPointsAccum = 0;
  let currentTarget = null;
  let roundActive = false;
  let audioCtx = null;

  const reels = Array.from({ length: REEL_COUNT }, () => ({
    pattern: [],
    stripEl: null,
    windowEl: null,
    offset: 0,
    cellH: 132,
    spinning: false,
    stopped: false,
    landed: null,
    grade: null,
    snapAnim: null, // {from,to,start,dur}
  }));

  /* =========================================================
     Cookie 永続化（実績・生涯スタッツ・レベル）
     ========================================================= */
  const COOKIE_KEY = "mejioshi_stats_v1";

  function setCookie(name, value, days = 730) {
    const d = new Date();
    d.setTime(d.getTime() + days * 24 * 60 * 60 * 1000);
    document.cookie = `${name}=${encodeURIComponent(value)};expires=${d.toUTCString()};path=/;SameSite=Lax`;
  }
  function getCookie(name) {
    const m = document.cookie.match(new RegExp("(?:^|; )" + name + "=([^;]*)"));
    return m ? decodeURIComponent(m[1]) : null;
  }

  function defaultStats() {
    return {
      totalSpins: 0,
      totalStops: 0,
      totalPerfect: 0,
      totalGreat: 0,
      totalGood: 0,
      totalMiss: 0,
      totalJackpot: 0,
      perfectTripleCount: 0,
      bestCombo: 0,
      bestScore: 0,
      lifetimeScore: 0,
      xp: 0,
      diffPlays: { easy: 0, normal: 0, hard: 0, oni: 0 },
      diffJackpots: { easy: 0, normal: 0, hard: 0, oni: 0 },
      achievements: [],
    };
  }

  function loadStats() {
    let stats = null;
    const raw = getCookie(COOKIE_KEY);
    if (raw) {
      try { stats = JSON.parse(raw); } catch (e) { stats = null; }
    }
    if (!stats) {
      stats = defaultStats();
      // 旧バージョン(localStorage)からベストスコアを引き継ぐ
      const oldBest = Number(localStorage.getItem("mejioshi_best") || 0);
      if (oldBest > 0) stats.bestScore = oldBest;
    }
    stats = Object.assign(defaultStats(), stats);
    stats.diffPlays = Object.assign({ easy: 0, normal: 0, hard: 0, oni: 0 }, stats.diffPlays || {});
    stats.diffJackpots = Object.assign({ easy: 0, normal: 0, hard: 0, oni: 0 }, stats.diffJackpots || {});
    stats.achievements = stats.achievements || [];
    return stats;
  }

  let stats = loadStats();
  function saveStats() { setCookie(COOKIE_KEY, JSON.stringify(stats)); }

  /* ---------- level / XP ---------- */
  function levelForXp(xp) { return Math.max(1, Math.floor(Math.sqrt(xp / 40)) + 1); }
  function xpForLevel(lv) { return 40 * Math.pow(lv - 1, 2); }
  function xpProgress(xp) {
    const lv = levelForXp(xp);
    const cur = xp - xpForLevel(lv);
    const need = xpForLevel(lv + 1) - xpForLevel(lv);
    return { lv, cur, need, pct: Math.max(0, Math.min(100, Math.round((cur / need) * 100))) };
  }
  const TITLES = [
    "見習いプレイヤー", "リール見習い", "目押し修行中", "コンボハンター", "ペイライン職人",
    "目押しエキスパート", "ジャックポッター", "リールマイスター", "伝説の目押し師", "目押しの神",
  ];
  function titleForLevel(lv) { return TITLES[Math.min(TITLES.length - 1, Math.floor((lv - 1) / 3))]; }

  function addXp(amount) {
    const before = levelForXp(stats.xp);
    stats.xp += amount;
    const after = levelForXp(stats.xp);
    if (after > before) queueLevelUp(after);
    updatePlayerUI();
  }

  /* =========================================================
     実績定義
     ========================================================= */
  const ACHIEVEMENTS = [
    { id: "first_spin",   icon: "🎬", title: "始まりの一歩",     desc: "レバーを引いてゲームをスタートする",             target: 1,     get: s => s.totalSpins },
    { id: "spins_10",     icon: "🔄", title: "常連さん",         desc: "合計10回スピンする",                             target: 10,    get: s => s.totalSpins },
    { id: "spins_50",     icon: "🔁", title: "スロット中毒",     desc: "合計50回スピンする",                             target: 50,    get: s => s.totalSpins },
    { id: "spins_200",    icon: "🌀", title: "回転の化身",       desc: "合計200回スピンする",                            target: 200,   get: s => s.totalSpins },
    { id: "first_perfect",icon: "💫", title: "会心の一押し",     desc: "PERFECT判定を1回出す",                          target: 1,     get: s => s.totalPerfect },
    { id: "perfect_50",   icon: "✨", title: "精密機械",         desc: "PERFECT判定を合計50回出す",                     target: 50,    get: s => s.totalPerfect },
    { id: "perfect_triple",icon:"🌈", title: "トリプルパーフェクト", desc: "3リール全てPERFECTで揃える",                target: 1,     get: s => s.perfectTripleCount },
    { id: "first_jackpot",icon: "🎉", title: "初ジャックポット", desc: "JACKPOTを1回出す",                              target: 1,     get: s => s.totalJackpot },
    { id: "jackpot_10",   icon: "🏆", title: "常勝の腕",         desc: "JACKPOTを合計10回出す",                         target: 10,    get: s => s.totalJackpot },
    { id: "jackpot_50",   icon: "👑", title: "ジャックポット王", desc: "JACKPOTを合計50回出す",                         target: 50,    get: s => s.totalJackpot },
    { id: "combo_5",      icon: "🔥", title: "5連続ヒット",      desc: "コンボを5以上つなげる",                         target: 5,     get: s => s.bestCombo },
    { id: "combo_10",     icon: "🔥", title: "コンボマスター",   desc: "コンボを10以上つなげる",                        target: 10,    get: s => s.bestCombo },
    { id: "combo_20",     icon: "⚡", title: "無双コンボ",       desc: "コンボを20以上つなげる",                        target: 20,    get: s => s.bestCombo },
    { id: "combo_30",     icon: "☄️", title: "止まらぬ勢い",     desc: "コンボを30以上つなげる",                        target: 30,    get: s => s.bestCombo },
    { id: "oni_jackpot",  icon: "😈", title: "鬼を制す",         desc: "難易度「鬼」でJACKPOTを出す",                   target: 1,     get: s => s.diffJackpots.oni },
    { id: "all_diff_jackpot",icon:"🎯", title:"全難易度制覇",   desc: "EASY / NORMAL / HARD / 鬼 全てでJACKPOTを出す", target: 4,     get: s => ["easy","normal","hard","oni"].filter(k => s.diffJackpots[k] > 0).length },
    { id: "score_10000",  icon: "💰", title: "百戦錬磨",         desc: "生涯獲得スコア 10,000pt 到達",                  target: 10000, get: s => s.lifetimeScore },
    { id: "score_100000", icon: "💎", title: "伝説の記録",       desc: "生涯獲得スコア 100,000pt 到達",                 target: 100000,get: s => s.lifetimeScore },
    { id: "level_10",     icon: "🌟", title: "レベル10到達",     desc: "プレイヤーレベル10に到達する",                  target: 10,    get: s => levelForXp(s.xp) },
    { id: "level_25",     icon: "👑", title: "頂点への道",       desc: "プレイヤーレベル25に到達する",                  target: 25,    get: s => levelForXp(s.xp) },
  ];

  function checkAchievements() {
    const newly = [];
    ACHIEVEMENTS.forEach(a => {
      if (stats.achievements.includes(a.id)) return;
      if (a.get(stats) >= a.target) { stats.achievements.push(a.id); newly.push(a); }
    });
    if (newly.length) {
      stats.xp += newly.length * 50;
      saveStats();
      updatePlayerUI();
      newly.forEach((a, i) => setTimeout(() => showAchievementToast(a), i * 450));
      refreshMarquee();
      // ボーナスXPで新たな実績（レベル系）が解除される可能性があるため再チェック
      setTimeout(checkAchievements, newly.length * 450 + 100);
    }
  }

  /* ---------- dom refs ---------- */
  const $ = (sel) => document.querySelector(sel);
  const scoreVal = $("#scoreVal");
  const bestVal = $("#bestVal");
  const comboVal = $("#comboVal");
  const comboChip = $(".combo-chip");
  const targetSymbolEl = $("#targetSymbol");
  const targetHintEl = $("#targetHint");
  const leverBtn = $("#leverBtn");
  const soundBtn = $("#soundBtn");
  const diffBtns = document.querySelectorAll(".diff-btn");
  const resultBanner = $("#resultBanner");
  const cabinet = $(".cabinet");
  const particleLayer = $("#particleLayer");
  const toastLayer = $("#toastLayer");
  const levelVal = $("#levelVal");
  const titleVal = $("#titleVal");
  const xpFill = $("#xpFill");
  const achBtn = $("#achBtn");
  const achModal = $("#achModal");
  const achClose = $("#achClose");
  const achGrid = $("#achGrid");
  const modalStatsGrid = $("#modalStatsGrid");
  const marqueeTrack = $("#marqueeTrack");
  const levelupBanner = $("#levelupBanner");
  const cabinetLights = $("#cabinetLights");
  const ambientLayer = $("#ambientLayer");

  reels.forEach((r, i) => {
    r.stripEl = document.getElementById("strip" + i);
    r.windowEl = document.querySelector(`.reel-window[data-reel="${i}"]`);
  });
  const stopBtns = [0, 1, 2].map((i) => document.getElementById("stop" + i));
  const judgeBadges = [0, 1, 2].map((i) => document.getElementById("judge" + i));

  /* ---------- utils ---------- */
  function rand(n) { return Math.floor(Math.random() * n); }
  function shuffle(arr) {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = rand(i + 1);
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  }
  function easeOutCubic(t) { return 1 - Math.pow(1 - t, 3); }

  function buildPattern(forceInclude) {
    const bag = [];
    const repeats = Math.ceil(PATTERN_LEN / SYMBOLS.length) + 1;
    for (let r = 0; r < repeats; r++) SYMBOLS.forEach((s) => bag.push(s));
    shuffle(bag);
    let pat = bag.slice(0, PATTERN_LEN);
    for (let i = 1; i < pat.length; i++) {
      if (pat[i].id === pat[i - 1].id) {
        const swapWith = (i + 3) % pat.length;
        [pat[i], pat[swapWith]] = [pat[swapWith], pat[i]];
      }
    }
    if (forceInclude) {
      let count = pat.filter((s) => s.id === forceInclude.id).length;
      let guard = 0;
      while (count < MIN_TARGET_APPEAR && guard < 60) {
        const idx = rand(pat.length);
        if (pat[idx].id !== forceInclude.id) { pat[idx] = forceInclude; count++; }
        guard++;
      }
    }
    return pat;
  }

  function cellMarkup(sym) {
    const cls = sym.cls ? ` ${sym.cls}` : "";
    return `<div class="symbol-cell${cls}">${sym.ch}</div>`;
  }

  function renderReel(i) {
    const r = reels[i];
    const html = r.pattern.map(cellMarkup).join("") + r.pattern.map(cellMarkup).join("");
    r.stripEl.innerHTML = html;
    requestAnimationFrame(() => {
      const first = r.stripEl.children[0];
      if (first) r.cellH = first.getBoundingClientRect().height;
    });
  }

  /* ---------- target ---------- */
  function pickTarget() {
    currentTarget = SYMBOLS[rand(SYMBOLS.length)];
    const cls = currentTarget.cls ? ` ${currentTarget.cls}` : "";
    targetSymbolEl.className = `target-symbol${cls}`;
    targetSymbolEl.textContent = currentTarget.ch;
    targetSymbolEl.style.animation = "none";
    void targetSymbolEl.offsetWidth;
    targetSymbolEl.style.animation = "";
  }

  /* ---------- round flow ---------- */
  function startRound() {
    if (roundActive) return;
    roundActive = true;
    roundPointsAccum = 0;
    pickTarget();
    targetHintEl.textContent = "ボタンでリールを止めよう！";
    resultBanner.className = "result-banner";
    resultBanner.textContent = "";

    reels.forEach((r, i) => {
      r.pattern = buildPattern(currentTarget);
      renderReel(i);
      r.offset = rand(500);
      r.spinning = true;
      r.stopped = false;
      r.landed = null;
      r.grade = null;
      r.snapAnim = null;
      stopBtns[i].disabled = false;
      stopBtns[i].classList.remove("pressed");
      judgeBadges[i].className = "judge-badge";
      judgeBadges[i].textContent = "";
    });

    leverBtn.disabled = true;
    leverBtn.classList.add("spinning");

    stats.totalSpins++;
    stats.diffPlays[currentDiffKey]++;
    saveStats();
    checkAchievements();
  }

  function allStopped() { return reels.every((r) => r.stopped); }

  function resolveRoundIfDone() {
    if (!allStopped()) return;
    setTimeout(() => {
      const hits = reels.filter((r) => r.landed && r.landed.id === currentTarget.id).length;
      if (hits === REEL_COUNT) {
        score += 1500;
        roundPointsAccum += 1500;
        stats.totalJackpot++;
        stats.diffJackpots[currentDiffKey]++;
        if (reels.every((r) => r.grade === "PERFECT")) stats.perfectTripleCount++;
        showBanner("JACKPOT!!", "show-jackpot");
        spawnConfetti(70);
        flashScreen();
        playJackpot();
        targetHintEl.textContent = "パーフェクト揃い！次のラウンドへ";
      } else if (hits > 0) {
        targetHintEl.textContent = `${hits}/3 ヒット。惜しい！`;
      } else {
        showBanner("MISS...", "show-fail");
        targetHintEl.textContent = "残念、次はタイミングを合わせよう";
      }

      stats.lifetimeScore += roundPointsAccum;
      addXp(hits === REEL_COUNT ? 80 : 0);
      updateStats();
      saveStats();
      checkAchievements();
      refreshMarquee();

      roundActive = false;
      leverBtn.disabled = false;
      leverBtn.classList.remove("spinning");
    }, 220);
  }

  function showBanner(text, cls) {
    resultBanner.textContent = text;
    resultBanner.className = "result-banner " + cls;
  }

  function flashScreen() {
    const flash = document.createElement("div");
    flash.className = "screen-flash";
    document.body.appendChild(flash);
    setTimeout(() => flash.remove(), 500);
  }

  /* ---------- landing / pull-in logic ----------
     本物のスロットの「引き込み」のように、押したタイミングが多少前後しても
     近くにTARGETの絵柄があればそちらへ引き込んで揃える。
     難易度が低いほど引き込み幅（pullIn）が広く、簡単になる。
  --------------------------------------------------- */
  function findLanding(r, rawOffset, targetId, pullIn) {
    const H = r.cellH, N = r.pattern.length;
    const idxRaw = rawOffset / H;
    const centerRound = Math.round(idxRaw);
    const range = Math.max(1, Math.ceil(pullIn));
    let best = null;
    for (let k = -range; k <= range; k++) {
      const contIdx = centerRound + k;
      const dist = Math.abs(idxRaw - contIdx);
      if (dist > pullIn) continue;
      const patIdx = (((contIdx + 1) % N) + N) % N; // +1 = ペイライン(中央列)は基準コマの1つ後ろ
      if (r.pattern[patIdx].id === targetId) {
        if (!best || dist < best.dist) best = { contIdx, patIdx, dist };
      }
    }
    return best;
  }

  function stopReel(i) {
    const r = reels[i];
    if (!r.spinning || r.stopped) return;
    playClick();

    const H = r.cellH;
    const N = r.pattern.length;
    const rawOffset = r.offset;
    const pullIn = (DIFFICULTY[currentDiffKey] || DIFFICULTY.normal).pullIn;

    const hit = findLanding(r, rawOffset, currentTarget.id, pullIn);
    let idx, targetOffset, isHit, precision;
    if (hit) {
      idx = hit.patIdx;
      targetOffset = hit.contIdx * H;
      isHit = true;
      precision = hit.dist / pullIn; // 0=ど真ん中 〜 1=引き込み限界
    } else {
      const centerRound = Math.round(rawOffset / H);
      idx = (((centerRound + 1) % N) + N) % N;
      targetOffset = centerRound * H;
      isHit = false;
      precision = 1;
    }

    r.spinning = false;
    r.stopped = true;
    r.landed = r.pattern[idx];
    r.snapAnim = { from: rawOffset, to: targetOffset, start: performance.now(), dur: 150 };

    stopBtns[i].disabled = true;
    stopBtns[i].classList.add("pressed");

    let grade, points;
    if (!isHit) {
      grade = "MISS"; points = 0; combo = 0;
      cabinet.classList.remove("shake"); void cabinet.offsetWidth; cabinet.classList.add("shake");
      playJudge("miss");
      stats.totalMiss++;
    } else {
      if (precision < 0.3) { grade = "PERFECT"; points = 1000; playJudge("perfect"); stats.totalPerfect++; }
      else if (precision < 0.65) { grade = "GREAT"; points = 700; playJudge("great"); stats.totalGreat++; }
      else { grade = "GOOD"; points = 400; playJudge("good"); stats.totalGood++; }
      combo++;
      stats.bestCombo = Math.max(stats.bestCombo, combo);
      updateComboHeat();
      spawnBurstAt(stopBtns[i], grade);
    }
    r.grade = grade;
    stats.totalStops++;

    const gained = Math.round(points * (1 + Math.min(combo, 10) * 0.1));
    score += gained;
    roundPointsAccum += gained;
    addXp(!isHit ? 2 : (grade === "PERFECT" ? 30 : grade === "GREAT" ? 18 : 10));

    showJudge(i, grade);
    updateStats();
    resolveRoundIfDone();
  }

  function showJudge(i, grade) {
    const el = judgeBadges[i];
    el.className = "judge-badge show " + grade.toLowerCase();
    el.textContent = grade;
  }

  function updateComboHeat() {
    comboChip.classList.remove("heat-1", "heat-2", "heat-3", "heat-4");
    if (combo >= 20) comboChip.classList.add("heat-4");
    else if (combo >= 10) comboChip.classList.add("heat-3");
    else if (combo >= 5) comboChip.classList.add("heat-2");
    else if (combo >= 1) comboChip.classList.add("heat-1");
  }

  function updateStats() {
    scoreVal.textContent = score;
    comboVal.textContent = combo;
    if (combo === 0) comboChip.classList.remove("heat-1", "heat-2", "heat-3", "heat-4");
    comboChip.classList.remove("pulse");
    void comboChip.offsetWidth;
    comboChip.classList.add("pulse");
    stats.bestScore = Math.max(stats.bestScore, score);
    bestVal.textContent = stats.bestScore;
  }

  function updatePlayerUI() {
    const { lv, pct } = xpProgress(stats.xp);
    levelVal.textContent = lv;
    titleVal.textContent = titleForLevel(lv);
    xpFill.style.width = pct + "%";
    bestVal.textContent = stats.bestScore;
  }

  function queueLevelUp(newLevel) {
    setTimeout(() => {
      levelupBanner.textContent = `LEVEL UP! Lv.${newLevel}`;
      levelupBanner.className = "levelup-banner show";
      playLevelUp();
      setTimeout(() => { levelupBanner.className = "levelup-banner"; }, 1800);
    }, 260);
  }

  /* ---------- animation loop ---------- */
  let lastTime = performance.now();
  function loop(now) {
    const dt = Math.min(now - lastTime, 48);
    lastTime = now;

    reels.forEach((r) => {
      if (r.snapAnim) {
        const t = Math.min(1, (now - r.snapAnim.start) / r.snapAnim.dur);
        const eased = easeOutCubic(t);
        r.offset = r.snapAnim.from + (r.snapAnim.to - r.snapAnim.from) * eased;
        if (t >= 1) { r.offset = r.snapAnim.to; r.snapAnim = null; }
      } else if (r.spinning) {
        r.offset += (symbolsPerSec * r.cellH * dt) / 1000;
      }
      const N = r.pattern.length;
      const wrap = N * r.cellH;
      const shown = wrap > 0 ? r.offset % wrap : 0;
      r.stripEl.style.transform = `translateY(${-shown}px)`;
    });

    requestAnimationFrame(loop);
  }

  /* ---------- particles ---------- */
  function spawnBurstAt(el, grade) {
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const colors = { PERFECT: "#ffd25f", GREAT: "#39ff8f", GOOD: "#3df2ff" };
    const color = colors[grade] || "#fff";
    const count = grade === "PERFECT" ? 18 : 10;
    for (let i = 0; i < count; i++) {
      const p = document.createElement("div");
      p.className = "particle burst";
      const angle = (Math.PI * 2 * i) / count + Math.random() * 0.4;
      const dist = 40 + Math.random() * 60;
      p.style.setProperty("--dx", Math.cos(angle) * dist + "px");
      p.style.setProperty("--dy", Math.sin(angle) * dist + "px");
      p.style.setProperty("--dur", 500 + Math.random() * 400 + "ms");
      const size = 4 + Math.random() * 5;
      p.style.width = size + "px";
      p.style.height = size + "px";
      p.style.left = cx + "px";
      p.style.top = cy + "px";
      p.style.background = color;
      p.style.boxShadow = `0 0 8px ${color}`;
      particleLayer.appendChild(p);
      setTimeout(() => p.remove(), 1000);
    }
  }

  function spawnConfetti(count) {
    const colors = ["#ffd25f", "#ff3d81", "#8b5cf6", "#3df2ff", "#39ff8f"];
    const w = window.innerWidth;
    for (let i = 0; i < count; i++) {
      const c = document.createElement("div");
      c.className = "confetti";
      c.style.left = Math.random() * w + "px";
      c.style.background = colors[rand(colors.length)];
      c.style.setProperty("--dur", 1800 + Math.random() * 1400 + "ms");
      c.style.animationDelay = Math.random() * 300 + "ms";
      c.style.borderRadius = Math.random() > 0.5 ? "50%" : "2px";
      particleLayer.appendChild(c);
      setTimeout(() => c.remove(), 3600);
    }
  }

  function setupAmbientParticles() {
    if (!ambientLayer) return;
    const colors = ["#ffd25f", "#ff3d81", "#3df2ff", "#8b5cf6"];
    const count = 22;
    for (let i = 0; i < count; i++) {
      const d = document.createElement("div");
      d.className = "amb-dot";
      const size = 2 + Math.random() * 4;
      d.style.width = size + "px";
      d.style.height = size + "px";
      d.style.left = Math.random() * 100 + "%";
      d.style.background = colors[rand(colors.length)];
      d.style.boxShadow = `0 0 ${size * 2}px ${colors[rand(colors.length)]}`;
      const dur = 8 + Math.random() * 10;
      d.style.animationDuration = dur + "s";
      d.style.animationDelay = -Math.random() * dur + "s";
      ambientLayer.appendChild(d);
    }
  }

  function setupCabinetLights() {
    if (!cabinetLights) return;
    const count = 16;
    for (let i = 0; i < count; i++) {
      const b = document.createElement("span");
      b.className = "bulb";
      b.style.left = (i / (count - 1)) * 100 + "%";
      b.style.animationDelay = (i * 0.09) + "s";
      cabinetLights.appendChild(b);
    }
  }

  /* ---------- toast (achievement) ---------- */
  function showAchievementToast(a) {
    const el = document.createElement("div");
    el.className = "toast";
    el.innerHTML = `
      <div class="toast-icon">${a.icon}</div>
      <div class="toast-body">
        <div class="toast-label">実績解除！</div>
        <div class="toast-title">${a.title}</div>
        <div class="toast-desc">${a.desc}</div>
      </div>
      <div class="toast-xp">+50<span>XP</span></div>`;
    toastLayer.appendChild(el);
    requestAnimationFrame(() => el.classList.add("show"));
    playAchieveSound();
    setTimeout(() => {
      el.classList.remove("show");
      el.classList.add("hide");
      setTimeout(() => el.remove(), 400);
    }, 3800);
  }

  /* ---------- achievements modal ---------- */
  function renderAchModal() {
    modalStatsGrid.innerHTML = `
      <div class="mstat"><span>総スピン数</span><b>${stats.totalSpins}</b></div>
      <div class="mstat"><span>総JACKPOT</span><b>${stats.totalJackpot}</b></div>
      <div class="mstat"><span>ベストコンボ</span><b>${stats.bestCombo}</b></div>
      <div class="mstat"><span>PERFECT回数</span><b>${stats.totalPerfect}</b></div>
      <div class="mstat"><span>生涯スコア</span><b>${stats.lifetimeScore.toLocaleString()}</b></div>
      <div class="mstat"><span>実績解除</span><b>${stats.achievements.length} / ${ACHIEVEMENTS.length}</b></div>
    `;
    achGrid.innerHTML = ACHIEVEMENTS.map((a) => {
      const unlocked = stats.achievements.includes(a.id);
      const cur = Math.min(a.target, a.get(stats));
      const pct = Math.round((cur / a.target) * 100);
      return `
        <div class="ach-card ${unlocked ? "unlocked" : "locked"}">
          <div class="ach-icon">${unlocked ? a.icon : "🔒"}</div>
          <div class="ach-name">${a.title}</div>
          <div class="ach-desc">${a.desc}</div>
          ${unlocked
            ? `<div class="ach-done">達成済み ✓</div>`
            : `<div class="ach-progress"><div class="ach-progress-fill" style="width:${pct}%"></div></div><div class="ach-progress-text">${cur.toLocaleString()} / ${a.target.toLocaleString()}</div>`
          }
        </div>`;
    }).join("");
  }

  function openAchModal() { renderAchModal(); achModal.classList.add("open"); }
  function closeAchModal() { achModal.classList.remove("open"); }

  /* ---------- marquee ---------- */
  function buildMarqueeText() {
    const lv = levelForXp(stats.xp);
    let msg = "🎰 目押しマスターへようこそ！Z / X / C（またはクリック）でタイミングを狙い撃て！";
    const next = ACHIEVEMENTS.find((a) => !stats.achievements.includes(a.id));
    if (next) {
      const cur = Math.min(next.target, next.get(stats));
      msg += `　★次の実績「${next.title}」まで ${cur.toLocaleString()} / ${next.target.toLocaleString()}　`;
    } else {
      msg += "　★全実績コンプリート！あなたは目押しの神です 🏆　";
    }
    msg += `　現在 Lv.${lv}「${titleForLevel(lv)}」　総JACKPOT ${stats.totalJackpot}回　生涯スコア ${stats.lifetimeScore.toLocaleString()}pt　`;
    return msg;
  }
  function refreshMarquee() {
    if (!marqueeTrack) return;
    const text = buildMarqueeText();
    marqueeTrack.textContent = text + "　　　" + text;
  }

  /* ---------- audio ---------- */
  function ensureAudio() {
    if (!audioCtx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      audioCtx = new Ctx();
    }
    if (audioCtx.state === "suspended") audioCtx.resume();
  }
  function beep(freq, dur, type = "sine", vol = 0.15, delay = 0) {
    if (!soundEnabled) return;
    ensureAudio();
    const t0 = audioCtx.currentTime + delay;
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = type;
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0, t0);
    gain.gain.linearRampToValueAtTime(vol, t0 + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(gain).connect(audioCtx.destination);
    osc.start(t0);
    osc.stop(t0 + dur + 0.02);
  }
  function playClick() { beep(220, 0.05, "square", 0.07); }
  function playJudge(kind) {
    if (kind === "perfect") { beep(880, 0.12, "triangle", 0.15); beep(1320, 0.14, "triangle", 0.1, 0.05); }
    else if (kind === "great") { beep(660, 0.1, "triangle", 0.13); }
    else if (kind === "good") { beep(440, 0.09, "triangle", 0.12); }
    else { beep(160, 0.18, "sawtooth", 0.12); }
  }
  function playJackpot() {
    [523, 659, 784, 1046, 1318].forEach((f, i) => beep(f, 0.22, "triangle", 0.14, i * 0.09));
  }
  function playAchieveSound() {
    [660, 880, 1100].forEach((f, i) => beep(f, 0.14, "sine", 0.12, i * 0.06));
  }
  function playLevelUp() {
    [440, 554, 659, 880].forEach((f, i) => beep(f, 0.18, "triangle", 0.14, i * 0.08));
  }

  /* ---------- input ---------- */
  leverBtn.addEventListener("click", () => { ensureAudio(); startRound(); });
  stopBtns.forEach((btn, i) => btn.addEventListener("click", () => stopReel(i)));

  window.addEventListener("keydown", (e) => {
    if (e.repeat) return;
    const key = e.key.toLowerCase();
    if (key === " " || key === "enter") {
      e.preventDefault();
      if (!leverBtn.disabled) startRound();
    } else if (key === "z") stopReel(0);
    else if (key === "x") stopReel(1);
    else if (key === "c") stopReel(2);
    else if (key === "escape") closeAchModal();
  });

  soundBtn.addEventListener("click", () => {
    soundEnabled = !soundEnabled;
    soundBtn.classList.toggle("active", soundEnabled);
    soundBtn.textContent = soundEnabled ? "ON" : "OFF";
    if (soundEnabled) { ensureAudio(); beep(440, 0.06, "sine", 0.1); }
  });

  diffBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      diffBtns.forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      currentDiffKey = btn.dataset.key;
      symbolsPerSec = Number(btn.dataset.speed);
    });
  });

  achBtn.addEventListener("click", () => { ensureAudio(); openAchModal(); });
  achClose.addEventListener("click", closeAchModal);
  achModal.addEventListener("click", (e) => { if (e.target === achModal) closeAchModal(); });

  window.addEventListener("resize", () => {
    reels.forEach((r) => {
      const first = r.stripEl.children[0];
      if (!first) return;
      const newH = first.getBoundingClientRect().height;
      if (r.stopped && !r.spinning) {
        const idx = r.pattern.findIndex((s) => s === r.landed);
        if (idx >= 0) r.offset = idx * newH;
      }
      r.cellH = newH;
    });
  });

  /* ---------- init ---------- */
  reels.forEach((r, i) => {
    r.pattern = buildPattern();
    renderReel(i);
  });
  pickTarget();
  targetHintEl.textContent = "レバーを引いてスタート";
  setupCabinetLights();
  setupAmbientParticles();
  updatePlayerUI();
  refreshMarquee();
  requestAnimationFrame(loop);
})();
