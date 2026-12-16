/* Unwind — Squishy: multi-touch soft body. Characters (blob, bread, peach, cat), textures (gloss, glitter, matte), materials (bouncy, clay, slime) */
(() => {
  'use strict';
  const { $, sfx, tone, noise, haptic, screens, store } = window.UNWIND;
  const cv = $('#sq'), ctx = cv.getContext('2d'), nEl = $('#sq-n'), moodEl = $('#sq-mood');
  const PAL = { peach: ['#FFC2AC', '#F48A66', '#C94A26'], mint: ['#C2F2DF', '#5CCFA6', '#25866A'], lilac: ['#DDD4FF', '#A893F5', '#5B3FC8'], sky: ['#C8E4FF', '#5FA8F0', '#2A66B4'], lemon: ['#FFF1B0', '#FFD24A', '#C99212'],
    bread: ['#FBE3B4', '#E6A95E', '#A8662A'], cat: ['#FFE2C0', '#F5A65B', '#B8661E'], fruit: ['#FFD8C2', '#FF9E85', '#E2605A'] };
  const CHARS = [{ id: 'blob', name: 'Blob', pal: 'peach' }, { id: 'bread', name: 'Bread', pal: 'bread' }, { id: 'peach', name: 'Peach', pal: 'fruit' }, { id: 'cat', name: 'Cat', pal: 'cat' }];
  const N = 64;
  const px = new Float32Array(N), py = new Float32Array(N), vx = new Float32Array(N), vy = new Float32Array(N);
  const rx = new Float32Array(N), ry = new Float32Array(N), fx = new Float32Array(N), fy = new Float32Array(N);
  const st = store.get('squishy', { char: 'blob', mat: 'bouncy', tex: 'gloss', pal: null, count: 0 });
  let W = 0, H = 0, dpr = 1, hx = 0, hy = 0, R0 = 120, A0 = 1, inited = false, reform = 0, mood = '', clock = 0, stretched = false, pressSum = 0;
  let pal = PAL[st.pal || (CHARS.find(c => c.id === st.char) || CHARS[0]).pal] || PAL.peach;
  const ptrs = new Map(), drops = [];
  const glitter = Array.from({ length: 70 }, () => ({ u: Math.random() * 2 - 1, v: Math.random() * 2 - 1, p: Math.random() * 6.28, s: 1 + Math.random() * 2 }));
  const save = () => store.set('squishy', st);

  /* UI */
  const chars = $('#sq-chars');
  CHARS.forEach(c => {
    const b = document.createElement('button'); b.className = 'chip'; b.textContent = c.name; b.dataset.id = c.id;
    b.addEventListener('click', () => { st.char = c.id; st.pal = null; pal = PAL[c.pal]; save(); shapeRest(); reform = 0.8; paintUI(); sfx.squish(0.3); haptic(); });
    chars.appendChild(b);
  });
  const sw = $('#sq-sw');
  ['peach', 'mint', 'lilac', 'sky', 'lemon'].forEach(k => {
    const b = document.createElement('button'); b.className = 'dot'; b.style.setProperty('--c', PAL[k][1]); b.dataset.k = k; b.setAttribute('aria-label', k);
    b.addEventListener('click', () => { st.pal = k; pal = PAL[k]; save(); paintUI(); haptic(); sfx.squish(0.2); });
    sw.appendChild(b);
  });
  document.querySelectorAll('#s-squishy [data-m]').forEach(b => b.addEventListener('click', () => {
    st.mat = b.dataset.m; save(); if (st.mat === 'bouncy') { shapeRest(); reform = 0.6; } paintUI(); haptic(); sfx.click();
  }));
  document.querySelectorAll('#s-squishy [data-t]').forEach(b => b.addEventListener('click', () => { st.tex = b.dataset.t; save(); paintUI(); haptic(); sfx.click(); }));
  $('#sq-reset').addEventListener('click', () => { shapeRest(); reform = 1.2; sfx.boing(0.6); haptic(true); });
  function paintUI() {
    chars.querySelectorAll('.chip').forEach(b => b.setAttribute('aria-pressed', b.dataset.id === st.char));
    sw.querySelectorAll('.dot').forEach(b => b.setAttribute('aria-pressed', b.dataset.k === st.pal));
    document.querySelectorAll('#s-squishy [data-m]').forEach(b => b.setAttribute('aria-pressed', b.dataset.m === st.mat));
    document.querySelectorAll('#s-squishy [data-t]').forEach(b => b.setAttribute('aria-pressed', b.dataset.t === st.tex));
    nEl.textContent = st.count;
  }

  /* rest shapes */
  const wrapA = a => Math.atan2(Math.sin(a), Math.cos(a));
  function shapeRest() {
    for (let i = 0; i < N; i++) {
      const th = i / N * Math.PI * 2, c = Math.cos(th), s = Math.sin(th);
      let x, y;
      if (st.char === 'bread') { const n = 3.2; x = Math.sign(c) * Math.pow(Math.abs(c), 2 / n) * 1.2; y = Math.sign(s) * Math.pow(Math.abs(s), 2 / n) * 0.78; if (s < 0) y *= 1.12; }
      else if (st.char === 'peach') { const r = 1 - 0.14 * Math.exp(-((wrapA(th + Math.PI / 2) / 0.24) ** 2)); x = r * c * 1.02; y = r * s * 0.98 + (s > 0 ? 0.06 * s ** 6 : 0); }
      else if (st.char === 'cat') { const e = a => Math.exp(-((wrapA(th - a) / 0.16) ** 2)); const r = 1 + 0.55 * e(-Math.PI / 2 - 0.72) + 0.55 * e(-Math.PI / 2 + 0.72); x = r * c * 1.08; y = r * s * 0.9; }
      else { x = c * 1.12; y = s * 0.88; }
      rx[i] = x * R0; ry[i] = y * R0;
    }
    A0 = polyArea(rx, ry);
  }
  function polyArea(X, Y) { let s = 0; for (let i = 0; i < N; i++) { const j = (i + 1) % N; s += X[i] * Y[j] - X[j] * Y[i]; } return s / 2; }
  function resize() {
    const r = cv.getBoundingClientRect(); if (!r.width || !r.height) return;
    const ox = hx, oy = hy;
    W = r.width; H = r.height; dpr = Math.min(3, window.devicePixelRatio || 1);
    cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); hx = W / 2; hy = H * 0.56;
    if (!inited) {
      R0 = Math.max(60, Math.min(W * 0.3, H * 0.25, 140)); shapeRest();
      for (let i = 0; i < N; i++) { px[i] = hx + rx[i]; py[i] = hy + ry[i]; }
      inited = true;
    } else for (let i = 0; i < N; i++) { px[i] += hx - ox; py[i] += hy - oy; }
  }
  function inside(x, y) { let c = false; for (let i = 0, j = N - 1; i < N; j = i++) if ((py[i] > y) !== (py[j] > y) && x < (px[j] - px[i]) * (y - py[i]) / (py[j] - py[i]) + px[i]) c = !c; return c; }
  function nearest(x, y) { let bi = 0, bd = 1e9; for (let i = 0; i < N; i++) { const d = Math.hypot(px[i] - x, py[i] - y); if (d < bd) { bd = d; bi = i; } } return { i: bi, d: bd }; }
  const pos = e => { const r = cv.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  const plop = () => { tone('sine', 420, 140, 0.12, 0.35); noise(0.06, 0.3, 'lowpass', 900, 300, 2); };

  cv.addEventListener('pointerdown', e => {
    e.preventDefault(); try { cv.setPointerCapture(e.pointerId); } catch (x) {}
    const p = pos(e), nr = nearest(p.x, p.y), ins = inside(p.x, p.y);
    const m = nr.d < 46 ? 'grab' : ins ? 'press' : 'push';
    const P = { x: p.x, y: p.y, m, t0: performance.now(), s: 0, att: null };
    if (m === 'grab') {
      const w = [0.1, 0.3, 0.6, 0.9, 1, 0.9, 0.6, 0.3, 0.1];
      P.att = w.map((wt, k) => { const j = (nr.i + k - 4 + N) % N; return { j, w: wt, ox: px[j] - p.x, oy: py[j] - p.y }; });
    }
    ptrs.set(e.pointerId, P);
    if (m !== 'push') { st.count++; nEl.textContent = st.count; if (st.count % 10 === 0) save(); }
    if (m === 'press') { sfx.squish(0.5 + 0.2 * ptrs.size); haptic(ptrs.size > 1); }
    else if (m === 'grab') { sfx.squish(0.25); haptic(); } else haptic();
  });
  cv.addEventListener('pointermove', e => { const P = ptrs.get(e.pointerId); if (!P) return; const p = pos(e); P.x = p.x; P.y = p.y; });
  function release(e) {
    const P = ptrs.get(e.pointerId); if (!P) return; ptrs.delete(e.pointerId);
    const held = performance.now() - P.t0;
    if (P.m === 'press') {
      if (held < 200) { for (let i = 0; i < N; i++) { const dx = px[i] - P.x, dy = py[i] - P.y, d = Math.hypot(dx, dy) || 1, inf = Math.max(0, 1 - d / (R0 * 1.9)); vx[i] += dx / d * 1100 * inf; vy[i] += dy / d * 1100 * inf; } sfx.squish(1); sfx.boing(0.9); haptic(true); }
      else { sfx.boing(Math.min(1, 0.3 + P.s * 0.6)); haptic(); }
    } else if (P.m === 'grab') { if (st.mat === 'slime') plop(); else sfx.boing(stretched ? 1 : 0.45); haptic(stretched); }
  }
  cv.addEventListener('pointerup', release); cv.addEventListener('pointercancel', release);
  const stopTouch = e => { if (e.cancelable) e.preventDefault(); };
  cv.addEventListener('touchstart', stopTouch, { passive: false }); cv.addEventListener('touchmove', stopTouch, { passive: false });

  function spring(i, j, k, c) {
    const dx = px[j] - px[i], dy = py[j] - py[i], d = Math.hypot(dx, dy) || 0.001, L = Math.hypot(rx[j] - rx[i], ry[j] - ry[i]);
    const ux = dx / d, uy = dy / d, rv = (vx[j] - vx[i]) * ux + (vy[j] - vy[i]) * uy, f = k * (d - L) + c * rv;
    fx[i] += f * ux; fy[i] += f * uy; fx[j] -= f * ux; fy[j] -= f * uy;
  }
  function step(dt) {
    let cx = 0, cy = 0, mvx = 0, mvy = 0;
    for (let i = 0; i < N; i++) { cx += px[i]; cy += py[i]; mvx += vx[i]; mvy += vy[i]; }
    cx /= N; cy /= N; mvx /= N; mvy /= N;
    pressSum = 0;
    for (const P of ptrs.values()) if (P.m === 'press') { P.s = Math.min(1.5, P.s + dt * (P.s < 1 ? 4 : 0.35)); pressSum += P.s; }
    const mat = reform > 0 ? 'bouncy' : st.mat, slime = mat === 'slime', clay = mat === 'clay';
    const kS = (clay ? 5 : slime ? 9 : 58) / (1 + pressSum * 1.4);
    const A0e = A0 * (1 + Math.min(1.1, 0.34 * pressSum)), A = polyArea(px, py);
    const pr = (A0e - A) / A0e * (slime ? 5000 : 7500);
    fx.fill(0); fy.fill(0);
    for (let i = 0; i < N; i++) { fx[i] += kS * (cx + rx[i] - px[i]); fy[i] += kS * (cy + ry[i] - py[i]); }
    const kN = slime ? 900 : 1500;
    for (let i = 0; i < N; i++) { spring(i, (i + 1) % N, kN, 14); spring(i, (i + 2) % N, slime ? 120 : 320, 4); }
    for (let i = 0; i < N; i++) { const a = (i - 1 + N) % N, b = (i + 1) % N, tx = px[b] - px[a], ty = py[b] - py[a], l = Math.hypot(tx, ty) || 1; fx[i] += ty / l * pr; fy[i] += -tx / l * pr; }
    const kH = ptrs.size ? 3 : 9;
    for (let i = 0; i < N; i++) { fx[i] += kH * (hx - cx) - 2.5 * mvx; fy[i] += kH * (hy - cy) - 2.5 * mvy; }
    for (const [id, P] of ptrs) {
      if (P.m === 'grab') {
        const kG = slime ? 260 : 1200;
        let ax = 0, ay = 0, wsum = 0;
        for (const t of P.att) { const j = t.j; fx[j] += t.w * (kG * (P.x + t.ox - px[j]) - 30 * vx[j]); fy[j] += t.w * (kG * (P.y + t.oy - py[j]) - 30 * vy[j]); ax += px[j] * t.w; ay += py[j] * t.w; wsum += t.w; }
        if (slime) { // strands snap when pulled too far
          P.sx = ax / wsum; P.sy = ay / wsum; const gap = Math.hypot(P.x - P.sx, P.y - P.sy);
          if (gap > R0 * 1.25) { for (let k = 0; k < 10; k++) drops.push({ x: P.sx + (P.x - P.sx) * Math.random(), y: P.sy + (P.y - P.sy) * Math.random(), vx: (Math.random() - 0.5) * 120, vy: Math.random() * -80, t: 0 }); P.m = 'none'; plop(); haptic(true); }
        }
      } else if (P.m === 'press') {
        for (let i = 0; i < N; i++) { const dx = px[i] - P.x, dy = py[i] - P.y, d = Math.hypot(dx, dy) || 1, inf = Math.max(0, 1 - d / (R0 * 1.7)); fx[i] += dx / d * 2800 * P.s * inf; fy[i] += dy / d * 2800 * P.s * inf; }
      }
    }
    const damp = Math.exp(-(clay ? 7 : slime ? 3.5 : 2.4) * dt);
    for (let i = 0; i < N; i++) { vx[i] = (vx[i] + fx[i] * dt) * damp; vy[i] = (vy[i] + fy[i] * dt) * damp; px[i] += vx[i] * dt; py[i] += vy[i] * dt; }
    for (const P of ptrs.values()) {
      if (P.m !== 'push') continue;
      for (let i = 0; i < N; i++) { const dx = px[i] - P.x, dy = py[i] - P.y, d = Math.hypot(dx, dy); if (d < 34) { const nx = d ? dx / d : 1, ny = d ? dy / d : 0; px[i] = P.x + nx * 34; py[i] = P.y + ny * 34; const vn = vx[i] * nx + vy[i] * ny; if (vn < 0) { vx[i] -= vn * nx; vy[i] -= vn * ny; } } }
    }
    for (let i = 0; i < N; i++) {
      if (px[i] < 6) { px[i] = 6; vx[i] *= -0.3; } else if (px[i] > W - 6) { px[i] = W - 6; vx[i] *= -0.3; }
      if (py[i] < 6) { py[i] = 6; vy[i] *= -0.3; } else if (py[i] > H - 6) { py[i] = H - 6; vy[i] *= -0.3; }
    }
    if (clay || slime) { const r = 1 - Math.exp(-(clay ? 2.2 : 0.8) * dt); for (let i = 0; i < N; i++) { rx[i] += (px[i] - cx - rx[i]) * r; ry[i] += (py[i] - cy - ry[i]) * r; } }
    if (reform > 0) reform -= dt;
    for (const d of drops) { d.t += dt; d.vy += 600 * dt; d.x += d.vx * dt; d.y += d.vy * dt; }
    for (let i = drops.length - 1; i >= 0; i--) if (drops[i].t > 0.9) drops.splice(i, 1);
  }

  function blobPath() {
    ctx.beginPath(); ctx.moveTo((px[N - 1] + px[0]) / 2, (py[N - 1] + py[0]) / 2);
    for (let i = 0; i < N; i++) { const j = (i + 1) % N; ctx.quadraticCurveTo(px[i], py[i], (px[i] + px[j]) / 2, (py[i] + py[j]) / 2); }
    ctx.closePath();
  }
  function draw() {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, W, H);
    let minX = 1e9, maxX = -1e9, minY = 1e9, maxY = -1e9, cx = 0, cy = 0;
    for (let i = 0; i < N; i++) { cx += px[i]; cy += py[i]; minX = Math.min(minX, px[i]); maxX = Math.max(maxX, px[i]); minY = Math.min(minY, py[i]); maxY = Math.max(maxY, py[i]); }
    cx /= N; cy /= N;
    const bw = maxX - minX, bh = maxY - minY, slime = st.mat === 'slime';
    let maxD = 0; for (let i = 0; i < N; i++) maxD = Math.max(maxD, Math.hypot(px[i] - cx, py[i] - cy));
    const stretch = maxD / (R0 * (st.char === 'cat' ? 1.35 : 1));
    ctx.save(); ctx.translate(cx, maxY + 8); ctx.scale(1, 0.11); ctx.beginPath(); ctx.arc(0, 0, bw * 0.46, 0, Math.PI * 2); ctx.fillStyle = 'rgba(30,34,51,0.12)'; ctx.fill(); ctx.restore();
    // slime strands
    if (slime) for (const P of ptrs.values()) {
      if (P.m !== 'grab' || P.sx === undefined) continue;
      const gap = Math.hypot(P.x - P.sx, P.y - P.sy); if (gap < 12) continue;
      const w = Math.max(3, 22 * (1 - gap / (R0 * 1.3))), nx = -(P.y - P.sy) / gap, ny = (P.x - P.sx) / gap, mx = (P.x + P.sx) / 2, my = (P.y + P.sy) / 2 + gap * 0.12;
      ctx.fillStyle = pal[1]; ctx.globalAlpha = 0.85; ctx.beginPath();
      ctx.moveTo(P.sx + nx * w * 1.6, P.sy + ny * w * 1.6); ctx.quadraticCurveTo(mx + nx * w * 0.4, my + ny * w * 0.4, P.x + nx * w * 0.6, P.y + ny * w * 0.6);
      ctx.lineTo(P.x - nx * w * 0.6, P.y - ny * w * 0.6); ctx.quadraticCurveTo(mx - nx * w * 0.4, my - ny * w * 0.4, P.sx - nx * w * 1.6, P.sy - ny * w * 1.6); ctx.closePath(); ctx.fill();
      ctx.beginPath(); ctx.arc(P.x, P.y, w * 0.9, 0, 7); ctx.fill(); ctx.globalAlpha = 1;
    }
    blobPath();
    const g = ctx.createRadialGradient(cx - bw * 0.2, minY + bh * 0.28, 4, cx, cy, Math.max(bw, bh) * 0.75);
    if (st.tex === 'matte') { g.addColorStop(0, pal[1]); g.addColorStop(1, pal[2]); } else { g.addColorStop(0, pal[0]); g.addColorStop(0.5, pal[1]); g.addColorStop(1, pal[2]); }
    ctx.globalAlpha = slime ? 0.84 : 1; ctx.fillStyle = g; ctx.fill(); ctx.globalAlpha = 1;
    ctx.save(); blobPath(); ctx.clip();
    if (st.char === 'bread') { ctx.lineWidth = Math.max(8, R0 * 0.12); ctx.strokeStyle = pal[2]; ctx.globalAlpha = 0.55; blobPath(); ctx.stroke(); ctx.globalAlpha = 0.45; ctx.strokeStyle = '#FFF3D6'; ctx.lineWidth = 4; ctx.lineCap = 'round'; for (let k = -1; k <= 1; k++) { ctx.beginPath(); ctx.moveTo(cx + k * bw * 0.22 - bw * 0.06, minY + bh * 0.14); ctx.quadraticCurveTo(cx + k * bw * 0.22, minY + bh * 0.1, cx + k * bw * 0.22 + bw * 0.06, minY + bh * 0.2); ctx.stroke(); } ctx.globalAlpha = 1; }
    if (st.tex !== 'matte') { const hr = Math.min(bw, bh) * 0.28, hx2 = cx - bw * 0.2, hy2 = minY + bh * 0.24, hg = ctx.createRadialGradient(hx2, hy2, 0, hx2, hy2, hr); hg.addColorStop(0, 'rgba(255,255,255,' + (slime ? 0.7 : 0.45) + ')'); hg.addColorStop(1, 'rgba(255,255,255,0)'); ctx.fillStyle = hg; ctx.fillRect(hx2 - hr, hy2 - hr, hr * 2, hr * 2); }
    if (slime) { ctx.fillStyle = 'rgba(255,255,255,.35)'; for (let k = 0; k < 6; k++) { const a = k * 1.7 + 0.5, r = (0.2 + (k % 3) * 0.12); ctx.beginPath(); ctx.arc(cx + Math.cos(a) * bw * r, cy + Math.sin(a) * bh * r, 3 + (k % 3) * 2, 0, 7); ctx.fill(); } }
    if (st.tex === 'glitter') for (const s of glitter) { const a = 0.4 + 0.6 * Math.abs(Math.sin(clock * 3 + s.p)), x = cx + s.u * bw * 0.45, y = cy + s.v * bh * 0.45; ctx.fillStyle = 'rgba(255,255,255,' + a.toFixed(2) + ')'; ctx.beginPath(); ctx.moveTo(x, y - s.s * 2); ctx.lineTo(x + s.s * 0.6, y); ctx.lineTo(x, y + s.s * 2); ctx.lineTo(x - s.s * 0.6, y); ctx.fill(); }
    for (const P of ptrs.values()) {
      if (P.m === 'push' || P.m === 'none') continue;
      const s = P.m === 'press' ? Math.min(1, P.s) : 0.5, r = P.m === 'press' ? 40 + 26 * s : 22;
      const dg = ctx.createRadialGradient(P.x, P.y, 0, P.x, P.y, r * 1.5); dg.addColorStop(0, 'rgba(40,10,0,' + (0.22 * s).toFixed(3) + ')'); dg.addColorStop(1, 'rgba(40,10,0,0)');
      ctx.fillStyle = dg; ctx.fillRect(P.x - r * 1.5, P.y - r * 1.5, r * 3, r * 3);
    }
    ctx.restore();
    // character details
    const fcx = cx, fcy = cy - bh * (st.char === 'bread' ? 0.0 : 0.04);
    const ex = Math.max(14, Math.min(44, bw * (st.char === 'cat' ? 0.15 : 0.17))), es = Math.max(4, Math.min(11, Math.min(bw, bh) * 0.055));
    if (st.char === 'peach') {
      const top = { x: px[Math.round(N * 0.75)], y: py[Math.round(N * 0.75)] };
      ctx.strokeStyle = pal[2]; ctx.globalAlpha = 0.45; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(top.x, top.y + 4); ctx.quadraticCurveTo(top.x - bw * 0.08, top.y + bh * 0.2, top.x - bw * 0.02, top.y + bh * 0.32); ctx.stroke(); ctx.globalAlpha = 1;
      ctx.fillStyle = '#5DAA5A'; ctx.beginPath(); ctx.ellipse(top.x + 16, top.y - 6, 18, 8, -0.5, 0, 7); ctx.fill();
      ctx.strokeStyle = '#7A5230'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(top.x, top.y + 2); ctx.lineTo(top.x + 2, top.y - 10); ctx.stroke();
    }
    if (st.char === 'cat') {
      for (const a of [-Math.PI / 2 - 0.72, -Math.PI / 2 + 0.72]) {
        const i = Math.round(((a + Math.PI * 2) % (Math.PI * 2)) / (Math.PI * 2) * N) % N, tx = px[i], ty = py[i];
        ctx.fillStyle = '#FFB3C1'; ctx.beginPath(); ctx.moveTo(tx + (cx - tx) * 0.12, ty + (cy - ty) * 0.12); ctx.lineTo(tx + (cx - tx) * 0.32 - 10, ty + (cy - ty) * 0.32); ctx.lineTo(tx + (cx - tx) * 0.32 + 10, ty + (cy - ty) * 0.32); ctx.fill();
      }
      ctx.strokeStyle = 'rgba(30,34,51,.55)'; ctx.lineWidth = 2;
      for (const s of [-1, 1]) for (const k of [-1, 0, 1]) { ctx.beginPath(); ctx.moveTo(fcx + s * ex * 1.2, fcy + es * 3 + k * 6); ctx.lineTo(fcx + s * ex * 2.4, fcy + es * 2.6 + k * 10); ctx.stroke(); }
    }
    const squash = (bw / Math.max(1, bh)) / 1.27 - 1, closed = pressSum > 0.25 || squash > 0.45 || stretch > 1.55;
    ctx.fillStyle = '#1E2233'; ctx.strokeStyle = '#1E2233'; ctx.lineCap = 'round'; ctx.lineWidth = Math.max(2.5, es * 0.55);
    for (const s of [-1, 1]) {
      const x = fcx + s * ex, y = fcy;
      if (closed) { ctx.beginPath(); ctx.moveTo(x - es * 1.2, y - es * 0.3); ctx.quadraticCurveTo(x, y + es * 1.1, x + es * 1.2, y - es * 0.3); ctx.stroke(); }
      else { ctx.beginPath(); ctx.ellipse(x, y, es * 0.8, es, 0, 0, Math.PI * 2); ctx.fill(); ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(x - es * 0.25, y - es * 0.35, es * 0.28, 0, 7); ctx.fill(); ctx.fillStyle = '#1E2233'; }
      ctx.fillStyle = 'rgba(255,120,150,0.5)'; ctx.beginPath(); ctx.ellipse(fcx + s * ex * 1.55, fcy + es * 1.9, es * 1.3, es * 0.6, 0, 0, Math.PI * 2); ctx.fill(); ctx.fillStyle = '#1E2233';
    }
    const my = fcy + es * 2.6;
    if (st.char === 'cat') { ctx.fillStyle = '#F08AA0'; ctx.beginPath(); ctx.moveTo(fcx - es * 0.6, my - es * 0.9); ctx.lineTo(fcx + es * 0.6, my - es * 0.9); ctx.lineTo(fcx, my - es * 0.2); ctx.fill(); ctx.fillStyle = '#1E2233'; }
    ctx.beginPath();
    if (stretch > 1.45) { ctx.ellipse(fcx, my + es * 0.4, es * 0.9, es * 1.3, 0, 0, Math.PI * 2); ctx.fill(); }
    else if (pressSum > 0.25) { const w = es * 2.4; ctx.moveTo(fcx - w, my); ctx.quadraticCurveTo(fcx - w / 2, my - es, fcx, my); ctx.quadraticCurveTo(fcx + w / 2, my + es, fcx + w, my); ctx.stroke(); }
    else if (st.char === 'cat') { const w = es * 1.1; ctx.moveTo(fcx - w * 1.6, my); ctx.quadraticCurveTo(fcx - w * 0.8, my + es, fcx, my); ctx.quadraticCurveTo(fcx + w * 0.8, my + es, fcx + w * 1.6, my); ctx.stroke(); }
    else { const w = es * 2; ctx.moveTo(fcx - w, my - es * 0.3); ctx.quadraticCurveTo(fcx, my + es * 1.6, fcx + w, my - es * 0.3); ctx.stroke(); }
    ctx.fillStyle = pal[1]; for (const d of drops) { ctx.globalAlpha = Math.max(0, 1 - d.t / 0.9); ctx.beginPath(); ctx.arc(d.x, d.y, 4, 0, 7); ctx.fill(); } ctx.globalAlpha = 1;
    if (stretch > 1.6 && !stretched) { stretched = true; sfx.creak(); haptic(); } else if (stretch < 1.35) stretched = false;
    const md = ptrs.size >= 3 ? 'Ahh, all the fingers' : stretch > 1.5 ? (slime ? 'Ooze!' : 'Stretchy!') : pressSum > 1 ? 'Squeeeeeze' : pressSum > 0.2 ? 'Mmm, squish' : st.count === 0 ? 'Give me a squeeze' : st.mat === 'slime' ? 'Pull me into strands' : st.mat === 'clay' ? 'Mold me' : 'Boing!';
    if (md !== mood) { mood = md; moodEl.textContent = md; }
  }
  screens.squishy = {
    show() { paintUI(); resize(); },
    layout: resize,
    hide() { ptrs.clear(); save(); },
    tick(dt) {
      if (!W) resize(); if (!W) return;
      clock += dt;
      const n = Math.max(1, Math.ceil(dt / (1 / 240))), h = dt / n;
      for (let k = 0; k < n; k++) step(h);
      draw();
    }
  };
})();
