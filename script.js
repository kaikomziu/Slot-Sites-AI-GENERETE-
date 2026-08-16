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

  /* ---------- state ---------- */
  const REEL_COUNT = 3;
  let speedPxPerSec = 10 * 60; // symbols/sec * approx px, recalculated with H
  let symbolsPerSec = 10;
  let soundEnabled = true;
  let score = 0;
  let combo = 0;
  let best = Number(localStorage.getItem("mejioshi_best") || 0);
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
    snapAnim: null, // {from,to,start,dur}
  }));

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

  reels.forEach((r, i) => {
    r.stripEl = document.getElementById("strip" + i);
    r.windowEl = document.querySelector(`.reel-window[data-reel="${i}"]`);
  });
  const stopBtns = [0, 1, 2].map((i) => document.getElementById("stop" + i));
  const judgeBadges = [0, 1, 2].map((i) => document.getElementById("judge" + i));

  bestVal.textContent = best;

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
    // avoid identical neighbours
    for (let i = 1; i < pat.length; i++) {
      if (pat[i].id === pat[i - 1].id) {
        const swapWith = (i + 3) % pat.length;
        [pat[i], pat[swapWith]] = [pat[swapWith], pat[i]];
      }
    }
    // guarantee target symbol appears at least twice for a fair round
    if (forceInclude) {
      let count = pat.filter((s) => s.id === forceInclude.id).length;
      let guard = 0;
      while (count < 2 && guard < 40) {
        const idx = rand(pat.length);
        if (pat[idx].id !== forceInclude.id) {
          pat[idx] = forceInclude;
          count++;
        }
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
      r.snapAnim = null;
      stopBtns[i].disabled = false;
      stopBtns[i].classList.remove("pressed");
      judgeBadges[i].className = "judge-badge";
      judgeBadges[i].textContent = "";
    });

    leverBtn.disabled = true;
    leverBtn.classList.add("spinning");
  }

  function allStopped() { return reels.every((r) => r.stopped); }

  function resolveRoundIfDone() {
    if (!allStopped()) return;
    setTimeout(() => {
      const hits = reels.filter((r) => r.landed && r.landed.id === currentTarget.id).length;
      if (hits === REEL_COUNT) {
        score += 1500;
        showBanner("JACKPOT!!", "show-jackpot");
        spawnConfetti(70);
        playJackpot();
      } else if (hits > 0) {
        targetHintEl.textContent = `${hits}/3 ヒット。惜しい！`;
      } else {
        showBanner("MISS...", "show-fail");
        targetHintEl.textContent = "残念、次はタイミングを合わせよう";
      }
      updateStats();
      roundActive = false;
      leverBtn.disabled = false;
      leverBtn.classList.remove("spinning");
      if (hits === REEL_COUNT) targetHintEl.textContent = "パーフェクト揃い！次のラウンドへ";
    }, 220);
  }

  function showBanner(text, cls) {
    resultBanner.textContent = text;
    resultBanner.className = "result-banner " + cls;
  }

  /* ---------- stop logic ---------- */
  function stopReel(i) {
    const r = reels[i];
    if (!r.spinning || r.stopped) return;
    playClick();

    const H = r.cellH;
    const N = r.pattern.length;
    const rawOffset = r.offset;
    let idx = Math.round(rawOffset / H) % N;
    if (idx < 0) idx += N;
    const targetOffset = Math.round(rawOffset / H) * H;
    const diff = Math.abs(rawOffset - targetOffset);

    r.spinning = false;
    r.stopped = true;
    r.landed = r.pattern[idx];
    r.snapAnim = { from: rawOffset, to: targetOffset, start: performance.now(), dur: 150 };

    stopBtns[i].disabled = true;
    stopBtns[i].classList.add("pressed");

    const isHit = r.landed.id === currentTarget.id;
    let grade, points;
    if (!isHit) {
      grade = "MISS"; points = 0; combo = 0;
      cabinet.classList.remove("shake"); void cabinet.offsetWidth; cabinet.classList.add("shake");
      playJudge("miss");
    } else {
      const ratio = diff / H; // 0 = perfect center, up to ~0.5
      if (ratio < 0.06) { grade = "PERFECT"; points = 1000; playJudge("perfect"); }
      else if (ratio < 0.16) { grade = "GREAT"; points = 700; playJudge("great"); }
      else { grade = "GOOD"; points = 400; playJudge("good"); }
      combo++;
      spawnBurstAt(stopBtns[i], grade);
    }
    score += points * (1 + Math.min(combo, 10) * 0.1);
    score = Math.round(score);

    showJudge(i, grade);
    updateStats();
    resolveRoundIfDone();
  }

  function showJudge(i, grade) {
    const el = judgeBadges[i];
    el.className = "judge-badge show " + grade.toLowerCase();
    el.textContent = grade;
  }

  function updateStats() {
    scoreVal.textContent = score;
    comboVal.textContent = combo;
    comboChip.classList.remove("pulse");
    void comboChip.offsetWidth;
    comboChip.classList.add("pulse");
    if (score > best) {
      best = score;
      bestVal.textContent = best;
      localStorage.setItem("mejioshi_best", String(best));
    }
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
      symbolsPerSec = Number(btn.dataset.speed);
    });
  });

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
  requestAnimationFrame(loop);
})();
