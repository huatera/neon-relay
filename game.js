(() => {
  'use strict';

  const canvas = document.querySelector('#game');
  const ctx = canvas.getContext('2d');
  const wrap = document.querySelector('#canvas-wrap');
  const overlay = document.querySelector('#overlay');
  const startButton = document.querySelector('#start-button');
  const buttonLabel = document.querySelector('#button-label');
  const title = document.querySelector('#overlay-title');
  const eyebrow = document.querySelector('#overlay-eyebrow');
  const description = document.querySelector('#overlay-description');
  const scoreNode = document.querySelector('#score');
  const coresNode = document.querySelector('#cores');
  const bestNode = document.querySelector('#best-score');
  const statusNode = document.querySelector('#status');
  const pauseButton = document.querySelector('#pause-button');
  const soundButton = document.querySelector('#sound-button');

  const state = { mode: 'ready', score: 0, cores: 0, shieldCharges: 0, best: loadBest(), elapsed: 0, lastTime: 0, spawn: 0, coreSpawn: 0, shake: 0, sound: false };
  const player = { x: 0, y: 0, r: 9, speed: 260, trail: [] };
  const keys = new Set();
  const asteroids = [];
  const cores = [];
  const particles = [];
  let width = 0, height = 0, dpr = 1, stars = [], audio;

  bestNode.textContent = pad(state.best);
  resize();
  window.addEventListener('resize', resize);
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', e => keys.delete(e.key.toLowerCase()));
  window.addEventListener('blur', () => {
    keys.clear();
    if (state.mode === 'playing') pause();
  });
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) return;
    keys.clear();
    if (state.mode === 'playing') pause();
  });
  startButton.addEventListener('click', () => {
    if (state.mode === 'paused') resume();
    else if (state.mode !== 'playing') startGame();
  });
  pauseButton.addEventListener('click', () => state.mode === 'playing' ? pause() : state.mode === 'paused' ? resume() : null);
  soundButton.addEventListener('click', () => { state.sound = !state.sound; soundButton.style.color = state.sound ? 'var(--cyan)' : ''; if (state.sound) beep(520, .07, 'sine', .03); });

  document.querySelectorAll('.touch-controls button').forEach(button => {
    const key = ({ up: 'arrowup', down: 'arrowdown', left: 'arrowleft', right: 'arrowright' })[button.dataset.dir];
    const down = e => { e.preventDefault(); keys.add(key); };
    const up = e => { e.preventDefault(); keys.delete(key); };
    button.addEventListener('pointerdown', down);
    button.addEventListener('pointerup', up);
    button.addEventListener('pointercancel', up);
    button.addEventListener('pointerleave', up);
  });

  function loadBest() { try { return Number(localStorage.getItem('neon-relay-best')) || 0; } catch { return 0; } }
  function pad(value) { return String(Math.floor(value)).padStart(5, '0'); }
  function resize() {
    const rect = wrap.getBoundingClientRect();
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    width = Math.max(1, rect.width); height = Math.max(1, rect.height);
    canvas.width = Math.round(width * dpr); canvas.height = Math.round(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    stars = Array.from({ length: Math.floor(width * height / 2500) }, () => ({ x: Math.random() * width, y: Math.random() * height, z: .25 + Math.random() * .8, phase: Math.random() * 6.28 }));
    if (state.mode === 'ready') { player.x = width / 2; player.y = height * .72; }
  }
  function onKeyDown(e) {
    const key = e.key.toLowerCase();
    if (e.repeat && ['enter', 'p', 'escape'].includes(key)) return;
    if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(key)) e.preventDefault();
    keys.add(key);
    if (key === 'enter') {
      if (state.mode === 'paused') resume();
      else if (state.mode !== 'playing') startGame();
    }
    if (key === 'p' || key === 'escape') { if (state.mode === 'playing') pause(); else if (state.mode === 'paused') resume(); }
  }
  function startGame() {
    state.mode = 'playing'; state.score = 0; state.cores = 0; state.shieldCharges = 0; state.elapsed = 0; state.spawn = .4; state.coreSpawn = 3; state.shake = 0;
    asteroids.length = 0; cores.length = 0; particles.length = 0; player.x = width / 2; player.y = height * .75; player.trail.length = 0;
    scoreNode.textContent = pad(0); coresNode.textContent = '00'; statusNode.textContent = '充能中';
    overlay.classList.add('hidden');
  }
  function pause() {
    keys.clear();
    state.mode = 'paused';
    pauseButton.setAttribute('aria-label', '继续游戏');
    setOverlay('信号暂时中断', '暂停<br><em>一下</em>', '深呼吸。陨石带会等你回来。', '继续游戏');
  }
  function resume() {
    state.mode = 'playing';
    pauseButton.setAttribute('aria-label', '暂停游戏');
    overlay.classList.add('hidden');
    lastFrame = performance.now();
  }
  function setOverlay(kicker, heading, copy, button) {
    eyebrow.textContent = kicker; title.innerHTML = heading; description.innerHTML = copy; buttonLabel.textContent = button; overlay.classList.remove('hidden');
  }
  function endGame() {
    state.mode = 'over';
    const finalScore = Math.floor(state.score);
    const newBest = finalScore > state.best;
    if (newBest) { state.best = finalScore; bestNode.textContent = pad(state.best); try { localStorage.setItem('neon-relay-best', String(state.best)); } catch {} }
    statusNode.textContent = '任务结束';
    setOverlay(newBest ? '新纪录 · 信号已存档' : '信号丢失 · 航行结束', '再来<br><em>一局？</em>', `本次得分 ${pad(finalScore)}<br>收集到 ${state.cores} 枚能量核心`, '重新开始');
    burst(player.x, player.y, '#ff6ab7', 28); state.shake = 9; beep(110, .24, 'sawtooth', .045);
  }

  function update(dt) {
    if (state.mode === 'over') { updateEffects(dt); return; }
    if (state.mode !== 'playing') return;
    state.elapsed += dt;
    const speed = player.speed;
    const up = keys.has('w') || keys.has('arrowup'), down = keys.has('s') || keys.has('arrowdown');
    const left = keys.has('a') || keys.has('arrowleft'), right = keys.has('d') || keys.has('arrowright');
    let dx = (right ? 1 : 0) - (left ? 1 : 0), dy = (down ? 1 : 0) - (up ? 1 : 0);
    if (dx && dy) { dx *= .707; dy *= .707; }
    player.x = clamp(player.x + dx * speed * dt, 14, width - 14); player.y = clamp(player.y + dy * speed * dt, 12, height - 12);
    player.trail.unshift({ x: player.x, y: player.y + 10 }); if (player.trail.length > 9) player.trail.pop();

    state.score += dt * (10 + state.elapsed * .18);
    state.spawn -= dt;
    if (state.spawn <= 0) { spawnAsteroid(); state.spawn = Math.max(.22, .82 - state.elapsed * .008) * (.65 + Math.random() * .7); }
    state.coreSpawn -= dt;
    if (state.coreSpawn <= 0) { cores.push({ x: 20 + Math.random() * (width - 40), y: -12, r: 7, phase: Math.random() * 6 }); state.coreSpawn = 3.4 + Math.random() * 2.6; }

    const fallSpeed = 95 + Math.min(state.elapsed * 3.4, 220);
    for (let i = asteroids.length - 1; i >= 0; i--) {
      const a = asteroids[i]; a.y += (fallSpeed + a.extra) * dt; a.rot += a.spin * dt;
      if (a.y > height + a.r + 10) { asteroids.splice(i, 1); continue; }
      if (distance(player.x, player.y, a.x, a.y) < player.r + a.r * .72) {
        if (state.shieldCharges > 0) {
          state.shieldCharges--;
          asteroids.splice(i, 1);
          state.score += 50;
          state.shake = 2.5;
          burst(player.x, player.y, '#74f7e4', 20);
          statusNode.textContent = state.shieldCharges ? `护盾 ×${state.shieldCharges}` : '充能中';
          beep(820, .13, 'triangle', .045);
          continue;
        }
        endGame(); return;
      }
    }
    for (let i = cores.length - 1; i >= 0; i--) {
      const c = cores[i]; c.y += (fallSpeed * .72) * dt; c.phase += dt * 4;
      if (c.y > height + 12) { cores.splice(i, 1); continue; }
      if (distance(player.x, player.y, c.x, c.y) < player.r + c.r + 3) {
        cores.splice(i, 1); state.cores++; state.score += 125; coresNode.textContent = String(state.cores).padStart(2, '0');
        burst(c.x, c.y, '#74f7e4', 12);
        if (state.cores % 3 === 0) {
          state.shieldCharges = Math.min(3, state.shieldCharges + 1);
          statusNode.textContent = `护盾 ×${state.shieldCharges}`;
          burst(c.x, c.y, '#a9fff3', 18);
          beep(940, .16, 'sine', .045);
        } else beep(680 + Math.min(state.cores * 30, 400), .08, 'sine', .035);
      }
    }
    updateEffects(dt);
    scoreNode.textContent = pad(state.score);
  }
  function updateEffects(dt) {
    for (let i = particles.length - 1; i >= 0; i--) { const p = particles[i]; p.x += p.vx * dt; p.y += p.vy * dt; p.life -= dt; if (p.life <= 0) particles.splice(i, 1); }
    state.shake = Math.max(0, state.shake - dt * 18);
  }
  function spawnAsteroid() {
    const r = 8 + Math.random() * 13;
    asteroids.push({ x: r + Math.random() * (width - r * 2), y: -r - 4, r, rot: Math.random() * 6, spin: (Math.random() - .5) * 2.7, extra: Math.random() * 36, seed: Math.random() * 100 });
  }
  function burst(x, y, color, count) {
    for (let i = 0; i < count; i++) { const a = Math.random() * Math.PI * 2, s = 35 + Math.random() * 145; particles.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: .25 + Math.random() * .5, max: .75, color, r: 1 + Math.random() * 2 }); }
  }

  function draw(now) {
    ctx.clearRect(0, 0, width, height);
    const shakeX = state.shake ? (Math.random() - .5) * state.shake : 0;
    const shakeY = state.shake ? (Math.random() - .5) * state.shake : 0;
    ctx.save(); ctx.translate(shakeX, shakeY);
    const bg = ctx.createLinearGradient(0, 0, 0, height); bg.addColorStop(0, '#080d1c'); bg.addColorStop(1, '#0b1020'); ctx.fillStyle = bg; ctx.fillRect(0, 0, width, height);
    for (const s of stars) { const twinkle = .35 + .45 * Math.sin(now * .0015 + s.phase); ctx.globalAlpha = twinkle * s.z; ctx.fillStyle = s.z > .78 ? '#a8fff2' : '#8a9cce'; ctx.fillRect(s.x, s.y, s.z * 1.4, s.z * 1.4); }
    ctx.globalAlpha = 1;
    const horizon = height * .29; ctx.strokeStyle = 'rgba(98,132,211,.075)'; ctx.lineWidth = 1;
    for (let i = 0; i < 9; i++) { const y = horizon + (i * i / 80) * height; ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(width, y); ctx.stroke(); }
    for (let i = -5; i <= 5; i++) { ctx.beginPath(); ctx.moveTo(width / 2 + i * 4, horizon); ctx.lineTo(width / 2 + i * width / 8, height); ctx.stroke(); }
    for (const a of asteroids) drawAsteroid(a);
    for (const c of cores) drawCore(c, now);
    for (const p of particles) { ctx.globalAlpha = Math.max(0, p.life / p.max); ctx.fillStyle = p.color; ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2); ctx.fill(); }
    ctx.globalAlpha = 1;
    if (state.mode !== 'over') drawPlayer(now);
    ctx.restore();
    requestAnimationFrame(frame);
  }
  function drawAsteroid(a) {
    const points = 8; ctx.save(); ctx.translate(a.x, a.y); ctx.rotate(a.rot);
    ctx.beginPath(); for (let i = 0; i <= points; i++) { const angle = i / points * Math.PI * 2; const jitter = .78 + .22 * Math.sin(i * 15.3 + a.seed); const x = Math.cos(angle) * a.r * jitter, y = Math.sin(angle) * a.r * jitter; i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }
    ctx.closePath(); ctx.fillStyle = '#25263d'; ctx.strokeStyle = '#ff6ab7'; ctx.lineWidth = 1.15; ctx.shadowColor = '#ff3e9b'; ctx.shadowBlur = 9; ctx.fill(); ctx.stroke(); ctx.shadowBlur = 0;
    ctx.beginPath(); ctx.moveTo(-a.r * .28, -a.r * .08); ctx.lineTo(a.r * .1, -a.r * .35); ctx.lineTo(a.r * .35, -a.r * .12); ctx.strokeStyle = 'rgba(255,180,221,.36)'; ctx.lineWidth = .7; ctx.stroke(); ctx.restore();
  }
  function drawCore(c, now) {
    ctx.save(); ctx.translate(c.x, c.y); ctx.rotate(c.phase); ctx.shadowColor = '#74f7e4'; ctx.shadowBlur = 15 + Math.sin(now * .008) * 4;
    ctx.strokeStyle = '#74f7e4'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(0, -c.r); ctx.lineTo(c.r * .72, 0); ctx.lineTo(0, c.r); ctx.lineTo(-c.r * .72, 0); ctx.closePath(); ctx.stroke();
    ctx.fillStyle = 'rgba(116,247,228,.16)'; ctx.fill(); ctx.beginPath(); ctx.arc(0, 0, 2, 0, Math.PI * 2); ctx.fillStyle = '#d7fff8'; ctx.fill(); ctx.restore();
  }
  function drawPlayer(now) {
    for (let i = player.trail.length - 1; i >= 0; i--) { const t = player.trail[i]; ctx.globalAlpha = (1 - i / player.trail.length) * .22; ctx.fillStyle = '#74f7e4'; ctx.beginPath(); ctx.arc(t.x, t.y, 2 + (1 - i / player.trail.length) * 3, 0, Math.PI * 2); ctx.fill(); }
    ctx.globalAlpha = 1; ctx.save(); ctx.translate(player.x, player.y); const tilt = (keys.has('a') || keys.has('arrowleft') ? -.13 : 0) + (keys.has('d') || keys.has('arrowright') ? .13 : 0); ctx.rotate(tilt);
    if (state.shieldCharges > 0) {
      ctx.beginPath(); ctx.arc(0, 0, 17 + Math.sin(now * .008) * 1.5, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(116,247,228,.72)'; ctx.lineWidth = 1.2; ctx.shadowColor = '#74f7e4'; ctx.shadowBlur = 13; ctx.stroke(); ctx.shadowBlur = 0;
    }
    ctx.shadowColor = '#74f7e4'; ctx.shadowBlur = 16; ctx.fillStyle = '#a5fff3'; ctx.strokeStyle = '#74f7e4'; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(0, -12); ctx.lineTo(9, 9); ctx.lineTo(0, 5); ctx.lineTo(-9, 9); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.shadowBlur = 0; ctx.beginPath(); ctx.moveTo(-3, 9); ctx.lineTo(0, 13 + Math.random() * 5); ctx.lineTo(3, 9); ctx.fillStyle = '#ffb86b'; ctx.fill(); ctx.restore();
  }
  function frame(now) { const dt = Math.min((now - (state.lastTime || now)) / 1000, .04); state.lastTime = now; update(dt); draw(now); }
  function clamp(v, min, max) { return Math.max(min, Math.min(max, v)); }
  function distance(x1, y1, x2, y2) { return Math.hypot(x1 - x2, y1 - y2); }
  function beep(freq, duration, type, volume) {
    if (!state.sound) return;
    try { audio ||= new (window.AudioContext || window.webkitAudioContext)(); const osc = audio.createOscillator(), gain = audio.createGain(); osc.type = type; osc.frequency.value = freq; gain.gain.setValueAtTime(volume, audio.currentTime); gain.gain.exponentialRampToValueAtTime(.001, audio.currentTime + duration); osc.connect(gain); gain.connect(audio.destination); osc.start(); osc.stop(audio.currentTime + duration); } catch {}
  }

  let lastFrame = 0;
  requestAnimationFrame(frame);
})();
