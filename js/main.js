(() => {
  'use strict';

  const ROUND_MS = 60_000;
  const IDLE_MS = 15_000;
  const LATE_MS = 40_000;
  const EFFECT_MS = 490;
  const POP_MS = 150;
  const LEVEL_MS = 900;
  const STORAGE_KEY = 'cloud9-aim-trainer.scores.v1';
  const CORE = 0.39;
  const TAU = Math.PI * 2;
  const TIERS = [
    { radius: 43, speed: 59, life: 2400, goldRadius: 23, goldSpeed: 181, goldLife: 880 },
    { radius: 34, speed: 103, life: 1780, goldRadius: 20, goldSpeed: 214, goldLife: 760 },
    { radius: 27, speed: 146, life: 1280, goldRadius: 17, goldSpeed: 249, goldLife: 640 },
  ];

  const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
  const nonNegative = value => Number.isFinite(value) ? Math.max(0, value) : 0;
  const rate = (hits, shots) => shots ? hits / shots : 0;
  const multiplier = combo => Math.min(5, 1 + Math.floor(combo / 5));

  // 每档评级同时满足分数和命中率门槛。S = 18,000 / 85%，A = 10,000 / 72%，B = 4,500 / 55%。
  function grade(score, accuracy) {
    if (score >= 18_000 && accuracy >= 0.85) return 'S';
    if (score >= 10_000 && accuracy >= 0.72) return 'A';
    if (score >= 4_500 && accuracy >= 0.55) return 'B';
    return 'C';
  }

  const compareScores = (a, b) => b.score - a.score || b.accuracy - a.accuracy;

  class Leaderboard {
    constructor(storage) {
      this.storage = storage;
      this.entries = [];
      this.persistent = Boolean(storage);
      if (!storage) return;
      try {
        const entries = JSON.parse(storage.getItem(STORAGE_KEY) ?? '[]');
        if (Array.isArray(entries)) {
          this.entries = entries.filter(entry => entry && Number.isSafeInteger(entry.score)
            && Number.isFinite(entry.accuracy) && entry.accuracy >= 0 && entry.accuracy <= 1)
            .sort(compareScores).slice(0, 5);
        }
      } catch {
        // 损坏的旧数据可以在下次结算时被有效记录覆盖。
      }
    }

    add(score, accuracy) {
      const record = !this.entries.length || score > this.entries[0].score;
      this.entries = [...this.entries, { score, accuracy }].sort(compareScores).slice(0, 5);
      if (this.storage) {
        try {
          this.storage.setItem(STORAGE_KEY, JSON.stringify(this.entries));
        } catch {
          this.persistent = false;
        }
      }
      return record;
    }
  }

  // 把反弹轨迹展开再折回区间，帧间隔变长时也能准确处理多次反弹。
  function reflect(position, velocity, dt, min, max) {
    const span = max - min;
    if (span <= 0) return [(min + max) / 2, velocity];
    const cycle = span * 2;
    const travel = ((position - min + velocity * dt) % cycle + cycle) % cycle;
    return travel < span ? [min + travel, velocity] : [min + cycle - travel, -velocity];
  }

  class Game {
    constructor(board, random = Math.random) {
      this.board = board;
      this.random = random;
      this.bounds = { width: 1024, height: 540, top: 84, scale: 1 };
      this.phase = 'title';
      this.targets = [];
    }

    // 缩放时保留靶子在可用靶场中的相对位置和剩余寿命。
    resize(width, height, top) {
      const previous = this.bounds;
      const scale = Math.max(0, Math.min(clamp(height / 720, 0.68, 1.18), width / 110, (height - top) / 110));
      this.bounds = { width, height, top, scale };
      for (const target of this.targets) {
        const oldRadius = target.r;
        const { r, left, right, upper, lower } = this.limits(target.radius);
        const oldWidth = previous.width - oldRadius * 2;
        const oldHeight = previous.height - previous.top - oldRadius * 2;
        const x = oldWidth > 0 ? (target.x - oldRadius) / oldWidth : 0.5;
        const y = oldHeight > 0 ? (target.y - previous.top - oldRadius) / oldHeight : 0.5;
        target.r = r;
        target.x = left + (right - left) * clamp(x, 0, 1);
        target.y = upper + (lower - upper) * clamp(y, 0, 1);
      }
    }

    limits(radius) {
      const { width, height, top, scale } = this.bounds;
      const r = radius * scale;
      return { r, left: r, right: width - r, upper: top + r, lower: height - r };
    }

    start(now) {
      this.phase = 'playing';
      this.started = now;
      this.deadline = now + ROUND_MS;
      this.lastFrame = now;
      this.targets = [];
      this.score = 0;
      this.shots = 0;
      this.hits = 0;
      this.combo = 0;
      this.bestCombo = 0;
      this.headshots = 0;
      this.reactionTotal = 0;
      this.fill(now);
    }

    spawn(now) {
      const tier = TIERS[Math.floor(this.random() * TIERS.length)];
      const roll = this.random();
      const specialPresent = this.targets.some(target => target.kind !== 'normal');
      let kind = 'normal';
      // 第一发始终有可得分的靶，往后的空档由靶子的实际寿命决定。
      if (!specialPresent) {
        if (roll < 0.12) kind = 'gold';
        else if (roll < 0.26 && now !== this.started) kind = 'decoy';
      }
      const isGold = kind === 'gold';
      const radius = isGold ? tier.goldRadius : tier.radius;
      const speed = isGold ? tier.goldSpeed : tier.speed;
      const { r, left, right, upper, lower } = this.limits(radius);
      const marginX = Math.min(10, (right - left) / 4);
      const marginY = Math.min(10, (lower - upper) / 4);
      const target = { kind, radius, r, born: now, expiry: now + (isGold ? tier.goldLife : tier.life) };
      let bestGap = -Infinity;
      for (let attempt = 0; attempt < 20; attempt++) {
        const x = left + marginX + this.random() * (right - left - marginX * 2);
        const y = upper + marginY + this.random() * (lower - upper - marginY * 2);
        const gap = Math.min(...this.targets.map(other => Math.hypot(other.x - x, other.y - y) - r - other.r));
        if (gap > bestGap) {
          target.x = x;
          target.y = y;
          bestGap = gap;
        }
        if (gap >= 14) break;
      }
      const angle = this.random() * TAU;
      target.vx = Math.cos(angle) * speed;
      target.vy = Math.sin(angle) * speed;
      this.targets.push(target);
    }

    fill(now) {
      // 0–10 秒 1 靶、10–30 秒 2 靶、30–60 秒 3 靶，40 秒起移动加速 25%。
      // 每次补位至多保留一个金靶或灰靶。
      const elapsed = now - this.started;
      const desired = elapsed < 10_000 ? 1 : elapsed < 30_000 ? 2 : 3;
      while (this.targets.length < desired) this.spawn(now);
    }

    advance(now) {
      if (this.phase === 'result' && now >= this.returnAt) {
        this.phase = 'title';
        return;
      }
      if (this.phase !== 'playing') return;
      if (now >= this.deadline) {
        this.finish(now);
        return;
      }

      const late = this.started + LATE_MS;
      const elapsed = now - this.lastFrame;
      const lateElapsed = Math.max(0, now - Math.max(this.lastFrame, late));
      const dt = (elapsed + lateElapsed * 0.25) * this.bounds.scale / 1000;
      this.lastFrame = now;
      this.targets = this.targets.filter(target => now < target.expiry);
      for (const target of this.targets) {
        const { left, right, upper, lower } = this.limits(target.radius);
        [target.x, target.vx] = reflect(target.x, target.vx, dt, left, right);
        [target.y, target.vy] = reflect(target.y, target.vy, dt, upper, lower);
      }
      this.fill(now);
    }

    shoot(x, y, now) {
      if (this.phase !== 'playing') return null;
      if (now >= this.deadline) {
        this.finish(now);
        return null;
      }
      this.shots++;
      // 从最上层往下命中，半径以内有效，靶心取内圈半径。
      const index = this.targets.findLastIndex(target => now < target.expiry
        && Math.hypot(x - target.x, y - target.y) <= target.r);
      if (index < 0) {
        this.combo = 0;
        return { kind: 'miss', points: 0, x, y };
      }
      const [target] = this.targets.splice(index, 1);
      // 同一次点按补位，画面无需等下一帧才出现新靶。
      this.fill(now);
      if (target.kind === 'decoy') {
        this.score -= 150;
        this.combo = 0;
        return { kind: 'decoy', points: -150, x, y };
      }

      const head = target.kind === 'normal' && Math.hypot(x - target.x, y - target.y) <= target.r * CORE;
      const kind = target.kind === 'gold' ? 'gold' : head ? 'head' : 'hit';
      const base = target.kind === 'gold' ? 500 : head ? 300 : 100;
      const oldMultiplier = multiplier(this.combo);
      this.combo++;
      const points = base * multiplier(this.combo);
      this.score += points;
      this.hits++;
      if (head) this.headshots++;
      this.bestCombo = Math.max(this.bestCombo, this.combo);
      this.reactionTotal += Math.max(0, now - target.born);
      return { kind, points, x, y, level: multiplier(this.combo) > oldMultiplier ? multiplier(this.combo) : 0 };
    }

    finish(now) {
      const accuracy = rate(this.hits, this.shots);
      this.result = {
        score: this.score,
        accuracy,
        reaction: this.hits ? this.reactionTotal / this.hits : null,
        bestCombo: this.bestCombo,
        headshots: this.headshots,
        grade: grade(this.score, accuracy),
        record: this.board.add(this.score, accuracy),
      };
      this.phase = 'result';
      this.returnAt = now + IDLE_MS;
      this.targets = [];
    }

    activity(now) {
      if (this.phase === 'result') this.returnAt = now + IDLE_MS;
    }
  }

  // 运行同一套计分规则进行 Node 自测，浏览器入口仍可通过 file:// 加载。
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { Game, Leaderboard, grade, multiplier };
    return;
  }

  const $ = id => document.getElementById(id);
  const stage = $('stage');
  const canvas = $('arena');
  const backdrop = $('backdrop');
  const front = canvas.getContext('2d');
  const back = backdrop.getContext('2d', { alpha: false });
  const audio = new window.RangeAudio();
  let storage;
  try {
    storage = window.localStorage;
  } catch {
    // 浏览器禁用存储时，保留本次打开期间的排行。
  }

  const board = new Leaderboard(storage);
  const game = new Game(board);
  const format = new Intl.NumberFormat('zh-CN');
  // 向下保留一位小数，让显示值与评级门槛一致。
  const percent = value => format.format(Math.floor(value * 1000 + 1e-8) / 10) + '%';
  const effects = [];
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const levelBanner = $('level-banner');
  const HUD = {
    timer: $('seconds').firstChild, fill: $('timer-fill'), clock: $('clock'),
    score: $('score'), multiplier: $('multiplier'), accuracy: $('accuracy'), combo: $('combo'),
    progress: $('combo-progress'),
  };
  const tint = { hit: '#9cdfff', head: '#f4fcff', gold: '#ffcf6e', decoy: '#f8a4ae', miss: '#a0bdd1' };
  let shownPhase;
  let visibleSecond;
  let returnSecond;
  let pixelRatio = 1;
  let viewWidth = 0;
  let viewHeight = 0;
  let demoX = 0;
  let levelUntil = 0;
  let pausedAt = null;
  let pausedDuration = 0;

  // 开局、靶子、动效和结算共用剔除后台时间的时钟。
  function gameTime(wall = performance.now()) {
    return Math.max(0, Math.min(wall, pausedAt ?? wall) - pausedDuration);
  }

  function syncSuspension() {
    const now = performance.now();
    if (document.hidden || !document.hasFocus()) {
      pausedAt ??= now;
    } else if (pausedAt !== null) {
      pausedDuration += now - pausedAt;
      pausedAt = null;
    }
    stage.toggleAttribute('data-suspended', pausedAt !== null);
  }

  function circle(ctx, x, y, radius) {
    ctx.beginPath();
    ctx.arc(x, y, nonNegative(radius), 0, TAU);
  }

  function drawTarget(ctx, { x, y, r, kind, born = 0, expiry = 1500 }, now, hero = false) {
    if (!Number.isFinite(r) || r <= 0) return;
    const gold = kind === 'gold';
    const decoy = kind === 'decoy';
    const edge = gold ? '#ffd573' : decoy ? '#b2c0cb' : '#68d5ff';
    const ring = gold ? '#674b26' : decoy ? '#445465' : '#194b70';
    const fill = gold ? '#403019' : decoy ? '#263443' : '#10304a';

    ctx.save();
    ctx.translate(x, y);
    if (!hero && !reduceMotion.matches) {
      const pop = 1 - (1 - Math.min(1, nonNegative(now - born) / POP_MS)) ** 3;
      const scale = 0.84 + 0.16 * pop;
      ctx.scale(scale, scale);
      ctx.globalAlpha = 0.72 + 0.28 * pop;
    }
    ctx.lineWidth = hero ? 2 : Math.max(1.7, r * 0.061);

    circle(ctx, 0, 0, Math.max(0, r - ctx.lineWidth / 2));
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.strokeStyle = edge;
    ctx.stroke();

    circle(ctx, 0, 0, r * 0.75);
    ctx.strokeStyle = ring;
    ctx.lineWidth = Math.max(2, r * (hero ? 0.02 : 0.10));
    ctx.stroke();

    // 四段刻度与寿命弧线都留在判定半径内。
    ctx.strokeStyle = edge;
    ctx.lineWidth = hero ? 1.5 : Math.max(1, r * 0.045);
    ctx.beginPath();
    const remaining = hero ? 0.83 : Math.min(1, nonNegative((expiry - now) / (expiry - born)));
    ctx.arc(0, 0, nonNegative(r * 0.87), -Math.PI / 2, -Math.PI / 2 + TAU * remaining);
    ctx.stroke();
    ctx.beginPath();
    for (let i = 0; i < 4; i++) {
      const angle = i * Math.PI / 2;
      ctx.moveTo(Math.cos(angle) * r * 0.76, Math.sin(angle) * r * 0.76);
      ctx.lineTo(Math.cos(angle) * r * 0.95, Math.sin(angle) * r * 0.95);
    }
    ctx.stroke();

    if (decoy) {
      const cross = r * 0.42;
      ctx.strokeStyle = '#edf1f5';
      ctx.lineWidth = Math.max(3, r * 0.13);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-cross, -cross);
      ctx.lineTo(cross, cross);
      ctx.moveTo(cross, -cross);
      ctx.lineTo(-cross, cross);
      ctx.stroke();
    } else if (gold) {
      ctx.fillStyle = '#fff0b4';
      ctx.beginPath();
      ctx.moveTo(0, -r * 0.53);
      ctx.lineTo(r * 0.37, 0);
      ctx.lineTo(0, r * 0.53);
      ctx.lineTo(-r * 0.37, 0);
      ctx.closePath();
      ctx.fill();
    } else {
      circle(ctx, 0, 0, r * CORE);
      ctx.fillStyle = '#c8f0ff';
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = Math.max(1.5, r * 0.033);
      ctx.stroke();
      circle(ctx, 0, 0, r * 0.13);
      ctx.fillStyle = '#238ad0';
      ctx.fill();
    }
    ctx.restore();
  }

  function drawBackdrop() {
    const { width, height } = game.bounds;
    const playing = game.phase === 'playing';
    const x = game.phase === 'title' ? demoX : width * (playing ? 0.5 : 0.76);
    const y = height * (playing ? 0.54 : 0.39);
    const light = back.createRadialGradient(x, y, 0, x, y, Math.max(1, Math.hypot(width * 0.62, height * 0.85)));
    light.addColorStop(0, playing ? '#132f48' : '#194d71');
    light.addColorStop(0.61, '#0c2237');
    light.addColorStop(1, '#071523');
    back.fillStyle = light;
    back.fillRect(0, 0, width, height);

    const stride = clamp(height / 11, 36, 84);
    back.lineWidth = 1;
    back.strokeStyle = '#76c6ff16';
    back.beginPath();
    for (let gx = width / 2 % stride; gx < width; gx += stride) {
      back.moveTo(gx, 0);
      back.lineTo(gx, height);
    }
    for (let gy = height / 2 % stride; gy < height; gy += stride) {
      back.moveTo(0, gy);
      back.lineTo(width, gy);
    }
    back.stroke();

    const radius = Math.min(height * 0.25, width * 0.18);
    if (!playing && radius >= 8) {
      // 标题靶、测距刻度与场边标记均为原创几何图形。
      back.save();
      if (width <= 720) back.globalAlpha = 0.36;
      const halo = back.createRadialGradient(x, y, radius * 0.25, x, y, radius * 1.85);
      halo.addColorStop(0, '#40bbff49');
      halo.addColorStop(0.52, '#40bbff25');
      halo.addColorStop(1, '#40bbff00');
      back.fillStyle = halo;
      back.fillRect(x - radius * 1.85, y - radius * 1.85, radius * 3.7, radius * 3.7);
      for (const factor of [1.17, 1.42, 1.59]) {
        circle(back, x, y, radius * factor);
        back.strokeStyle = factor === 1.42 ? '#62c6ff71' : '#62c6ff35';
        back.stroke();
      }
      back.strokeStyle = '#92ddff71';
      back.beginPath();
      for (let i = 0; i < 48; i++) {
        const angle = i * TAU / 48;
        const start = i % 6 ? 1.43 : 1.34;
        back.moveTo(x + Math.cos(angle) * radius * start, y + Math.sin(angle) * radius * start);
        back.lineTo(x + Math.cos(angle) * radius * 1.55, y + Math.sin(angle) * radius * 1.55);
      }
      back.stroke();
      back.strokeStyle = '#9bdfff88';
      back.setLineDash([4, 8]);
      back.beginPath();
      back.moveTo(Math.max(0, x - radius * 2.12), y);
      back.lineTo(Math.min(width, x + radius * 2.12), y);
      back.moveTo(x, Math.max(0, y - radius * 1.95));
      back.lineTo(x, Math.min(height, y + radius * 1.95));
      back.stroke();
      back.setLineDash([]);
      back.restore();
    }

    back.strokeStyle = '#69cfff85';
    const pad = 13;
    const size = 14;
    for (const [px, py, dx, dy] of [[pad, pad, 1, 1], [width - pad, pad, -1, 1],
      [pad, height - pad, 1, -1], [width - pad, height - pad, -1, -1]]) {
      back.beginPath();
      back.moveTo(px + dx * size, py);
      back.lineTo(px, py);
      back.lineTo(px, py + dy * size);
      back.stroke();
    }
  }

  function resize() {
    const width = backdrop.clientWidth;
    const height = backdrop.clientHeight;
    if (!width || !height) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2, Math.max(1, Math.sqrt(4_000_000 / (width * height))));
    const hud = $('hud');
    const top = game.phase === 'playing' ? Math.min(height, hud.offsetTop + hud.offsetHeight + 38) : 0;
    if (width !== viewWidth || height !== viewHeight || dpr !== pixelRatio) {
      viewWidth = width;
      viewHeight = height;
      pixelRatio = dpr;
      for (const ctx of [back, front]) {
        ctx.canvas.width = Math.round(width * dpr);
        ctx.canvas.height = Math.round(height * dpr);
        ctx.setTransform(ctx.canvas.width / width, 0, 0, ctx.canvas.height / height, 0, 0);
      }
      effects.length = 0;
    }
    if (width !== game.bounds.width || height !== game.bounds.height || top !== game.bounds.top) {
      game.resize(width, height, top);
    }
    if (game.phase === 'title') {
      const boardRect = $('title-scores').parentElement.getBoundingClientRect();
      const canvasRect = backdrop.getBoundingClientRect();
      demoX = width <= 720 ? width * 0.76 : boardRect.left + boardRect.width / 2 - canvasRect.left;
    }
    drawBackdrop();
  }

  function drawDemo(now) {
    const { width, height } = game.bounds;
    const radius = Math.min(height * 0.25, width * 0.18);
    const drift = reduceMotion.matches ? 0 : Math.sin(now / 1150);
    front.clearRect(0, 0, width, height);
    front.save();
    try {
      if (width <= 720) front.globalAlpha = 0.36;
      drawTarget(front, {
        x: demoX + drift * radius * 0.16,
        y: height * 0.39 + drift * radius * 0.10,
        r: radius * (1 + drift * 0.045),
        kind: 'normal',
      }, now, true);
    } finally {
      front.restore();
    }
  }

  function resizeArena() {
    resize();
    if (game.phase === 'playing') drawArena(gameTime());
    if (game.phase === 'title') drawDemo(gameTime());
  }

  function drawArena(now) {
    const { width, height } = game.bounds;
    front.clearRect(0, 0, width, height);
    for (const target of game.targets) drawTarget(front, target, now);
    while (effects.length && effects[0].time + EFFECT_MS <= now) effects.shift();
    for (const effect of effects) drawEffect(effect, now - effect.time);
  }

  function drawEffect(effect, elapsed) {
    const { width, height, top } = game.bounds;
    // 输入处理时的时钟可能领先本次 rAF 的时间戳。
    const age = nonNegative(elapsed);
    const progress = Math.min(1, age / EFFECT_MS);
    const travel = reduceMotion.matches ? 0 : age;
    const { x, y, kind, points } = effect;
    const color = tint[kind];
    const gold = kind === 'gold';
    const head = kind === 'head';
    const decoy = kind === 'decoy';
    const ring = 5 + Math.min(26, travel * 0.21);
    front.save();
    try {
      front.globalAlpha = 1 - progress;
      front.strokeStyle = color;
      front.fillStyle = color;
      front.lineWidth = gold || head ? 2.8 : kind === 'miss' ? 1 : 2;
      circle(front, x, y, ring);
      front.stroke();
      if (kind === 'miss') return;

      if (gold) {
        const tip = ring + 12;
        front.beginPath();
        front.moveTo(x, y - tip);
        front.lineTo(x + tip, y);
        front.lineTo(x, y + tip);
        front.lineTo(x - tip, y);
        front.closePath();
        front.stroke();
      } else if (head) {
        circle(front, x, y, ring + 7);
        front.stroke();
      }

      if (!decoy) {
        const rays = gold ? 12 : head ? 4 : 8;
        const distance = 8 + travel * 0.13 + (gold || head ? 9 : 0);
        front.beginPath();
        for (let i = 0; i < rays; i++) {
          const angle = i * TAU / rays + (head ? 0 : 0.25);
          const dx = Math.cos(angle);
          const dy = Math.sin(angle);
          front.moveTo(x + dx * distance, y + dy * distance);
          front.lineTo(x + dx * (distance + 8), y + dy * (distance + 8));
        }
        front.stroke();
      }

      front.textAlign = 'center';
      front.font = gold || head ? '900 24px system-ui, sans-serif' : '800 20px system-ui, sans-serif';
      const label = format.format(points);
      const textX = clamp(x, 48, width - 48);
      const textY = clamp(y - 16 - travel * 0.085, top + 35, height - 12);
      front.fillText(points > 0 ? '+' + label : label, textX, textY);
      if (gold || head || decoy) {
        front.font = '800 13px system-ui, sans-serif';
        front.fillText(gold ? 'GOLD' : head ? 'BULLSEYE' : 'DECOY', textX, textY - 23);
      }
    } finally {
      front.restore();
    }
  }

  function showRanks(element, record = false) {
    const rows = [];
    for (let i = 0; i < 5; i++) {
      const entry = board.entries[i];
      const row = document.createElement('li');
      const rank = document.createElement('span');
      const score = document.createElement('span');
      const letter = document.createElement('span');
      rank.className = 'rank';
      rank.textContent = String(i + 1).padStart(2, '0');
      score.textContent = entry ? format.format(entry.score) : '—';
      letter.className = 'rank-grade';
      letter.textContent = entry ? grade(entry.score, entry.accuracy) : '';
      if (!entry) row.className = 'empty';
      if (record && i === 0) row.className = 'is-record';
      row.append(rank, score, letter);
      rows.push(row);
    }
    element.replaceChildren(...rows);
    const heading = element.parentElement.querySelector('h2');
    heading.firstChild.nodeValue = board.persistent ? 'Local leaderboard ' : 'This session ';
  }

  function showResult() {
    const result = game.result;
    $('final-score').textContent = format.format(result.score);
    $('final-accuracy').textContent = percent(result.accuracy);
    $('reaction').textContent = result.reaction === null ? '—' : format.format(Math.round(result.reaction)) + ' ms';
    $('best-combo').textContent = format.format(result.bestCombo);
    $('headshots').textContent = format.format(result.headshots);
    $('grade').textContent = result.grade;
    $('record').hidden = !result.record;
    showRanks($('result-scores'), result.record);
    returnSecond = undefined;
    renderClock(game.deadline);
    $('again').focus({ preventScroll: true });
    audio.play('finish');
  }

  function renderStats() {
    const tier = multiplier(game.combo);
    const progress = tier === 5 ? 5 : game.combo % 5;
    HUD.score.textContent = format.format(game.score);
    HUD.multiplier.textContent = '×' + tier;
    HUD.accuracy.textContent = percent(rate(game.hits, game.shots));
    HUD.combo.textContent = format.format(game.combo);
    HUD.progress.setAttribute('aria-valuenow', progress);
    HUD.progress.setAttribute('aria-valuetext', tier === 5 ? 'Max multiplier' : progress + ' / 5');
    Array.from(HUD.progress.children).forEach((pip, i) => pip.classList.toggle('filled', i < progress));
  }

  function syncPhase() {
    const phase = game.phase;
    if (phase === shownPhase) return;
    shownPhase = phase;
    stage.dataset.phase = phase;
    $('title').hidden = phase !== 'title';
    $('result').hidden = phase !== 'result';
    $('restart').hidden = phase !== 'playing';
    $('hud').hidden = phase !== 'playing';
    canvas.hidden = phase === 'result';
    if (phase === 'title') showRanks($('title-scores'));
    if (phase === 'result') showResult();
    if (phase === 'playing') renderStats();
    resize();
    if (phase === 'title') drawDemo(gameTime());
  }

  function renderClock(now) {
    const remaining = Math.max(0, game.deadline - now);
    const seconds = Math.ceil(remaining / 1000);
    HUD.fill.style.transform = 'scaleX(' + (remaining / ROUND_MS) + ')';
    if (seconds === visibleSecond) return;
    HUD.timer.nodeValue = seconds;
    HUD.clock.classList.toggle('urgent', seconds > 0 && seconds <= 10);
    if (seconds > 0 && seconds <= 3) audio.play('count');
    visibleSecond = seconds;
  }

  function start() {
    if (document.hidden) return;
    syncSuspension();
    audio.unlock();
    const now = gameTime();
    game.start(now);
    visibleSecond = undefined;
    effects.length = 0;
    levelBanner.hidden = true;
    syncPhase();
    renderStats();
    renderClock(now);
    drawArena(now);
  }

  function frame(timestamp) {
    // 先续排。一次绘制异常也不能中断时钟、后续绘制或结算。
    requestAnimationFrame(frame);
    if (pausedAt !== null) return;
    // 手势可能刚发生在本帧的时间戳之后，以开局时间为下限。
    const time = gameTime(timestamp);
    const now = game.phase === 'playing' ? Math.max(time, game.lastFrame) : time;
    game.advance(now);
    syncPhase();
    if (game.phase === 'playing') {
      renderClock(now);
      if (!levelBanner.hidden && now >= levelUntil) levelBanner.hidden = true;
      drawArena(now);
    } else if (game.phase === 'result') {
      const seconds = Math.ceil((game.returnAt - now) / 1000);
      if (seconds !== returnSecond) {
        $('return-time').textContent = seconds + 's idle — back to title';
        returnSecond = seconds;
      }
    } else if (!reduceMotion.matches) {
      drawDemo(now);
    }
  }

  function toggleMute() {
    const muted = audio.toggle();
    $('mute').setAttribute('aria-pressed', String(muted));
    $('sound-state').textContent = muted ? 'Sound off' : 'Sound on';
  }

  canvas.addEventListener('pointerdown', event => {
    if (game.phase !== 'playing' || pausedAt !== null || event.button !== 0 || !event.isPrimary) return;
    if (event.pointerType === 'touch') event.preventDefault();
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const now = gameTime();
    const x = (event.clientX - rect.left) * viewWidth / rect.width;
    const y = (event.clientY - rect.top) * viewHeight / rect.height;
    if (y < game.bounds.top) return;
    const hit = game.shoot(x, y, now);
    if (!hit) {
      syncPhase();
      return;
    }
    audio.unlock();
    audio.play('shot');
    if (hit.kind !== 'miss') audio.play(hit.kind, multiplier(game.combo));
    if (hit.level) {
      audio.play('level');
      levelUntil = now + LEVEL_MS;
      levelBanner.hidden = false;
      levelBanner.textContent = 'Multiplier up ×' + hit.level;
    }
    if (effects.length === 24) effects.shift();
    effects.push({ ...hit, time: now });
    renderStats();
    drawArena(now);
  });

  for (const id of ['start', 'again', 'restart']) $(id).addEventListener('click', start);
  $('mute').addEventListener('click', toggleMute);
  const activity = () => {
    if (pausedAt === null) game.activity(gameTime());
  };
  window.addEventListener('contextmenu', event => {
    if (game.phase === 'playing') event.preventDefault();
  });
  document.addEventListener('visibilitychange', syncSuspension);
  window.addEventListener('blur', syncSuspension);
  window.addEventListener('focus', syncSuspension);
  reduceMotion.addEventListener('change', resizeArena);
  window.addEventListener('pointermove', activity, { passive: true });
  window.addEventListener('pointerdown', activity, { passive: true });
  window.addEventListener('keydown', event => {
    activity();
    if (event.repeat || event.altKey || event.ctrlKey || event.metaKey) return;
    switch (event.key.toLowerCase()) {
      case 'r': event.preventDefault(); start(); break;
      case 'm': event.preventDefault(); toggleMute(); break;
    }
  });
  new ResizeObserver(resizeArena).observe(stage);
  window.addEventListener('resize', resizeArena);
  syncSuspension();
  syncPhase();
  requestAnimationFrame(frame);
})();
