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
  /* =========================================================
     バージョン / 更新履歴
     変更を加えるたびに、ここに新しいバージョンと日時を追記すること。
     ========================================================= */
  const APP_VERSION = "1.4.0";
  const CHANGELOG = [
    {
      version: "1.4.0", date: "2026-08-17",
      changes: [
        "演出を大幅強化：JACKPOT時にキャビネットのパンチ演出、光線バースト、絵文字混じりの豪華な紙吹雪、リングパルスを追加",
        "光過敏の方への配慮として、演出は「点滅」ではなく滑らかな明滅・拡大縮小に統一。JACKPOT時の画面フラッシュは真っ白な強い光から、暖色の柔らかいグローに変更。電飾ランプの明滅も穏やかに調整",
        "OS/ブラウザの「視差効果を減らす」設定（prefers-reduced-motion）に対応し、常時ループする装飾アニメーションを自動的に停止するように",
      ],
    },
    {
      version: "1.3.0", date: "2026-08-17",
      changes: ["サイト内に更新履歴（バージョン表示）機能を追加。フッターのバージョン番号から変更履歴を確認できるように"],
    },
    {
      version: "1.2.0", date: "2026-08-17",
      changes: [
        "実績を20種→87種に大幅拡充（スピン/PERFECT/GREAT/JACKPOT/コンボ/生涯スコア/レベル/トリプルPERFECT/ミス経験などの段階的マイルストーン、難易度別チャレンジ、シンボルマスター、隠し実績など13カテゴリ）",
        "永続化をlocalStorage(主)＋Cookie(副)の二重保存に刷新。片方が消えても記録が絶対に失われない設計に変更",
        "ブラウザ保存に依存しない手動バックアップ（JSONの書き出し/読み込み）機能を追加",
      ],
    },
    {
      version: "1.1.0", date: "2026-08-16",
      changes: [
        "重大バグ修正：ペイライン判定のインデックスが1コマずれており、TARGETが揃っているのにMISSと表示される不具合を修正",
        "難易度を全体的に緩和。回転速度を下げ、本物のスロットの「引き込み」を模した許容判定（pull-in）を追加",
        "実績システム（20種）、レベル/XP/称号システム、Cookie保存を追加",
        "アンビエントパーティクル、電飾ランプ、コンボ熱量メーターなどビジュアルを強化",
      ],
    },
    {
      version: "1.0.0", date: "2026-08-16",
      changes: ["初回リリース：スロット風目押し練習サイトを公開（3リール、PERFECT/GREAT/GOOD/MISS判定、4段階難易度）"],
    },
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
     永続化（実績・生涯スタッツ・レベル）
     ---------------------------------------------------------
     Cookieには約4KB のサイズ上限があり、実績数が増えるほど
     容量オーバーで書き込みが失敗＝進行状況ロストのリスクがある。
     そのため localStorage を主保存先（実質無制限・消えにくい）とし、
     Cookie はユーザーの指定どおり副保存先としてミラーする。
     読み込み時は両方をマージし、各値は「これまでの最大値」を採用する
     ＝どちらかが消えても、もう片方の記録が絶対に失われない設計。
     さらに手動バックアップ（JSONファイル書き出し/読み込み）も用意する。
     ========================================================= */
  const LS_KEY = "mejioshi_stats_v1";
  const COOKIE_KEY = "mejioshi_stats_v1";
  const COOKIE_MAX_BYTES = 3500; // 4KB上限に対して安全マージンを取る

  function setCookie(name, value, days = 3650) {
    const d = new Date();
    d.setTime(d.getTime() + days * 24 * 60 * 60 * 1000);
    const secure = location.protocol === "https:" ? ";Secure" : "";
    document.cookie = `${name}=${encodeURIComponent(value)};expires=${d.toUTCString()};path=/;SameSite=Lax${secure}`;
  }
  function getCookie(name) {
    const m = document.cookie.match(new RegExp("(?:^|; )" + name + "=([^;]*)"));
    return m ? decodeURIComponent(m[1]) : null;
  }
  function safeParse(raw) {
    if (!raw) return null;
    try { return JSON.parse(raw); } catch (e) { return null; }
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
      symbolJackpots: { seven: 0, bar: 0, cherry: 0, grape: 0, bell: 0, gem: 0, star: 0, lemon: 0 },
      nightPlay: false,
      earlyPlay: false,
      achievements: [],
    };
  }

  // 2つのスタッツを「絶対に後退しない」方式でマージする（数値は最大値、実績IDは和集合）
  function mergeStats(a, b) {
    if (!a) a = {};
    if (!b) b = {};
    const merged = defaultStats();
    const numKeys = ["totalSpins","totalStops","totalPerfect","totalGreat","totalGood","totalMiss",
      "totalJackpot","perfectTripleCount","bestCombo","bestScore","lifetimeScore","xp"];
    numKeys.forEach((k) => { merged[k] = Math.max(Number(a[k]) || 0, Number(b[k]) || 0); });
    ["easy", "normal", "hard", "oni"].forEach((k) => {
      merged.diffPlays[k] = Math.max(Number(a.diffPlays && a.diffPlays[k]) || 0, Number(b.diffPlays && b.diffPlays[k]) || 0);
      merged.diffJackpots[k] = Math.max(Number(a.diffJackpots && a.diffJackpots[k]) || 0, Number(b.diffJackpots && b.diffJackpots[k]) || 0);
    });
    Object.keys(merged.symbolJackpots).forEach((k) => {
      merged.symbolJackpots[k] = Math.max(Number(a.symbolJackpots && a.symbolJackpots[k]) || 0, Number(b.symbolJackpots && b.symbolJackpots[k]) || 0);
    });
    merged.nightPlay = !!(a.nightPlay || b.nightPlay);
    merged.earlyPlay = !!(a.earlyPlay || b.earlyPlay);
    const ids = new Set([...(Array.isArray(a.achievements) ? a.achievements : []), ...(Array.isArray(b.achievements) ? b.achievements : [])]);
    merged.achievements = Array.from(ids);
    return merged;
  }

  function readPersisted() {
    const lsStats = safeParse(localStorage.getItem(LS_KEY));
    const ckStats = safeParse(getCookie(COOKIE_KEY));
    return mergeStats(lsStats, ckStats);
  }

  function loadStats() {
    let merged = readPersisted();
    const hasAny = localStorage.getItem(LS_KEY) || getCookie(COOKIE_KEY);
    if (!hasAny) {
      // 旧バージョン(スコアのみ保存していた頃)からの引き継ぎ
      const oldBest = Number(localStorage.getItem("mejioshi_best") || 0);
      if (oldBest > 0) merged.bestScore = oldBest;
    }
    return merged;
  }

  let stats = loadStats();

  // 保存直前に「現在ディスクにある記録」と再マージすることで、
  // いかなる状況でも記録が後退して上書きされることがないようにする（単調増加保証）。
  function saveStats() {
    stats = mergeStats(stats, readPersisted());
    try { localStorage.setItem(LS_KEY, JSON.stringify(stats)); } catch (e) { /* 容量不足等は無視して続行 */ }
    try {
      const json = JSON.stringify(stats);
      if (json.length < COOKIE_MAX_BYTES) setCookie(COOKIE_KEY, json);
      // 収まらない場合はCookieミラーをスキップ（localStorageが正として残るので実害なし）
    } catch (e) { /* ignore */ }
  }

  /* ---------- 手動バックアップ（ブラウザ保存に依存しない最終手段） ---------- */
  function exportBackup() {
    const blob = new Blob([JSON.stringify(stats, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `mejioshi-backup-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  function importBackup(file) {
    const reader = new FileReader();
    reader.onload = () => {
      const parsed = safeParse(reader.result);
      if (!parsed) { alert("バックアップファイルを読み込めませんでした。ファイルが壊れている可能性があります。"); return; }
      stats = mergeStats(stats, parsed); // 後退させない：既存記録とマージ
      saveStats();
      updatePlayerUI();
      updateStats();
      refreshMarquee();
      renderAchModal();
      alert("バックアップを復元しました！（既存の記録とマージ済み）");
    };
    reader.onerror = () => alert("ファイルの読み込みに失敗しました。");
    reader.readAsText(file);
  }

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
     実績定義（大量生成）
     ========================================================= */
  function fmt(n) { return n.toLocaleString("ja-JP"); }

  // マイルストーン系のトラック定義。thresholds の数だけ自動で実績が生成される。
  const MILESTONE_TRACKS = [
    {
      id: "spins", icon: "🔄", category: "スピン回数", get: s => s.totalSpins,
      thresholds: [1, 10, 25, 50, 100, 250, 500, 1000, 2500, 5000],
      label: t => (t === 1 ? "始まりの一歩" : `スピン ${fmt(t)}回`),
      desc: t => (t === 1 ? "レバーを引いてゲームをスタートする" : `合計${fmt(t)}回スピンする`),
    },
    {
      id: "perfect", icon: "✨", category: "PERFECT", get: s => s.totalPerfect,
      thresholds: [1, 10, 25, 50, 100, 250, 500],
      label: t => (t === 1 ? "会心の一押し" : `PERFECT ${fmt(t)}回`),
      desc: t => `PERFECT判定を合計${fmt(t)}回出す`,
    },
    {
      id: "great", icon: "🌟", category: "GREAT", get: s => s.totalGreat,
      thresholds: [10, 50, 100, 250],
      label: t => `GREAT ${fmt(t)}回`,
      desc: t => `GREAT判定を合計${fmt(t)}回出す`,
    },
    {
      id: "jackpot", icon: "🎉", category: "JACKPOT回数", get: s => s.totalJackpot,
      thresholds: [1, 5, 10, 25, 50, 100, 250, 500, 1000],
      label: t => (t === 1 ? "初ジャックポット" : `ジャックポット ${fmt(t)}回`),
      desc: t => `JACKPOTを合計${fmt(t)}回出す`,
    },
    {
      id: "combo", icon: "🔥", category: "コンボ", get: s => s.bestCombo,
      thresholds: [3, 5, 8, 10, 15, 20, 25, 30, 40, 50],
      label: t => `${t}連続ヒット`,
      desc: t => `コンボを${t}以上つなげる`,
    },
    {
      id: "score", icon: "💰", category: "生涯スコア", get: s => s.lifetimeScore,
      thresholds: [1000, 5000, 10000, 25000, 50000, 100000, 250000, 500000, 1000000, 2500000],
      label: t => `生涯スコア ${fmt(t)}pt`,
      desc: t => `生涯獲得スコア ${fmt(t)}pt に到達する`,
    },
    {
      id: "level", icon: "👑", category: "レベル", get: s => levelForXp(s.xp),
      thresholds: [5, 10, 15, 20, 25, 30, 40, 50],
      label: t => `レベル${t}到達`,
      desc: t => `プレイヤーレベル${t}に到達する`,
    },
    {
      id: "triple", icon: "🌈", category: "トリプルPERFECT", get: s => s.perfectTripleCount,
      thresholds: [1, 5, 10, 25, 50],
      label: t => (t === 1 ? "トリプルパーフェクト" : `トリプルPERFECT ${fmt(t)}回`),
      desc: t => `3リール全てPERFECTで揃えることを合計${fmt(t)}回達成する`,
    },
    {
      id: "miss", icon: "💦", category: "ドンマイ実績", get: s => s.totalMiss,
      thresholds: [10, 50, 100, 250],
      label: t => `ドンマイ ${fmt(t)}回`,
      desc: t => `MISSを合計${fmt(t)}回経験する（失敗は成功のもと！）`,
    },
  ];

  function buildMilestoneAchievements() {
    const list = [];
    MILESTONE_TRACKS.forEach((track) => {
      track.thresholds.forEach((t) => {
        list.push({
          id: `${track.id}_${t}`,
          icon: track.icon,
          category: track.category,
          title: track.label(t),
          desc: track.desc(t),
          target: t,
          get: track.get,
        });
      });
    });
    return list;
  }

  const DIFF_LABELS = { easy: "EASY", normal: "NORMAL", hard: "HARD", oni: "鬼" };
  const DIFF_ICONS = { easy: "🌱", normal: "⚙️", hard: "🔥", oni: "😈" };
  function buildDifficultyAchievements() {
    const list = [];
    Object.keys(DIFF_LABELS).forEach((k) => {
      list.push({
        id: `play_${k}`, icon: DIFF_ICONS[k], category: "難易度チャレンジ",
        title: `${DIFF_LABELS[k]}に挑戦`, desc: `難易度「${DIFF_LABELS[k]}」でプレイする`,
        target: 1, get: s => s.diffPlays[k],
      });
      list.push({
        id: `jackpot_diff_${k}`, icon: DIFF_ICONS[k], category: "難易度チャレンジ",
        title: `${DIFF_LABELS[k]}でJACKPOT`, desc: `難易度「${DIFF_LABELS[k]}」でJACKPOTを出す`,
        target: 1, get: s => s.diffJackpots[k],
      });
    });
    list.push({
      id: "all_diff_jackpot", icon: "🎯", category: "難易度チャレンジ",
      title: "全難易度制覇", desc: "EASY / NORMAL / HARD / 鬼 全てでJACKPOTを出す",
      target: 4, get: s => ["easy", "normal", "hard", "oni"].filter(k => s.diffJackpots[k] > 0).length,
    });
    return list;
  }

  const SYMBOL_META = {
    seven: { icon: "7️⃣", name: "7" }, bar: { icon: "▬", name: "BAR" },
    cherry: { icon: "🍒", name: "チェリー" }, grape: { icon: "🍇", name: "ぶどう" },
    bell: { icon: "🔔", name: "ベル" }, gem: { icon: "💎", name: "ダイヤ" },
    star: { icon: "⭐", name: "スター" }, lemon: { icon: "🍋", name: "レモン" },
  };
  function buildSymbolAchievements() {
    return Object.keys(SYMBOL_META).map((id) => ({
      id: `symbol_${id}`, icon: SYMBOL_META[id].icon, category: "シンボルマスター",
      title: `${SYMBOL_META[id].name}マスター`, desc: `「${SYMBOL_META[id].name}」の絵柄でJACKPOTを出す`,
      target: 1, get: s => (s.symbolJackpots && s.symbolJackpots[id]) || 0,
    }));
  }

  function buildSpecialAchievements() {
    return [
      { id: "night_owl", icon: "🌙", category: "特殊条件", title: "夜更かしの目押し師", desc: "深夜0時〜4時にプレイする", target: 1, get: s => (s.nightPlay ? 1 : 0) },
      { id: "early_bird", icon: "🌅", category: "特殊条件", title: "早起きは三文の徳", desc: "早朝5時〜7時にプレイする", target: 1, get: s => (s.earlyPlay ? 1 : 0) },
    ];
  }

  const ACHIEVEMENTS = [
    ...buildMilestoneAchievements(),
    ...buildDifficultyAchievements(),
    ...buildSymbolAchievements(),
    ...buildSpecialAchievements(),
  ];
  // コンプリート実績（自分自身を除いた全実績を解除すると達成）
  const COMPLETIONIST = {
    id: "completionist", icon: "🏅", category: "究極の証",
    title: "目押しの神、降臨", desc: "他の実績を全て解除する",
    target: ACHIEVEMENTS.length,
    get: s => s.achievements.filter(id => id !== "completionist").length,
  };
  ACHIEVEMENTS.push(COMPLETIONIST);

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
  const backupBtn = $("#backupBtn");
  const restoreBtn = $("#restoreBtn");
  const restoreFileInput = $("#restoreFileInput");
  const versionBtn = $("#versionBtn");
  const changelogModal = $("#changelogModal");
  const changelogClose = $("#changelogClose");
  const changelogList = $("#changelogList");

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

    const hour = new Date().getHours();
    if (hour >= 0 && hour < 4) stats.nightPlay = true;
    if (hour >= 5 && hour < 7) stats.earlyPlay = true;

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
        if (stats.symbolJackpots[currentTarget.id] !== undefined) stats.symbolJackpots[currentTarget.id]++;
        if (reels.every((r) => r.grade === "PERFECT")) stats.perfectTripleCount++;
        showBanner("JACKPOT!!", "show-jackpot");
        spawnConfetti(70);
        flashScreen();
        punchCabinet();
        spawnJackpotRays();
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
    if (prefersReducedMotion()) return; // 光過敏の方への配慮：モーション低減設定では表示しない
    const flash = document.createElement("div");
    flash.className = "screen-flash";
    document.body.appendChild(flash);
    setTimeout(() => flash.remove(), 900);
  }

  function punchCabinet() {
    if (!cabinet) return;
    cabinet.classList.remove("punch");
    void cabinet.offsetWidth;
    cabinet.classList.add("punch");
    setTimeout(() => cabinet.classList.remove("punch"), 550);
  }

  function spawnJackpotRays() {
    if (prefersReducedMotion() || !cabinet) return;
    const rays = document.createElement("div");
    rays.className = "jackpot-rays";
    cabinet.appendChild(rays);
    setTimeout(() => rays.remove(), 1900);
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
  function prefersReducedMotion() {
    return window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  }

  function spawnRingPulse(el, color) {
    if (prefersReducedMotion()) return; // 単発の拡大リングのみだが、念のため低減設定では省略
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const ring = document.createElement("div");
    ring.className = "ring-pulse";
    const size = 70;
    ring.style.left = cx + "px";
    ring.style.top = cy + "px";
    ring.style.width = size + "px";
    ring.style.height = size + "px";
    ring.style.borderColor = color;
    particleLayer.appendChild(ring);
    setTimeout(() => ring.remove(), 700);
  }

  function spawnBurstAt(el, grade) {
    if (prefersReducedMotion()) return;
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const colors = { PERFECT: "#ffd25f", GREAT: "#39ff8f", GOOD: "#3df2ff" };
    const color = colors[grade] || "#fff";
    if (grade === "PERFECT" || grade === "GREAT") spawnRingPulse(el, color);
    const count = grade === "PERFECT" ? 26 : grade === "GREAT" ? 16 : 10;
    const sparkleChars = grade === "PERFECT" ? ["✨", "⭐", "💫"] : [];
    for (let i = 0; i < count; i++) {
      const useSparkle = sparkleChars.length && i % 3 === 0;
      const p = document.createElement("div");
      p.className = "particle burst";
      const angle = (Math.PI * 2 * i) / count + Math.random() * 0.4;
      const dist = 40 + Math.random() * (grade === "PERFECT" ? 90 : 60);
      p.style.setProperty("--dx", Math.cos(angle) * dist + "px");
      p.style.setProperty("--dy", Math.sin(angle) * dist + "px");
      p.style.setProperty("--dur", 500 + Math.random() * 500 + "ms");
      p.style.left = cx + "px";
      p.style.top = cy + "px";
      if (useSparkle) {
        p.textContent = sparkleChars[rand(sparkleChars.length)];
        p.style.fontSize = 12 + Math.random() * 8 + "px";
        p.style.background = "transparent";
      } else {
        const size = 4 + Math.random() * 5;
        p.style.width = size + "px";
        p.style.height = size + "px";
        p.style.background = color;
        p.style.boxShadow = `0 0 8px ${color}`;
      }
      particleLayer.appendChild(p);
      setTimeout(() => p.remove(), 1100);
    }
  }

  const CONFETTI_EMOJI = ["🍒", "💎", "⭐", "🔔", "🍋", "✨"];
  function spawnConfetti(count) {
    if (prefersReducedMotion()) return;
    const colors = ["#ffd25f", "#ff3d81", "#8b5cf6", "#3df2ff", "#39ff8f"];
    const w = window.innerWidth;
    for (let i = 0; i < count; i++) {
      const useEmoji = i % 5 === 0;
      const c = document.createElement("div");
      c.className = "confetti";
      c.style.left = Math.random() * w + "px";
      c.style.setProperty("--dur", 1800 + Math.random() * 1400 + "ms");
      c.style.animationDelay = Math.random() * 300 + "ms";
      if (useEmoji) {
        c.textContent = CONFETTI_EMOJI[rand(CONFETTI_EMOJI.length)];
        c.style.background = "transparent";
        c.style.width = "auto";
        c.style.height = "auto";
        c.style.fontSize = 16 + Math.random() * 8 + "px";
      } else {
        c.style.background = colors[rand(colors.length)];
        c.style.borderRadius = Math.random() > 0.5 ? "50%" : "2px";
      }
      particleLayer.appendChild(c);
      setTimeout(() => c.remove(), 3600);
    }
  }

  function setupAmbientParticles() {
    if (!ambientLayer) return;
    if (prefersReducedMotion()) return; // 低減設定では常時ループする背景演出を出さない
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
  function renderAchCard(a) {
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
  }

  function renderAchModal() {
    modalStatsGrid.innerHTML = `
      <div class="mstat"><span>総スピン数</span><b>${fmt(stats.totalSpins)}</b></div>
      <div class="mstat"><span>総JACKPOT</span><b>${fmt(stats.totalJackpot)}</b></div>
      <div class="mstat"><span>ベストコンボ</span><b>${fmt(stats.bestCombo)}</b></div>
      <div class="mstat"><span>PERFECT回数</span><b>${fmt(stats.totalPerfect)}</b></div>
      <div class="mstat"><span>生涯スコア</span><b>${stats.lifetimeScore.toLocaleString()}</b></div>
      <div class="mstat"><span>実績解除</span><b>${stats.achievements.length} / ${ACHIEVEMENTS.length}</b></div>
    `;

    // カテゴリごとにグループ化して表示（実績数が多いので見やすく整理）
    const categories = [];
    const byCategory = {};
    ACHIEVEMENTS.forEach((a) => {
      const cat = a.category || "その他";
      if (!byCategory[cat]) { byCategory[cat] = []; categories.push(cat); }
      byCategory[cat].push(a);
    });

    achGrid.innerHTML = categories.map((cat) => {
      const items = byCategory[cat];
      const unlockedCount = items.filter((a) => stats.achievements.includes(a.id)).length;
      return `
        <div class="ach-section">
          <div class="ach-section-head">
            <h3>${cat}</h3>
            <span>${unlockedCount} / ${items.length}</span>
          </div>
          <div class="ach-section-grid">
            ${items.map(renderAchCard).join("")}
          </div>
        </div>`;
    }).join("");
  }

  function openAchModal() { renderAchModal(); achModal.classList.add("open"); }
  function closeAchModal() { achModal.classList.remove("open"); }

  /* ---------- changelog modal ---------- */
  function renderChangelog() {
    if (!changelogList) return;
    changelogList.innerHTML = CHANGELOG.map((entry, i) => `
      <div class="changelog-entry ${i === 0 ? "latest" : ""}">
        <div class="changelog-head">
          <span class="changelog-version">v${entry.version}</span>
          <span class="changelog-date">${entry.date}</span>
          ${i === 0 ? `<span class="changelog-badge">最新</span>` : ""}
        </div>
        <ul>${entry.changes.map((c) => `<li>${c}</li>`).join("")}</ul>
      </div>`).join("");
  }
  function openChangelogModal() { renderChangelog(); changelogModal.classList.add("open"); }
  function closeChangelogModal() { changelogModal.classList.remove("open"); }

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
    else if (key === "escape") { closeAchModal(); closeChangelogModal(); }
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

  if (versionBtn) versionBtn.addEventListener("click", openChangelogModal);
  if (changelogClose) changelogClose.addEventListener("click", closeChangelogModal);
  if (changelogModal) changelogModal.addEventListener("click", (e) => { if (e.target === changelogModal) closeChangelogModal(); });

  if (backupBtn) backupBtn.addEventListener("click", exportBackup);
  if (restoreBtn && restoreFileInput) {
    restoreBtn.addEventListener("click", () => restoreFileInput.click());
    restoreFileInput.addEventListener("change", () => {
      const file = restoreFileInput.files && restoreFileInput.files[0];
      if (file) importBackup(file);
      restoreFileInput.value = "";
    });
  }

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
  if (versionBtn) versionBtn.textContent = `v${APP_VERSION} · ${CHANGELOG[0].date}`;
  requestAnimationFrame(loop);
})();
