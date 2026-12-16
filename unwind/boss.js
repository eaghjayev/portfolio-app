/* Unwind — Beat the boss: a photo-real 3D puppet made from one photo, on the device.
   Face mesh (468 points with depth) + person segmentation from vladmandic/human (MIT). */
(() => {
  'use strict';
  const { $, sfx, tone, noise, haptic, screens, prefs, store } = window.UNWIND;
  const TW = 512, TH = 640, GX = 48, GY = 60, NV = (GX + 1) * (GY + 1);
  let boss = null, mode = 'intro';

  /* ---------- sounds and lines ---------- */
  const bsfx = {
    slap() { noise(0.07, 0.9, 'highpass', 1100, null, 0.7); tone('sine', 150, 60, 0.09, 0.45); },
    squeak() { tone('sawtooth', 650, 1400, 0.09, 0.12); tone('sawtooth', 1400, 520, 0.32, 0.1, 0.09); },
    splat() { noise(0.28, 0.75, 'lowpass', 1000, 180, 1); tone('sine', 120, 45, 0.16, 0.4); },
    splash() { noise(0.4, 0.5, 'bandpass', 1900, 450, 0.8); for (let i = 0; i < 4; i++) tone('sine', 900 + Math.random() * 700, 1800, 0.05, 0.06, 0.08 + i * 0.07); },
    bonk() { tone('triangle', 280, 110, 0.14, 0.6); noise(0.04, 0.5, 'bandpass', 900, null, 2); },
    whoosh() { noise(0.16, 0.22, 'bandpass', 500, 2600, 1.2); },
    oof() { tone('sine', 190, 85, 0.16, 0.4); },
    win() { [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => tone('sine', f, null, 0.35, 0.18, i * 0.12)); }
  };
  const OUCH = ['Ow!', 'Hey!', "Let's take this offline!", 'Per my last email…', 'Is this about the deadline?', "I'll circle back!", 'Not the hair!', "Let's put a pin in it!", 'Great feedback!', 'Who approved this?!', 'OK, OK, leave early!', 'Noted!', 'Ouch! Noted for your review!'];
  const IDLE = ['Got a minute?', 'Quick sync?', 'Can you stay late?', 'Small change request…', 'Just one more slide…', 'Per my calendar invite…', "Let me play devil's advocate…", 'Where are we on that?'];
  const pick = a => a[Math.floor(Math.random() * a.length)];
  const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, z: ((a.z || 0) + (b.z || 0)) / 2 });
  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  /* ---------- on-device face mapping ---------- */
  let HL = null;
  const script = src => new Promise((res, rej) => { const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = rej; document.head.appendChild(s); });
  function loadHuman() {
    if (HL) return HL;
    HL = script('vendor/human.js').then(() => script('vendor/hmodels.js')).then(async () => {
      const H = new window.Human.Human({
        modelBasePath: 'unwind-models/', backend: 'webgl', debug: false, filter: { enabled: false }, cacheSensitivity: 0,
        face: { enabled: true, detector: { rotation: true, maxDetected: 1, minConfidence: 0.2, modelPath: 'blazeface.json' }, mesh: { enabled: true, modelPath: 'facemesh.json' },
          iris: { enabled: false }, emotion: { enabled: false }, description: { enabled: false }, antispoof: { enabled: false }, liveness: { enabled: false }, attention: { enabled: false } },
        body: { enabled: false }, hand: { enabled: false }, object: { enabled: false }, gesture: { enabled: false },
        segmentation: { enabled: true, modelPath: 'selfie.json' }
      });
      await H.load();
      return H;
    });
    HL.catch(() => { HL = null; });
    return HL;
  }
  async function analyze(src) {
    try {
      let H;
      try { H = await Promise.race([loadHuman(), new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 90000))]); }
      catch (e) { return { fail: String(e && e.message || e).indexOf('timeout') >= 0 ? 'the face models took too long to download' : 'the face models could not start on this device (' + (e && e.message || e) + ')' }; }
      const r = await H.detect(src), f = r.face && r.face[0];
      if (!f || !f.mesh || f.mesh.length < 468) return { fail: 'no face was found in this photo' };
      let seg = null;
      try { const t = await H.segmentation(src); if (t) { const d = await t.data(); seg = { h: t.shape[0], w: t.shape[1], d }; t.dispose(); } } catch (e) { console.warn('segmentation', e); }
      return { mesh: f.mesh.map(p => ({ x: p[0], y: p[1], z: p[2] })), seg, tris: H.faceTriangulation };
    } catch (e) { console.warn('Face mapping unavailable:', e); return { fail: 'face mapping failed (' + (e && e.message || e) + ')' }; }
  }

  /* ---------- building the puppet ---------- */
  function blurAlpha(a, w, h, passes) {
    const t = new Uint8ClampedArray(a.length);
    for (let p = 0; p < passes; p++) {
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x; t[i] = ((x > 0 ? a[i - 1] : a[i]) + a[i] * 2 + (x < w - 1 ? a[i + 1] : a[i])) >> 2; }
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x; a[i] = ((y > 0 ? t[i - w] : t[i]) + t[i] * 2 + (y < h - 1 ? t[i + w] : t[i])) >> 2; }
    }
  }
  function eyeInfo(c1, c2, up, lo) {
    const c = mid(c1, c2), hw = dist(c1, c2) / 2 * 1.1, hh = Math.max(dist(up, lo) / 2 * 1.4, hw * 0.32);
    return { c, hw, hh, ang: Math.atan2(c2.y - c1.y, c2.x - c1.x) };
  }
  function rigFromMesh(L) {
    const g = i => L[i];
    let eA = eyeInfo(g(33), g(133), g(159), g(145)), eB = eyeInfo(g(362), g(263), g(386), g(374));
    let bA = g(105), bB = g(334), iA = g(107), iB = g(336), cA = g(205), cB = g(425), oA = g(61), oB = g(291);
    if (eA.c.x > eB.c.x) { [eA, eB] = [eB, eA]; [bA, bB] = [bB, bA]; [iA, iB] = [iB, iA]; [cA, cB] = [cB, cA]; [oA, oB] = [oB, oA]; }
    if (eA.ang > Math.PI / 2) eA.ang -= Math.PI; if (eA.ang < -Math.PI / 2) eA.ang += Math.PI;
    if (eB.ang > Math.PI / 2) eB.ang -= Math.PI; if (eB.ang < -Math.PI / 2) eB.ang += Math.PI;
    const up = g(13), lo = g(14), ml = g(78), mr = g(308);
    return {
      eyes: [eA, eB], brows: [bA, bB], inner: [iA, iB], cheeks: [cA, cB], corners: [oA, oB],
      mouth: { c: mid(up, lo), up, lo, hw: dist(ml, mr) / 2 },
      nose: g(1), noseBottom: g(2), chin: g(152), top: g(10),
      faceW: dist(g(234), g(454)), faceH: dist(g(10), g(152)), faceC: mid(g(10), g(152))
    };
  }
  function rigFromDots(eL, eR, m) {
    const ed = dist(eL, eR), fw = ed * 2.15, d = { x: m.x - (eL.x + eR.x) / 2, y: m.y - (eL.y + eR.y) / 2 };
    const E = (e, s) => ({ c: { x: e.x, y: e.y }, hw: 0.24 * ed, hh: 0.1 * ed, ang: 0 });
    const P = (x, y) => ({ x, y, z: 0 });
    const mc = { x: m.x, y: m.y };
    return {
      eyes: [E(eL), E(eR)], brows: [P(eL.x, eL.y - 0.34 * ed), P(eR.x, eR.y - 0.34 * ed)], inner: [P(eL.x + 0.2 * ed, eL.y - 0.3 * ed), P(eR.x - 0.2 * ed, eR.y - 0.3 * ed)],
      cheeks: [P(eL.x - 0.05 * ed, eL.y + 0.5 * ed), P(eR.x + 0.05 * ed, eR.y + 0.5 * ed)], corners: [P(m.x - 0.42 * ed, m.y), P(m.x + 0.42 * ed, m.y)],
      mouth: { c: mc, up: P(m.x, m.y - 0.01 * ed), lo: P(m.x, m.y + 0.01 * ed), hw: 0.4 * ed },
      nose: P(m.x - d.x * 0.45, m.y - d.y * 0.45), noseBottom: P(m.x - d.x * 0.3, m.y - d.y * 0.3), chin: P(m.x, m.y + 0.6 * ed), top: P(m.x, m.y - 2.3 * ed),
      faceW: fw, faceH: fw * 1.22, faceC: P(m.x - d.x * 0.25, m.y - d.y * 0.25 + 0.05 * ed)
    };
  }
  function depthGrid(rig, L, tris) {
    const Z = new Float32Array(NV), fw = rig.faceW, fh = rig.faceH;
    const ex = rig.faceC.x, ey = rig.faceC.y - 0.12 * fh, rxE = fw * 0.82, ryE = fh * 1.05, rz = fw * 0.55;
    const zE = (x, y) => { const q = 1 - ((x - ex) / rxE) ** 2 - ((y - ey) / ryE) ** 2; return q > 0 ? rz * Math.sqrt(q) : 0; };
    let base = 0, T = null;
    if (L && tris) {
      const sil = [234, 454, 10, 152, 127, 356, 58, 288, 21, 251];
      sil.forEach(i => { base += zE(L[i].x, L[i].y) - L[i].z; }); base /= sil.length;
      T = [];
      for (let i = 0; i < tris.length; i += 3) {
        const a = L[tris[i]], b = L[tris[i + 1]], c = L[tris[i + 2]];
        T.push({ a, b, c, x0: Math.min(a.x, b.x, c.x), x1: Math.max(a.x, b.x, c.x), y0: Math.min(a.y, b.y, c.y), y1: Math.max(a.y, b.y, c.y) });
      }
    }
    for (let j = 0, k = 0; j <= GY; j++) for (let i = 0; i <= GX; i++, k++) {
      const x = i / GX * TW, y = j / GY * TH;
      let z = zE(x, y), hit = false;
      if (T) {
        for (const t of T) {
          if (x < t.x0 || x > t.x1 || y < t.y0 || y > t.y1) continue;
          const { a, b, c } = t, d = (b.y - c.y) * (a.x - c.x) + (c.x - b.x) * (a.y - c.y); if (!d) continue;
          const w1 = ((b.y - c.y) * (x - c.x) + (c.x - b.x) * (y - c.y)) / d, w2 = ((c.y - a.y) * (x - c.x) + (a.x - c.x) * (y - c.y)) / d, w3 = 1 - w1 - w2;
          if (w1 >= -0.001 && w2 >= -0.001 && w3 >= -0.001) { z = base + w1 * a.z + w2 * b.z + w3 * c.z; hit = true; break; }
        }
      }
      if (!T) { // drawn or hand-placed faces: add a nose
        const nx = (x - rig.nose.x) / (0.11 * fw), ny = (y - rig.nose.y + 0.05 * fh) / (0.16 * fh);
        z += 0.16 * fw * Math.exp(-(nx * nx + ny * ny));
      }
      Z[k] = z;
    }
    // smooth the seam between the face relief and the rest of the head
    const T2 = new Float32Array(NV);
    for (let pass = 0; pass < 3; pass++) {
      for (let j = 0; j <= GY; j++) for (let i = 0; i <= GX; i++) {
        let s = 0, n = 0;
        for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) { const jj = j + dj, ii = i + di; if (jj < 0 || ii < 0 || jj > GY || ii > GX) continue; s += Z[jj * (GX + 1) + ii]; n++; }
        T2[j * (GX + 1) + i] = s / n;
      }
      Z.set(T2);
    }
    return Z;
  }
  function finishBoss(tex, rig, Z, sample) {
    const ctx = tex.getContext('2d', { willReadFrequently: true });
    const img = ctx.getImageData(0, 0, TW, TH).data, alpha = new Uint8Array(TW * TH);
    for (let i = 0; i < alpha.length; i++) alpha[i] = img[i * 4 + 3];
    const avg = (cx, cy, rw, rh) => { let r = 0, g = 0, b = 0, n = 0; for (let y = Math.round(cy - rh); y <= cy + rh; y++) for (let x = Math.round(cx - rw); x <= cx + rw; x++) { if (x < 0 || y < 0 || x >= TW || y >= TH) continue; const i = (y * TW + x) * 4; if (img[i + 3] > 200) { r += img[i]; g += img[i + 1]; b += img[i + 2]; n++; } } return n ? [r / n / 255, g / n / 255, b / n / 255] : null; };
    const [eA, eB] = rig.eyes, fw = rig.faceW;
    const lidA = avg(eA.c.x, eA.c.y - eA.hh * 2.2, eA.hw * 0.6, eA.hh * 0.5), lidB = avg(eB.c.x, eB.c.y - eB.hh * 2.2, eB.hw * 0.6, eB.hh * 0.5);
    const cheek = avg(rig.cheeks[0].x, rig.cheeks[0].y, fw * 0.05, fw * 0.05) || avg(rig.cheeks[1].x, rig.cheeks[1].y, fw * 0.05, fw * 0.05) || [0.92, 0.76, 0.65];
    const luma = c => 0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2], okLid = c => c && luma(c) > luma(cheek) * 0.8 ? c : cheek;
    return { tex, rig, Z, alpha, lid: [okLid(lidA), okLid(lidB)], skin: cheek, sample: !!sample, voice: 0.85 + Math.random() * 0.3 };
  }
  function buildFromMesh(src, res) {
    const M = res.mesh, eA = mid(M[33], M[133]), eB = mid(M[362], M[263]);
    let roll = Math.atan2(eB.y - eA.y, eB.x - eA.x); if (Math.abs(roll) > Math.PI / 2) roll += roll > 0 ? -Math.PI : Math.PI;
    const faceW = dist(M[234], M[454]), faceH = dist(M[10], M[152]), fc = mid(M[10], M[152]);
    const upv = { x: Math.sin(roll), y: -Math.cos(roll) };
    const C = { x: fc.x + upv.x * 0.2 * faceH, y: fc.y + upv.y * 0.2 * faceH };
    const k = TW / (2.35 * faceW), cr = Math.cos(-roll), sr = Math.sin(-roll);
    const toT = p => { const dx = (p.x - C.x) * k, dy = (p.y - C.y) * k; return { x: TW / 2 + cr * dx - sr * dy, y: TH / 2 + sr * dx + cr * dy, z: -(p.z || 0) * k }; };
    const tex = document.createElement('canvas'); tex.width = TW; tex.height = TH;
    const x = tex.getContext('2d', { willReadFrequently: true });
    const place = c => { c.translate(TW / 2, TH / 2); c.rotate(-roll); c.scale(k, k); c.translate(-C.x, -C.y); };
    x.save(); place(x); x.drawImage(src, 0, 0); x.restore();
    const L = M.map(toT), rig = rigFromMesh(L);
    // mask: person segmentation, kept to the head, hair and a short neck
    const mask = new Uint8ClampedArray(TW * TH);
    let segOK = false;
    if (res.seg) {
      const mc = document.createElement('canvas'); mc.width = res.seg.w; mc.height = res.seg.h;
      const mx = mc.getContext('2d'), id = mx.createImageData(res.seg.w, res.seg.h);
      for (let i = 0; i < res.seg.w * res.seg.h; i++) { id.data[i * 4] = id.data[i * 4 + 1] = id.data[i * 4 + 2] = 255; id.data[i * 4 + 3] = res.seg.d[i * 4 + 3]; }
      mx.putImageData(id, 0, 0);
      const t = document.createElement('canvas'); t.width = TW; t.height = TH; const tx = t.getContext('2d', { willReadFrequently: true });
      tx.save(); place(tx); tx.drawImage(mc, 0, 0, src.width, src.height); tx.restore();
      const md = tx.getImageData(0, 0, TW, TH).data;
      let inFace = 0, n = 0;
      for (let i = 0; i < mask.length; i++) mask[i] = md[i * 4 + 3];
      for (let yy = Math.round(rig.top.y); yy < rig.chin.y; yy += 6) for (let xx = Math.round(rig.faceC.x - rig.faceW * 0.3); xx < rig.faceC.x + rig.faceW * 0.3; xx += 6) { n++; if (mask[yy * TW + xx] > 128) inFace++; }
      segOK = n > 0 && inFace / n > 0.6;
    }
    const fw = rig.faceW, fh = rig.faceH, chin = rig.chin, lineY = rig.mouth.c.y;
    // face outline (MediaPipe face oval), slightly enlarged, to trim collars and shoulders around the jaw
    const OVAL = [10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109];
    const poly = OVAL.map(i => ({ x: rig.faceC.x + (L[i].x - rig.faceC.x) * 1.05, y: rig.faceC.y + (L[i].y - rig.faceC.y) * 1.03 }));
    const inPoly = (x0, y0) => { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const a = poly[i], b = poly[j]; if ((a.y > y0) !== (b.y > y0) && x0 < (b.x - a.x) * (y0 - a.y) / (b.y - a.y) + a.x) c = !c; } return c; };
    for (let yy = 0; yy < TH; yy++) for (let xx = 0; xx < TW; xx++) {
      const i = yy * TW + xx;
      let a = segOK ? mask[i] : (() => { const q = ((xx - rig.faceC.x) / (fw * 0.72)) ** 2 + ((yy - rig.faceC.y + 0.1 * fh) / (fh * 0.92)) ** 2; return q < 1 ? 255 : q < 1.08 ? 255 * (1.08 - q) / 0.08 : 0; })();
      if (yy > lineY) { // lower face: the face itself plus a short neck
        const nw = fw * 0.24, dx = Math.abs(xx - chin.x), down = yy - chin.y;
        const neck = dx < nw && down < 0.12 * fh ? Math.min(1, (nw - dx) / (nw * 0.2)) * (down < 0.05 * fh ? 1 : Math.max(0, 1 - (down - 0.05 * fh) / (0.07 * fh))) : 0;
        a *= Math.max(inPoly(xx, yy) ? 1 : 0, neck);
      }
      if (Math.abs(xx - rig.faceC.x) > fw * 1.05) a *= Math.max(0, 1 - (Math.abs(xx - rig.faceC.x) - fw * 1.05) / (fw * 0.1));
      mask[i] = a;
    }
    blurAlpha(mask, TW, TH, 2);
    const d = x.getImageData(0, 0, TW, TH);
    for (let i = 0; i < mask.length; i++) d.data[i * 4 + 3] = Math.min(d.data[i * 4 + 3], mask[i]);
    x.putImageData(d, 0, 0);
    return finishBoss(tex, rig, depthGrid(rig, L, res.tris), false);
  }
  function buildFromDots(tex, eL, eR, m, sample) {
    const P = p => ({ x: p.u * TW, y: p.v * TH });
    const rig = rigFromDots(P(eL), P(eR), P(m));
    return finishBoss(tex, rig, depthGrid(rig, null, null), sample);
  }

  /* cartoon bosses: fictional, drawn here, fully animated by the same 3D engine */
  const ell = (x, cx, cy, rx, ry, col, rot) => { x.fillStyle = col; x.beginPath(); x.ellipse(cx, cy, rx, ry, rot || 0, 0, 7); x.fill(); };
  const eyes = (x, y, dx, w, h, pr, iris) => { for (const s of [-1, 1]) { ell(x, 256 + s * dx, y, w, h, '#fff'); ell(x, 256 + s * dx - s * 3, y + 2, pr, pr, iris || '#2A2A33'); ell(x, 256 + s * dx - s * 3 - 3, y - 2, pr * 0.3, pr * 0.3, '#fff'); } };
  const neck = (x, col) => { x.fillStyle = col; x.fillRect(206, 520, 100, 120); };
  const CARTOONS = [
    { id: 'deadline', name: 'Mr. Deadline', line: 'Wants it by EOD', voice: 0.85, outfit: { jacket: '#2D3A5C', shirt: '#fff', tie: '#C8323C' }, eyes: [[180, 345], [332, 345]], mouth: [256, 492],
      draw(x) {
        neck(x, '#E3AE8A');
        x.fillStyle = '#8E8E96'; x.beginPath(); x.ellipse(88, 290, 52, 90, 0, 0, 7); x.ellipse(424, 290, 52, 90, 0, 0, 7); x.fill();
        ell(x, 66, 370, 30, 50, '#E8B48F'); ell(x, 446, 370, 30, 50, '#E8B48F');
        const g = x.createRadialGradient(220, 280, 20, 256, 360, 280); g.addColorStop(0, '#F8D6BA'); g.addColorStop(1, '#E3AE8A'); ell(x, 256, 360, 190, 250, g);
        ell(x, 200, 170, 60, 30, 'rgba(255,255,255,.35)', -0.4);
        x.fillStyle = '#3B3B44'; for (const s of [-1, 1]) { x.save(); x.translate(256 + s * 76, 300); x.rotate(s * 0.18); x.beginPath(); x.roundRect(-44, -9, 88, 18, 9); x.fill(); x.restore(); }
        eyes(x, 345, 76, 30, 20, 11);
        x.strokeStyle = '#2A2A33'; x.lineWidth = 7; for (const s of [-1, 1]) { x.beginPath(); x.roundRect(256 + s * 76 - 52, 309, 104, 72, 18); x.stroke(); }
        x.beginPath(); x.moveTo(232, 340); x.quadraticCurveTo(256, 328, 280, 340); x.stroke();
        ell(x, 256, 410, 26, 34, '#D99B78');
        x.fillStyle = '#5A5560'; x.beginPath(); x.ellipse(226, 458, 42, 17, 0.15, 0, 7); x.ellipse(286, 458, 42, 17, -0.15, 0, 7); x.fill();
        x.strokeStyle = '#8B3A3A'; x.lineWidth = 6; x.lineCap = 'round'; x.beginPath(); x.moveTo(222, 494); x.quadraticCurveTo(256, 484, 290, 494); x.stroke();
      } },
    { id: 'urgent', name: 'Ms. Urgent', line: 'Everything is a priority', voice: 1.3, outfit: { jacket: '#7A2E4A', shirt: '#F6E7EA', pearls: true }, eyes: [[184, 345], [328, 345]], mouth: [256, 472],
      draw(x) {
        neck(x, '#EBBC98');
        ell(x, 256, 330, 222, 280, '#3B2622'); ell(x, 256, 96, 74, 66, '#3B2622');
        ell(x, 72, 385, 26, 44, '#EBBC98'); ell(x, 440, 385, 26, 44, '#EBBC98');
        ell(x, 72, 430, 9, 9, '#E8B21C'); ell(x, 440, 430, 9, 9, '#E8B21C');
        const g = x.createRadialGradient(225, 300, 20, 256, 370, 270); g.addColorStop(0, '#FBDCC4'); g.addColorStop(1, '#EBBC98'); ell(x, 256, 372, 182, 238, g);
        x.fillStyle = '#3B2622'; x.beginPath(); x.moveTo(70, 330); x.quadraticCurveTo(90, 150, 256, 140); x.quadraticCurveTo(420, 150, 442, 330); x.quadraticCurveTo(400, 210, 300, 205); x.quadraticCurveTo(200, 250, 110, 250); x.quadraticCurveTo(80, 280, 70, 330); x.fill();
        x.strokeStyle = '#2B1A17'; x.lineWidth = 7; x.lineCap = 'round'; for (const s of [-1, 1]) { x.beginPath(); x.moveTo(256 + s * 38, 308); x.quadraticCurveTo(256 + s * 72, 290, 256 + s * 108, 304); x.stroke(); }
        eyes(x, 345, 72, 29, 19, 12, '#4A2E1E');
        x.lineWidth = 4; for (const s of [-1, 1]) for (let k = 0; k < 3; k++) { x.beginPath(); x.moveTo(256 + s * (90 + k * 8), 330 - k * 2); x.lineTo(256 + s * (96 + k * 10), 318 - k * 4); x.stroke(); }
        x.strokeStyle = '#D99577'; x.lineWidth = 5; x.beginPath(); x.moveTo(256, 380); x.quadraticCurveTo(268, 420, 250, 428); x.stroke();
        ell(x, 180, 420, 30, 16, 'rgba(240,110,130,.28)'); ell(x, 332, 420, 30, 16, 'rgba(240,110,130,.28)');
        x.fillStyle = '#C8323C'; x.beginPath(); x.moveTo(212, 470); x.quadraticCurveTo(234, 452, 256, 462); x.quadraticCurveTo(278, 452, 300, 470); x.quadraticCurveTo(256, 500, 212, 470); x.fill();
        x.strokeStyle = '#8E1B24'; x.lineWidth = 3; x.beginPath(); x.moveTo(214, 470); x.quadraticCurveTo(256, 476, 298, 470); x.stroke();
      } },
    { id: 'steve', name: 'Startup Steve', line: "Let's pivot. Again.", voice: 1.05, outfit: { jacket: '#5B6475', hoodie: true }, eyes: [[184, 340], [328, 340]], mouth: [256, 482],
      draw(x) {
        neck(x, '#E2AF88');
        ell(x, 70, 375, 26, 46, '#E2AF88'); ell(x, 442, 375, 26, 46, '#E2AF88');
        const g = x.createRadialGradient(225, 300, 20, 256, 370, 270); g.addColorStop(0, '#F5CFAE'); g.addColorStop(1, '#E2AF88'); ell(x, 256, 368, 182, 242, g);
        x.save(); x.beginPath(); x.ellipse(256, 368, 182, 242, 0, 0, 7); x.clip(); ell(x, 256, 520, 200, 150, 'rgba(80,55,40,.32)'); x.restore();
        x.fillStyle = '#6B4A2E'; [[150, 190, 70], [215, 150, 75], [290, 145, 78], [360, 185, 70], [256, 190, 110], [110, 250, 40], [402, 250, 40]].forEach(([cx, cy, r]) => { x.beginPath(); x.arc(cx, cy, r, 0, 7); x.fill(); });
        x.fillStyle = '#5A3E26'; for (const s of [-1, 1]) { x.beginPath(); x.roundRect(256 + s * 72 - 46, 292, 92, 16, 8); x.fill(); }
        eyes(x, 340, 72, 27, 19, 11, '#3A5A2A');
        x.strokeStyle = '#C98E68'; x.lineWidth = 5; x.lineCap = 'round'; x.beginPath(); x.moveTo(252, 375); x.quadraticCurveTo(272, 418, 248, 424); x.stroke();
        x.fillStyle = 'rgba(80,55,40,.55)'; x.beginPath(); x.ellipse(256, 452, 56, 12, 0, 0, 7); x.fill();
        x.strokeStyle = '#7A3A30'; x.lineWidth = 6; x.beginPath(); x.moveTo(222, 482); x.quadraticCurveTo(262, 496, 296, 472); x.stroke();
      } },
    { id: 'micro', name: 'The Micromanager', line: 'Quick question… every 5 min', voice: 0.72, outfit: { jacket: '#6B4E3A', shirt: '#EAF2FF', bow: '#2E5E9E' }, eyes: [[186, 352], [326, 352]], mouth: [256, 502],
      draw(x) {
        neck(x, '#E5B796');
        ell(x, 58, 380, 30, 52, '#E5B796'); ell(x, 454, 380, 30, 52, '#E5B796');
        const g = x.createRadialGradient(225, 300, 20, 256, 390, 290); g.addColorStop(0, '#F7D3B8'); g.addColorStop(1, '#E5B796'); ell(x, 256, 382, 200, 244, g);
        ell(x, 256, 560, 110, 46, '#E2B391');
        x.fillStyle = '#B9BCC4'; x.beginPath(); x.moveTo(62, 320); x.quadraticCurveTo(70, 160, 230, 140); x.quadraticCurveTo(410, 130, 452, 300); x.quadraticCurveTo(420, 210, 330, 196); x.quadraticCurveTo(240, 186, 200, 220); x.quadraticCurveTo(110, 220, 62, 320); x.fill();
        x.fillStyle = '#8A8D96'; for (const s of [-1, 1]) { x.save(); x.translate(256 + s * 72, 312); x.rotate(-s * 0.22); x.beginPath(); x.roundRect(-52, -14, 104, 28, 14); x.fill(); x.restore(); }
        eyes(x, 352, 70, 22, 14, 8);
        ell(x, 256, 422, 36, 44, '#DFA07E'); ell(x, 244, 440, 8, 6, 'rgba(120,60,40,.35)'); ell(x, 268, 440, 8, 6, 'rgba(120,60,40,.35)');
        ell(x, 334, 474, 6, 6, '#7A4A33');
        x.strokeStyle = '#7A3A30'; x.lineWidth = 6; x.lineCap = 'round'; x.beginPath(); x.moveTo(212, 512); x.quadraticCurveTo(256, 490, 300, 512); x.stroke();
      } }
  ];
  function cartoonBoss(id) {
    const C = CARTOONS.find(c => c.id === id) || CARTOONS[0];
    const c = document.createElement('canvas'); c.width = TW; c.height = TH; C.draw(c.getContext('2d'));
    const b = buildFromDots(c, { u: C.eyes[0][0] / TW, v: C.eyes[0][1] / TH }, { u: C.eyes[1][0] / TW, v: C.eyes[1][1] / TH }, { u: C.mouth[0] / TW, v: C.mouth[1] / TH }, true);
    b.outfit = C.outfit; b.voice = C.voice; b.name = C.name; b.cid = C.id;
    return b;
  }
  function gallery() {
    const g = $('#bs-gallery'); if (g.childElementCount) return;
    CARTOONS.forEach(C => {
      const b = document.createElement('button'); b.className = 'bcard';
      const cv = document.createElement('canvas'); cv.width = 192; cv.height = 240;
      const t = document.createElement('canvas'); t.width = TW; t.height = TH; C.draw(t.getContext('2d'));
      cv.getContext('2d').drawImage(t, 0, 0, 192, 240);
      b.appendChild(cv); b.insertAdjacentHTML('beforeend', '<b>' + C.name + '</b><span>' + C.line + '</span>');
      b.addEventListener('click', () => { boss = cartoonBoss(C.id); store.set('boss-pick', C.id); haptic(); showView('game'); });
      g.appendChild(b);
    });
  }

  /* ---------- saving, on this device only ---------- */
  function saveBoss() {
    if (!boss || boss.sample) return;
    try { localStorage.setItem('unwind-boss', JSON.stringify({ v: 2, img: boss.tex.toDataURL('image/png'), rig: boss.rig, Z: Array.from(boss.Z, v => Math.round(v * 10) / 10) })); } catch (e) {}
  }
  function loadBoss() {
    let d = null; try { d = JSON.parse(localStorage.getItem('unwind-boss') || 'null'); } catch (e) {}
    if (!d || d.v !== 2) return Promise.resolve(null);
    return new Promise(res => {
      const im = new Image();
      im.onload = () => { const c = document.createElement('canvas'); c.width = TW; c.height = TH; c.getContext('2d').drawImage(im, 0, 0); res(finishBoss(c, d.rig, Float32Array.from(d.Z), false)); };
      im.onerror = () => res(null); im.src = d.img;
    });
  }

  const vIntro = $('#bs-intro'), vSetup = $('#bs-setup'), vGame = $('#bs-game');
  function showView(v) {
    mode = v;
    vIntro.hidden = v !== 'intro'; vSetup.hidden = v !== 'setup'; vGame.hidden = v !== 'game';
    $('#bs-change').style.visibility = v === 'game' ? 'visible' : 'hidden';
    $('#bs-back').hidden = !(v === 'intro' && boss);
    if (v === 'intro') gallery();
    $('#bs-forget').hidden = !(v === 'intro' && boss && !boss.sample);
    if (v === 'game') game.start(); else game.stop();
    if (v === 'setup') setup.resize();
  }

  /* ---------- setup: automatic 3D mapping, with a by-hand fallback ---------- */
  const setup = (() => {
    const cv = $('#bs-sc'), ctx = cv.getContext('2d'), st = $('#bs-status'), manualBtn = $('#bs-manual'), useBtn = $('#bs-use');
    let W = 0, H = 0, dpr = 1, src = null, P = { x: 0, y: 0 }, s = 1, r = 0, Cv = { x: 0, y: 0 }, rxv = 100, ryv = 125, mk = [], sm = 'manual', built = null, token = 0;
    const ptr = new Map(); let ges = null;
    const toView = p => { const dx = p.x - P.x, dy = p.y - P.y, c = Math.cos(r), n = Math.sin(r); return { x: Cv.x + s * (c * dx - n * dy), y: Cv.y + s * (n * dx + c * dy) }; };
    const toSrc = v => { const dx = (v.x - Cv.x) / s, dy = (v.y - Cv.y) / s, c = Math.cos(-r), n = Math.sin(-r); return { x: P.x + c * dx - n * dy, y: P.y + n * dx + c * dy }; };
    function resize() {
      const b = cv.getBoundingClientRect(); if (!b.width || !b.height) return;
      const keep = src && W ? { P: { ...P }, rel: s / ryv } : null;
      W = b.width; H = b.height; dpr = Math.min(3, devicePixelRatio || 1); cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
      Cv = { x: W / 2, y: H * 0.5 }; ryv = Math.min(H * 0.42, W * 0.40 / 0.8); rxv = ryv * 0.8;
      if (keep) { P = keep.P; s = keep.rel * ryv; }
      draw();
    }
    function defaults() {
      s = Math.max(2 * rxv / src.width, 2 * ryv / src.height); r = 0; P = { x: src.width / 2, y: src.height / 2 };
      mk = [toSrc({ x: Cv.x - 0.36 * rxv, y: Cv.y - 0.06 * ryv }), toSrc({ x: Cv.x + 0.36 * rxv, y: Cv.y - 0.06 * ryv }), toSrc({ x: Cv.x, y: Cv.y + 0.42 * ryv })];
    }
    function placeFromMesh(M) {
      const eL = mid(M[33], M[133]), eR = mid(M[362], M[263]), m = mid(M[13], M[14]);
      const E = mid(eL, eR), d = dist(E, m);
      r = -Math.atan2(eR.y - eL.y, eR.x - eL.x); if (Math.abs(r) > Math.PI / 2) r += r > 0 ? -Math.PI : Math.PI;
      s = ryv / (1.85 * d); P = { x: E.x + (m.x - E.x) * 0.075, y: E.y + (m.y - E.y) * 0.075 };
      mk = eL.x < eR.x ? [eL, eR, m] : [eR, eL, m];
    }
    function setMode(m) { sm = m; manualBtn.hidden = m !== 'auto'; draw(); }
    async function open(img) {
      const iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height, k = Math.min(1, 1280 / Math.max(iw, ih));
      src = document.createElement('canvas'); src.width = Math.round(iw * k); src.height = Math.round(ih * k);
      src.getContext('2d').drawImage(img, 0, 0, src.width, src.height);
      built = null; showView('setup'); resize(); defaults(); setMode('busy');
      useBtn.disabled = true; st.textContent = 'Mapping the face in 3D… (the first time takes a few seconds)';
      const my = ++token, res = await analyze(src);
      if (my !== token || mode !== 'setup') return;
      useBtn.disabled = false;
      let why = res && res.fail;
      if (res && !res.fail) {
        try { built = buildFromMesh(src, res); placeFromMesh(res.mesh); setMode('auto'); st.textContent = 'Face mapped in 3D, head and hair cut out. Tap Use this face.'; return; }
        catch (e) { console.warn(e); why = 'building the 3D head failed (' + (e && e.message || e) + ')'; }
      }
      setMode('manual'); st.textContent = '3D mapping did not work: ' + (why || 'unknown reason') + '. You can still use the basic oval version: fit the face in the oval and drag the dots onto the eyes and mouth.';
    }
    function draw() {
      if (!W) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.fillStyle = '#1E2233'; ctx.fillRect(0, 0, W, H);
      if (!src) return;
      if (sm === 'auto' && built) {
        const sc = Math.min(W * 0.9 / TW, H * 0.92 / TH), w = TW * sc, h = TH * sc;
        ctx.drawImage(built.tex, (W - w) / 2, (H - h) / 2, w, h);
        ctx.fillStyle = 'rgba(79,195,247,.55)';
        const R = built.rig, pts = [...R.eyes.map(e => e.c), R.mouth.c, R.nose, R.chin, ...R.brows, ...R.cheeks];
        pts.forEach(p => { ctx.beginPath(); ctx.arc((W - w) / 2 + p.x * sc, (H - h) / 2 + p.y * sc, 3, 0, 7); ctx.fill(); });
        return;
      }
      const img = () => { ctx.save(); ctx.translate(Cv.x, Cv.y); ctx.rotate(r); ctx.scale(s, s); ctx.translate(-P.x, -P.y); ctx.drawImage(src, 0, 0); ctx.restore(); };
      ctx.globalAlpha = 0.4; img(); ctx.globalAlpha = 1;
      ctx.save(); ctx.beginPath(); ctx.ellipse(Cv.x, Cv.y, rxv, ryv, 0, 0, 7); ctx.clip(); img(); ctx.restore();
      ctx.setLineDash([8, 7]); ctx.lineWidth = 2.5; ctx.strokeStyle = '#fff'; ctx.beginPath(); ctx.ellipse(Cv.x, Cv.y, rxv, ryv, 0, 0, 7); ctx.stroke(); ctx.setLineDash([]);
      if (sm !== 'manual') return;
      mk.forEach((m, i) => {
        const v = toView(m), col = i < 2 ? '#4FC3F7' : '#FF7AA8';
        ctx.lineWidth = 3; ctx.strokeStyle = col; ctx.fillStyle = 'rgba(30,34,51,.25)';
        ctx.beginPath(); ctx.arc(v.x, v.y, 15, 0, 7); ctx.fill(); ctx.stroke();
        ctx.fillStyle = col; ctx.beginPath(); ctx.arc(v.x, v.y, 3.5, 0, 7); ctx.fill();
        ctx.font = '800 12px ui-rounded, system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.fillStyle = '#fff';
        ctx.fillText(i < 2 ? 'eye' : 'mouth', v.x, v.y - 21);
      });
    }
    const pos = e => { const b = cv.getBoundingClientRect(); return { x: e.clientX - b.left, y: e.clientY - b.top }; };
    function startPinch() { const [a, b] = [...ptr.values()]; ges = { type: 'pinch', mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, d: Math.hypot(b.x - a.x, b.y - a.y) || 1, ang: Math.atan2(b.y - a.y, b.x - a.x) }; }
    cv.addEventListener('pointerdown', e => {
      if (!src || sm !== 'manual') return; e.preventDefault(); try { cv.setPointerCapture(e.pointerId); } catch (x) {}
      const p = pos(e); ptr.set(e.pointerId, p);
      if (ptr.size === 1) {
        let hit = -1, bd = 34; mk.forEach((m, i) => { const v = toView(m), d = Math.hypot(v.x - p.x, v.y - p.y); if (d < bd) { bd = d; hit = i; } });
        ges = hit >= 0 ? { type: 'mk', i: hit, id: e.pointerId } : { type: 'pan', id: e.pointerId, last: p };
      } else if (ptr.size === 2) startPinch();
    });
    cv.addEventListener('pointermove', e => {
      if (!ptr.has(e.pointerId) || !ges) return;
      const p = pos(e); ptr.set(e.pointerId, p);
      if (ges.type === 'mk' && ges.id === e.pointerId) mk[ges.i] = toSrc(p);
      else if (ges.type === 'pan' && ges.id === e.pointerId) { const a = toSrc(ges.last), b = toSrc(p); P.x -= b.x - a.x; P.y -= b.y - a.y; ges.last = p; }
      else if (ges.type === 'pinch' && ptr.size >= 2) {
        const [a, b] = [...ptr.values()], m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, d = Math.hypot(b.x - a.x, b.y - a.y) || 1, ang = Math.atan2(b.y - a.y, b.x - a.x);
        const anchor = toSrc(ges.mid);
        s = clamp(s * d / ges.d, 0.02, 40); r += ang - ges.ang;
        const q = toSrc(m); P.x += anchor.x - q.x; P.y += anchor.y - q.y;
        ges.mid = m; ges.d = d; ges.ang = ang;
      }
      draw();
    });
    const up = e => { ptr.delete(e.pointerId); if (ptr.size === 1) { const [id, p] = [...ptr.entries()][0]; ges = { type: 'pan', id, last: p }; } else if (!ptr.size) ges = null; };
    cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
    cv.addEventListener('wheel', e => { if (!src || sm !== 'manual') return; e.preventDefault(); const p = pos(e), a = toSrc(p); s *= Math.exp(-e.deltaY * 0.0015); const q = toSrc(p); P.x += a.x - q.x; P.y += a.y - q.y; draw(); }, { passive: false });
    function bakeManual() {
      const t = document.createElement('canvas'); t.width = TW; t.height = TH; const x = t.getContext('2d');
      x.save(); x.translate(TW / 2, TH / 2); x.scale(TW / (2 * rxv), TH / (2 * ryv)); x.rotate(r); x.scale(s, s); x.translate(-P.x, -P.y); x.drawImage(src, 0, 0); x.restore();
      x.globalCompositeOperation = 'destination-in';
      const g = x.createRadialGradient(0, 0, 0.9, 0, 0, 1); g.addColorStop(0, '#000'); g.addColorStop(1, 'rgba(0,0,0,0)');
      x.save(); x.translate(TW / 2, TH / 2); x.scale(TW / 2, TH / 2); x.fillStyle = g; x.beginPath(); x.arc(0, 0, 1, 0, 7); x.fill(); x.restore();
      x.globalCompositeOperation = 'source-over';
      const uv = p => { const v = toView(p); return { u: (v.x - Cv.x) / (2 * rxv) + 0.5, v: (v.y - Cv.y) / (2 * ryv) + 0.5 }; };
      let [a, b, m] = mk.map(uv); if (a.u > b.u) [a, b] = [b, a];
      return buildFromDots(t, a, b, m, false);
    }
    useBtn.addEventListener('click', () => {
      if (!src || sm === 'busy') return;
      boss = sm === 'auto' && built ? built : bakeManual();
      saveBoss(); store.set('boss-pick', 'photo'); haptic(true); showView('game');
    });
    manualBtn.addEventListener('click', () => { setMode('manual'); st.textContent = 'Fit the face in the oval (drag, pinch) and drag the dots onto the eyes and mouth.'; });
    $('#bs-cancel').addEventListener('click', () => { token++; showView('intro'); });
    return { open, resize, draw };
  })();

  $('#bs-file').addEventListener('change', e => {
    const f = e.target.files && e.target.files[0]; e.target.value = '';
    if (!f) return;
    const url = URL.createObjectURL(f), im = new Image();
    im.onload = () => { setup.open(im); URL.revokeObjectURL(url); };
    im.onerror = () => { URL.revokeObjectURL(url); };
    im.src = url;
  });
  $('#bs-back').addEventListener('click', () => showView('game'));
  $('#bs-forget').addEventListener('click', () => { try { localStorage.removeItem('unwind-boss'); } catch (e) {} boss = null; showView('intro'); });
  $('#bs-change').addEventListener('click', () => showView('intro'));

  /* ---------- the game ---------- */
  const game = (() => {
    const stage = $('#bs-stage'), bg = $('#bs-bg'), glc = $('#bs-gl'), fx = $('#bs-fx');
    const bctx = bg.getContext('2d'), fctx = fx.getContext('2d');
    const uvA = new Float32Array(NV * 2), posA = new Float32Array(NV * 3);
    let gl = null, prog = null, L = {}, vbuf, ubuf, ibuf, nIdx = 0, tFace, tOv, glOK = true, curTex = null;
    let W = 0, H = 0, dpr = 1, running = false, HC = { x: 0, y: 0 }, HS = 0.5, R = null;
    const h = { x: 0, y: 0, vx: 0, vy: 0, yaw: 0, vyaw: 0, pit: 0, vpit: 0, rol: 0, vrol: 0, q: 0, vq: 0, jx: 0, jy: 0, vjx: 0, vjy: 0, pvx: 0, pvy: 0 };
    const ex = { blink: 0, squint: 0, open: 0, smile: 0.2, brow: 0, inner: 0, gx: 0, gy: 0 };
    let impacts = [], springs = [], marks = [], texts = [], parts = [], sprites = [];
    const grabs = new Map(), ptr = new Map();
    let blinkT = 2, blinkV = 0, pain = 0, painP = 0, dizzy = 0, happy = 0, lookT = 0, look = { x: 0, y: 0 }, touch = null;
    let speech = null, talking = 0, syl = 0, idleT = 5, lastHit = -9, clock = 0;
    let meter = 0, recent = [], celebrated = false, prop = 'hand';
    const arms = [{ a: 0, va: 0, b: 0, vb: 0 }, { a: 0, va: 0, b: 0, vb: 0 }];
    const ov = document.createElement('canvas'); ov.width = 256; ov.height = 320; const octx = ov.getContext('2d');
    const cream = document.createElement('canvas'); cream.width = 256; cream.height = 320; const cctx = cream.getContext('2d');
    const water = document.createElement('canvas'); water.width = 256; water.height = 320; const wctx = water.getContext('2d');
    let wetA = 0, ovDirty = true, hasCream = false;

    const VS = 'attribute vec3 aP;attribute vec2 aU;uniform vec2 uR;varying vec2 vU;void main(){vU=aU;vec2 c=aP.xy/uR*2.0-1.0;gl_Position=vec4(c.x,-c.y,aP.z,1.0);}';
    const FS = `precision mediump float;varying vec2 vU;uniform sampler2D uT;uniform sampler2D uO;
uniform vec4 uEA;uniform vec4 uEB;uniform vec2 uEAng;uniform vec2 uLid;uniform vec2 uGaze;uniform vec3 uLA;uniform vec3 uLB;
uniform vec4 uM;uniform float uOpen;uniform vec4 uK[6];
const vec2 TS=vec2(${TW}.0,${TH}.0);
vec2 eyeQ(vec4 e,float a){vec2 d=vU*TS-e.xy;float c=cos(a),s=sin(a);vec2 r=vec2(c*d.x+s*d.y,-s*d.x+c*d.y);return vec2(r.x/e.z,r.y/e.w);}
vec4 eye(vec4 col,vec4 e,float a,float lid,vec3 lc){vec2 q=eyeQ(e,a);float r=length(q);float w=1.0-smoothstep(0.82,1.0,r);if(w<=0.0)return col;
 vec4 g=texture2D(uT,vU-uGaze*(1.0-min(1.0,r*r)));col.rgb=mix(col.rgb,g.rgb,w);
 float edge=(-1.0+2.0*lid)*sqrt(max(0.0,1.0-q.x*q.x));float cover=smoothstep(edge+0.08,edge-0.08,q.y)*step(0.03,lid);
 col.rgb=mix(col.rgb,lc*(0.9+0.1*(q.y+1.0)*0.5),cover*w);
 float lash=(1.0-smoothstep(0.0,0.12,abs(q.y-edge)))*step(0.06,lid)*(1.0-smoothstep(0.8,1.0,abs(q.x)));
 col.rgb=mix(col.rgb,vec3(0.13,0.09,0.09),lash*0.85*w);return col;}
void main(){vec4 col=texture2D(uT,vU);
 col=eye(col,uEA,uEAng.x,uLid.x,uLA);col=eye(col,uEB,uEAng.y,uLid.y,uLB);
 vec2 m=(vU*TS-uM.xy)/uM.zw;float mr=length(m);float mm=(1.0-smoothstep(0.7,1.0,mr))*uOpen;
 vec3 ins=mix(vec3(0.24,0.04,0.06),vec3(0.42,0.08,0.10),0.5+0.5*m.y);
 float gap=smoothstep(0.82,1.0,abs(sin(m.x*7.5)));
 vec3 teeth=mix(vec3(0.96,0.94,0.89),vec3(0.70,0.66,0.62),gap*0.7+(m.y+1.0)*0.4);
 ins=mix(ins,teeth,(1.0-smoothstep(-0.55,-0.35,m.y))*smoothstep(0.25,0.5,uOpen));
 ins=mix(ins,vec3(0.80,0.36,0.40),smoothstep(0.35,0.7,m.y)*(1.0-smoothstep(0.75,1.0,abs(m.x))));
 col.rgb=mix(col.rgb,ins,mm);
 for(int i=0;i<6;i++){vec4 k=uK[i];float dd=length((vU-k.xy)/vec2(0.8,1.0))/max(k.z,0.001);col.rgb=mix(col.rgb,vec3(0.96,0.36,0.36),(1.0-smoothstep(0.0,1.0,dd))*k.w*0.4);}
 vec4 o=texture2D(uO,vU);col.rgb=mix(col.rgb,o.rgb,o.a*step(0.02,col.a));
 if(col.a<0.03)discard;gl_FragColor=vec4(col.rgb*col.a,col.a);}`;

    function initGL() {
      gl = glc.getContext('webgl', { alpha: true, premultipliedAlpha: true, antialias: true, depth: true }) || glc.getContext('experimental-webgl');
      if (!gl) return false;
      const sh = (t, s) => { const o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o); if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(o)); return o; };
      prog = gl.createProgram(); gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(prog);
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
      ['aP', 'aU'].forEach(n => L[n] = gl.getAttribLocation(prog, n));
      ['uR', 'uT', 'uO', 'uEA', 'uEB', 'uEAng', 'uLid', 'uGaze', 'uLA', 'uLB', 'uM', 'uOpen', 'uK'].forEach(n => L[n] = gl.getUniformLocation(prog, n));
      let k = 0; for (let j = 0; j <= GY; j++) for (let i = 0; i <= GX; i++) { uvA[k++] = i / GX; uvA[k++] = j / GY; }
      const idx = new Uint16Array(GX * GY * 6); k = 0;
      for (let j = 0; j < GY; j++) for (let i = 0; i < GX; i++) { const a = j * (GX + 1) + i, b = a + 1, c = a + GX + 1, d = c + 1; idx.set([a, b, c, b, d, c], k); k += 6; }
      nIdx = idx.length;
      ubuf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, ubuf); gl.bufferData(gl.ARRAY_BUFFER, uvA, gl.STATIC_DRAW);
      vbuf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, vbuf); gl.bufferData(gl.ARRAY_BUFFER, posA, gl.DYNAMIC_DRAW);
      ibuf = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibuf); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, idx, gl.STATIC_DRAW);
      const mk = () => { const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]].forEach(([p, v]) => gl.texParameteri(gl.TEXTURE_2D, p, v)); return t; };
      tFace = mk(); tOv = mk();
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL);
      return true;
    }
    const upload = (t, c) => { gl.bindTexture(gl.TEXTURE_2D, t); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c); };

    function resize() {
      const b = stage.getBoundingClientRect(); if (!b.width || !b.height || !boss) return;
      W = b.width; H = b.height; dpr = Math.min(2.5, devicePixelRatio || 1);
      [bg, glc, fx].forEach(c => { c.width = Math.round(W * dpr); c.height = Math.round(H * dpr); });
      R = boss.rig;
      HS = Math.min(W * 0.3, H * 0.24) / R.faceW;
      HC = { x: W / 2, y: Math.max(H * 0.42, (R.faceC.y - 0) * HS * 0.85 + 10) };
    }
    function start() {
      if (!boss) return;
      if (!gl && glOK) { try { glOK = initGL(); } catch (e) { console.warn(e); glOK = false; } }
      resize();
      if (glOK && curTex !== boss.tex) { upload(tFace, boss.tex); curTex = boss.tex; }
      clearFace(true); running = true;
    }
    function stop() { running = false; ptr.clear(); grabs.clear(); try { if (window.speechSynthesis) speechSynthesis.cancel(); } catch (e) {} talking = 0; }

    // screen <-> texture (ignores the 3D turn; good enough for touches)
    const toTex = (x, y) => { const dx = (x - HC.x - h.x) / HS, dy = (y - HC.y - h.y) / HS, c = Math.cos(-h.rol), s = Math.sin(-h.rol); return { x: R.faceC.x + (c * dx - s * dy) / (1 + h.q), y: R.faceC.y + (s * dx + c * dy) / (1 - 0.9 * h.q) }; };
    const onHead = (x, y) => { const t = toTex(x, y), i = Math.round(t.y) * TW + Math.round(t.x); return t.x >= 0 && t.y >= 0 && t.x < TW && t.y < TH && boss.alpha[i] > 90; };

    /* voice: the device's built-in speech, with lip-sync */
    function speak(text, dur) {
      speech = { t: 0, text, dur: dur || Math.max(1.6, text.length * 0.075) };
      talking = 1;
      try {
        if (prefs.sound && window.speechSynthesis && window.SpeechSynthesisUtterance) {
          speechSynthesis.cancel();
          const u = new SpeechSynthesisUtterance(text); u.rate = 1.05; u.pitch = boss.voice; u.volume = 0.9;
          u.onboundary = () => { syl = 1; };
          u.onend = () => { if (speech && speech.text === text) speech.dur = Math.min(speech.dur, speech.t + 0.2); };
          speechSynthesis.speak(u);
        }
      } catch (e) {}
    }
    function addMeter(n) {
      meter = Math.min(100, meter + n);
      $('#bs-bar').style.width = meter + '%'; $('#bs-pct').textContent = Math.round(meter) + '%';
      if (meter >= 100 && !celebrated) {
        celebrated = true; happy = 4; bsfx.win(); haptic(true); speak('OK, OK… take Friday off!', 3);
        for (let i = 0; i < 140; i++) parts.push({ x: W / 2, y: H * 0.35, vx: (Math.random() - 0.5) * 700, vy: -Math.random() * 700 - 150, t: 0, life: 2.2 + Math.random(), c: ['#F06A97', '#FFC145', '#4FC3A1', '#4FA8F0', '#8C7CF8'][i % 5], r: Math.random() * 6, kind: 'conf' });
        setTimeout(() => { meter = 0; celebrated = false; addMeter(0); }, 6000);
      }
    }
    const burst = (text, x, y, col) => texts.push({ text, x, y, t: 0, col: col || '#FFD23F', rot: (Math.random() - 0.5) * 0.4 });

    function impact(x, y, dx, dy, power) {
      const t = toTex(x, y), n = Math.hypot(dx, dy) || 1, ux = dx / n, uy = dy / n, c = Math.cos(-h.rol), s = Math.sin(-h.rol);
      impacts.push({ x: t.x, y: t.y, nx: c * ux - s * uy, ny: s * ux + c * uy, A: power, t: 0, sig: 0.3 * R.faceW });
      if (impacts.length > 6) impacts.shift();
      h.vx += ux * power * 380; h.vy += uy * power * 220;
      h.vyaw += ux * power * 6.5; h.vpit -= uy * power * 4;
      const rx = x - (HC.x + h.x), ry = y - (HC.y + h.y); h.vrol += (rx * uy - ry * ux) / (R.faceW * HS) * power * 5;
      h.vq += power * 6;
      pain = 1; painP = Math.max(painP * 0.5, Math.min(1, 0.45 + power * 0.45));
      arms.forEach((a, i) => { a.va += (Math.random() * 2 - 1) * 14 * power + (i ? -1 : 1) * 6 * power; a.vb += (Math.random() * 2 - 1) * 18 * power; });
      marks.push({ u: t.x / TW, v: t.y / TH, r: 0.12, i: Math.min(1, 0.35 + power * 0.4) }); if (marks.length > 6) marks.shift();
      for (let i = 0; i < 8; i++) { const a = Math.random() * 6.28; parts.push({ x, y, vx: Math.cos(a) * 260, vy: Math.sin(a) * 260, t: 0, life: 0.35, c: '#FFD23F', r: 3, kind: 'spark' }); }
      lastHit = clock; recent.push(clock); recent = recent.filter(q => clock - q < 2.5);
      if (recent.length >= 6 && dizzy <= 0) { dizzy = 3.2; speak('Whoa… everything is spinning…'); }
      else if (Math.random() < 0.5 && (!speech || speech.t > 0.7)) speak(pick(OUCH));
      addMeter(2 + power * 3);
    }
    function bodyHit(x, y, power) {
      h.vy += 120 * power; h.vpit += 1.5 * power; pain = 1; painP = 0.6;
      arms.forEach(a => { a.va += (Math.random() * 2 - 1) * 10; a.vb += 12; });
      burst('OOF!', x, y, '#FFFFFF'); bsfx.oof(); haptic(); addMeter(1.5);
      if (Math.random() < 0.4) speak(pick(OUCH));
    }
    function paintCream(u, v) {
      const x = u * 256, y = v * 320, Rr = 40;
      cctx.fillStyle = '#FFF6E2'; cctx.beginPath();
      for (let k = 0; k <= 24; k++) { const a = k / 24 * 6.283, rr = Rr * (0.75 + Math.random() * 0.35); cctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr * 0.85); }
      cctx.closePath(); cctx.fill();
      for (let k = 0; k < 16; k++) {
        const a = Math.random() * 6.28, d = Math.random() * Rr * 0.8, rr = Rr * 0.22 + Math.random() * Rr * 0.32, bx = x + Math.cos(a) * d, by = y + Math.sin(a) * d * 0.85;
        const g = cctx.createRadialGradient(bx - rr * 0.3, by - rr * 0.3, 1, bx, by, rr); g.addColorStop(0, '#FFFFFF'); g.addColorStop(0.7, '#FFF6E2'); g.addColorStop(1, '#EED9B4');
        cctx.fillStyle = g; cctx.beginPath(); cctx.arc(bx, by, rr, 0, 7); cctx.fill();
      }
      cctx.fillStyle = '#FFF3DA';
      for (let k = 0; k < 5; k++) { const dx = x + (Math.random() - 0.5) * Rr * 1.4, w = 5 + Math.random() * 6, len = Rr * (0.5 + Math.random()); cctx.beginPath(); cctx.roundRect(dx - w / 2, y, w, len, w / 2); cctx.fill(); }
      cctx.fillStyle = '#C98B4A'; for (let k = 0; k < 7; k++) { cctx.beginPath(); cctx.arc(x + (Math.random() - 0.5) * Rr * 1.6, y + (Math.random() - 0.5) * Rr * 1.4, 2 + Math.random() * 3, 0, 7); cctx.fill(); }
      cctx.fillStyle = '#E8403A'; cctx.beginPath(); cctx.arc(x + 6, y - 8, 6, 0, 7); cctx.fill();
      hasCream = true; ovDirty = true;
    }
    function paintWater(u, v) {
      const x = u * 256, y = v * 320;
      wctx.clearRect(0, 0, 256, 320);
      wctx.fillStyle = 'rgba(160,205,255,0.25)'; wctx.fillRect(0, 0, 256, 320);
      for (let k = 0; k < 40; k++) {
        const a = Math.random() * 6.28, d = Math.random() * 100, bx = x + Math.cos(a) * d, by = y + Math.sin(a) * d + Math.random() * 30, rr = 2 + Math.random() * 6;
        wctx.fillStyle = 'rgba(120,180,250,0.55)'; wctx.beginPath(); wctx.ellipse(bx, by, rr * 0.8, rr, 0, 0, 7); wctx.fill();
        wctx.fillStyle = 'rgba(255,255,255,0.85)'; wctx.beginPath(); wctx.arc(bx - rr * 0.25, by - rr * 0.35, rr * 0.28, 0, 7); wctx.fill();
      }
      wetA = 1; ovDirty = true;
    }
    function clearFace(silent) {
      cctx.clearRect(0, 0, 256, 320); wctx.clearRect(0, 0, 256, 320); hasCream = false; wetA = 0; ovDirty = true; marks = [];
      if (!silent) { sfx.squish(0.4); haptic(); speak('Thanks… I guess.'); }
    }
    $('#bs-wipe').addEventListener('click', () => clearFace(false));

    function useProp(x, y, dx, dy, strength) {
      const st = clamp(strength || 1, 0.6, 1.6), head = onHead(x, y);
      const body = !head && y > HC.y + h.y + (R.chin.y - R.faceC.y) * HS && Math.abs(x - HC.x) < R.faceW * HS * 1.4;
      if (prop === 'pie' || prop === 'balloon' || prop === 'ball') {
        bsfx.whoosh();
        sprites.push({ kind: prop, t: 0, dur: 0.22, x0: W / 2 + (Math.random() - 0.5) * 60, y0: H + 40, x, y, head, body });
        return;
      }
      if (!head && !body) { bsfx.whoosh(); sprites.push({ kind: prop, t: 0, dur: 0.3, x, y, ang: Math.atan2(dy, dx) }); return; }
      sprites.push({ kind: prop, t: 0, dur: 0.32, x, y, ang: Math.atan2(dy, dx) });
      if (body) { bodyHit(x, y, st); return; }
      if (prop === 'hand') { impact(x, y, dx, dy, 0.9 * st); bsfx.slap(); burst('SLAP!', x, y - 30); haptic(); }
      else if (prop === 'chicken') { impact(x, y, dx, dy, 0.75 * st); bsfx.squeak(); burst('SQUAWK!', x, y - 30, '#FFE14D'); haptic(); }
      else { impact(x, y, dx, dy, 1.35 * st); bsfx.bonk(); burst('BONK!', x, y - 30, '#FF8A3D'); haptic(true); }
    }
    function landThrow(sp) {
      const { x, y } = sp;
      if (!sp.head && !sp.body) { sprites.push({ kind: sp.kind, t: 0, dur: 0.5, x, y, fall: true }); return; }
      if (sp.body) { bodyHit(x, y, 0.8); return; }
      const t = toTex(x, y), u = t.x / TW, v = t.y / TH, dx = x - sp.x0, dy = y - sp.y0;
      if (sp.kind === 'pie') { impact(x, y, dx, dy, 0.5); paintCream(u, v); bsfx.splat(); burst('SPLAT!', x, y - 40, '#FFF3D6'); haptic(true); if (Math.random() < 0.6) speak('Mmph!'); }
      else if (sp.kind === 'balloon') { impact(x, y, dx, dy, 0.6); paintWater(u, v); bsfx.splash(); burst('SPLASH!', x, y - 40, '#9AD0FF'); haptic(true); for (let i = 0; i < 26; i++) { const a = -Math.PI * Math.random(); parts.push({ x, y, vx: Math.cos(a) * 380, vy: Math.sin(a) * 420, t: 0, life: 0.7, c: 'rgba(120,180,250,.8)', r: 4, kind: 'drop' }); } }
      else { impact(x, y, dx, dy, 0.7); bsfx.bonk(); burst('BOING!', x, y - 40, '#FF9FC0'); haptic(); sprites.push({ kind: 'ball', t: 0, dur: 0.6, x, y, bounce: true, vx: (x < HC.x ? -1 : 1) * 300 }); }
    }

    /* input */
    const pos = e => { const b = stage.getBoundingClientRect(); return { x: e.clientX - b.left, y: e.clientY - b.top }; };
    stage.addEventListener('pointerdown', e => {
      if (!running || e.target.id === 'bs-wipe') return;
      e.preventDefault(); try { stage.setPointerCapture(e.pointerId); } catch (x) {}
      const p = pos(e), now = performance.now();
      touch = p; lookT = 2;
      ptr.set(e.pointerId, { x0: p.x, y0: p.y, x: p.x, y: p.y, t0: now, lt: now, vx: 0, vy: 0, st: 'pending', lastSwipe: 0, head: onHead(p.x, p.y) });
    });
    stage.addEventListener('pointermove', e => {
      const P = ptr.get(e.pointerId); if (!P) return;
      const p = pos(e), now = performance.now(), dt = Math.max(1, now - P.lt) / 1000;
      P.vx = P.vx * 0.4 + (p.x - P.x) / dt * 0.6; P.vy = P.vy * 0.4 + (p.y - P.y) / dt * 0.6; P.x = p.x; P.y = p.y; P.lt = now;
      touch = p; lookT = 2;
      const sp = Math.hypot(P.vx, P.vy), moved = Math.hypot(p.x - P.x0, p.y - P.y0);
      if ((P.st === 'pending' || P.st === 'swiped') && sp > 800 && moved > 14 && now - P.lastSwipe > 220) {
        P.st = 'swiped'; P.lastSwipe = now; useProp(p.x, p.y, P.vx, P.vy, sp / 1400);
      } else if (P.st === 'pending' && P.head && (moved > 16 || now - P.t0 > 230)) {
        const t = toTex(P.x0, P.y0); P.st = 'grab';
        grabs.set(e.pointerId, { ax: t.x, ay: t.y, dx: 0, dy: 0, sig: 0.3 * R.faceW });
        sfx.squish(0.3); haptic();
      }
      if (P.st === 'grab') {
        const g = grabs.get(e.pointerId), t = toTex(p.x, p.y);
        let dx = t.x - g.ax, dy = t.y - g.ay; const n = Math.hypot(dx, dy), cap = 0.85 * R.faceW; if (n > cap) { dx *= cap / n; dy *= cap / n; }
        g.dx = dx; g.dy = dy;
        if (n > 0.5 * R.faceW && !g.loud) { g.loud = true; sfx.creak(); haptic(); speak(pick(['Hey, hands off!', 'That stretches!', 'Ow ow ow!'])); }
        pain = Math.max(pain, 0.6); painP = Math.max(painP, Math.min(1, n / R.faceW));
      }
    });
    const release = e => {
      const P = ptr.get(e.pointerId); if (!P) return; ptr.delete(e.pointerId);
      if (P.st === 'pending') useProp(P.x, P.y, HC.x + h.x - P.x || 0.01, HC.y + h.y - P.y || 0.01, 1);
      else if (P.st === 'grab') {
        const g = grabs.get(e.pointerId); grabs.delete(e.pointerId);
        if (g) { springs.push({ ...g, vdx: 0, vdy: 0 }); const n = Math.hypot(g.dx, g.dy) / R.faceW; sfx.boing(Math.min(1, n * 1.5)); if (n > 0.2) { addMeter(1 + n * 3); h.vq -= n * 6; } }
      }
    };
    stage.addEventListener('pointerup', release); stage.addEventListener('pointercancel', release);
    stage.addEventListener('touchstart', e => { if (e.target.id !== 'bs-wipe' && e.cancelable) e.preventDefault(); }, { passive: false });
    stage.addEventListener('touchmove', e => { if (e.cancelable) e.preventDefault(); }, { passive: false });
    document.querySelectorAll('.prop').forEach(b => b.addEventListener('click', () => {
      prop = b.dataset.prop; document.querySelectorAll('.prop').forEach(o => o.setAttribute('aria-pressed', o === b)); sfx.click(); haptic();
    }));

    /* physics, mood and expression */
    const ease = (k, target, rate, dt) => { ex[k] += (target - ex[k]) * Math.min(1, rate * dt); };
    function physics(dt) {
      clock += dt;
      const ax = (h.vx - h.pvx) / dt, ay = (h.vy - h.pvy) / dt; h.pvx = h.vx; h.pvy = h.vy;
      // where to look: the finger, else a slow look-around
      lookT -= dt;
      let ly = 0, lx = 0;
      if (touch && lookT > 0) { lx = clamp((touch.x - HC.x) / (W * 0.5), -1, 1); ly = clamp((touch.y - HC.y) / (H * 0.5), -1, 1); }
      else { if (Math.floor(clock / 2.7) !== Math.floor((clock - dt) / 2.7)) look = { x: (Math.random() - 0.5) * 1.2, y: (Math.random() - 0.5) * 0.6 }; lx = look.x; ly = look.y; }
      const talkNod = speech ? Math.sin(clock * 7) * 0.03 : 0;
      const yawT = dizzy > 0 ? Math.sin(clock * 4) * 0.35 : lx * 0.32, pitT = dizzy > 0 ? Math.cos(clock * 4) * 0.2 : -ly * 0.18 + talkNod;
      h.vx += (-90 * h.x - 9 * h.vx) * dt; h.vy += (-100 * h.y - 10 * h.vy) * dt; h.x += h.vx * dt; h.y += h.vy * dt;
      h.vyaw += (-60 * (h.yaw - yawT) - 6 * h.vyaw) * dt; h.yaw += h.vyaw * dt;
      h.vpit += (-60 * (h.pit - pitT) - 6 * h.vpit) * dt; h.pit += h.vpit * dt;
      h.vrol += (-70 * (h.rol - (dizzy > 0 ? Math.sin(clock * 3) * 0.15 : 0)) - 6 * h.vrol) * dt; h.rol += h.vrol * dt;
      h.vq += (-280 * h.q - 8 * h.vq) * dt; h.q += h.vq * dt;
      h.vjx += (-220 * h.jx - 7 * h.vjx - ax * 0.1) * dt; h.vjy += (-220 * h.jy - 7 * h.vjy - ay * 0.1) * dt; h.jx += h.vjx * dt; h.jy += h.vjy * dt;
      h.x = clamp(h.x, -W * 0.4, W * 0.4); h.y = clamp(h.y, -H * 0.3, H * 0.3);
      h.yaw = clamp(h.yaw, -0.75, 0.75); h.pit = clamp(h.pit, -0.5, 0.5); h.rol = clamp(h.rol, -0.8, 0.8); h.q = clamp(h.q, -0.3, 0.3);
      const jl = 0.06 * R.faceW; h.jx = clamp(h.jx, -jl, jl); h.jy = clamp(h.jy, -jl, jl);
      arms.forEach(a => { a.va += (-50 * a.a - 5 * a.va) * dt; a.a += a.va * dt; a.vb += (-60 * a.b - 5 * a.vb) * dt; a.b += a.vb * dt; a.a = clamp(a.a, -1.6, 1.6); a.b = clamp(a.b, -1.8, 1.8); });
      if (dizzy > 0) dizzy -= dt; if (happy > 0) happy -= dt;
      pain = Math.max(0, pain - dt * (grabs.size ? 0.15 : 1.1));
      // speech envelope: syllables
      if (speech) { speech.t += dt; if (speech.t > speech.dur) { speech = null; talking = 0; } }
      syl = Math.max(0, syl - dt * 6); if (speech && Math.random() < dt * 9) syl = Math.max(syl, 0.6 + Math.random() * 0.4);
      const talk = speech ? 0.12 + 0.38 * syl : 0;
      // expression targets
      const p = pain * painP;
      blinkT -= dt; if (blinkT < 0) { blinkV = 1; blinkT = 2.2 + Math.random() * 3.5; } blinkV = Math.max(0, blinkV - dt * 7);
      ease('squint', Math.max(p * 1.0, dizzy > 0 ? 0.45 : 0, happy > 0 ? 0.35 : 0), p > ex.squint ? 22 : 5, dt);
      ease('blink', blinkV, 30, dt);
      ease('open', Math.max(talk, p * 0.9, dizzy > 0 ? 0.25 : 0, happy > 0 ? 0.35 : 0), 18, dt);
      ease('smile', happy > 0 ? 0.9 : p > 0.2 ? -0.7 * p : dizzy > 0 ? -0.2 : 0.22, 8, dt);
      ease('brow', happy > 0 ? 0.6 : speech ? 0.25 * Math.sin(clock * 3) : p > 0.2 ? -0.3 : 0, 8, dt);
      ease('inner', p > 0.2 ? p : 0, 10, dt);
      const gT = dizzy > 0 ? [Math.cos(clock * 6), Math.sin(clock * 6)] : [clamp(lx * 1.4, -1, 1), clamp(ly * 1.2, -1, 1)];
      ease('gx', gT[0], 12, dt); ease('gy', gT[1], 12, dt);
      impacts.forEach(I => I.t += dt); impacts = impacts.filter(I => I.t < 1.4);
      springs.forEach(g => { g.vdx += (-170 * g.dx - 7 * g.vdx) * dt; g.vdy += (-170 * g.dy - 7 * g.vdy) * dt; g.dx += g.vdx * dt; g.dy += g.vdy * dt; });
      springs = springs.filter(g => Math.abs(g.dx) + Math.abs(g.dy) + Math.abs(g.vdx) * 0.05 + Math.abs(g.vdy) * 0.05 > 0.3);
      marks.forEach(m => m.i -= dt / 7); marks = marks.filter(m => m.i > 0);
      idleT -= dt; if (idleT < 0) { idleT = 7 + Math.random() * 5; if (clock - lastHit > 4 && !speech) speak(pick(IDLE)); }
      if (wetA > 0) { wetA = Math.max(0, wetA - dt / 8); ovDirty = true; if (wetA === 0) wctx.clearRect(0, 0, 256, 320); }
      sprites.forEach(s => s.t += dt);
      sprites.filter(s => s.y0 !== undefined && !s.landed && s.t >= s.dur).forEach(s => { s.landed = true; landThrow(s); });
      sprites = sprites.filter(s => s.t < s.dur);
      texts.forEach(t => t.t += dt); texts = texts.filter(t => t.t < 0.9);
      parts.forEach(q => { q.t += dt; q.vy += (q.kind === 'conf' ? 600 : 900) * dt; q.x += q.vx * dt; q.y += q.vy * dt; if (q.kind === 'conf') q.vx *= 0.99; });
      parts = parts.filter(q => q.t < q.life);
      const wipe = $('#bs-wipe'), need = hasCream || wetA > 0.05; if (wipe.hidden === need) wipe.hidden = !need;
    }

    /* the 3D puppet: deform in face space, turn in 3D, project */
    function deform() {
      const fw = R.faceW, fh = R.faceH, pcx = R.faceC.x, pcy = R.faceC.y, pz = -0.25 * fw, Z = boss.Z;
      const cy_ = Math.cos(h.yaw), sy_ = Math.sin(h.yaw), cp = Math.cos(h.pit), sp = Math.sin(h.pit), cr = Math.cos(h.rol), sr = Math.sin(h.rol);
      const sx = 1 + h.q, syy = 1 - 0.9 * h.q + Math.sin(clock * 1.6) * 0.006, f = 3.2 * fw;
      const ox = HC.x + h.x, oy = HC.y + h.y;
      const imps = impacts.map(I => ({ x: I.x, y: I.y, nx: I.nx * fw * 0.2, ny: I.ny * fw * 0.2, A: I.A * Math.exp(-I.t * 4.5) * Math.cos(I.t * 21), Pn: I.A * Math.exp(-I.t * 5.5) * Math.cos(I.t * 15 + 0.6) * 0.3, s2: 2 * I.sig * I.sig }));
      const grs = [...grabs.values(), ...springs].map(g => ({ x: g.ax, y: g.ay, dx: g.dx, dy: g.dy, s2: 2 * g.sig * g.sig }));
      const M = R.mouth, line = M.c.y, yBot = Math.max(M.lo.y, line + 0.005 * fh) + 0.035 * fh, wxs = 0.42 * fw;
      const open = ex.open, sq = Math.max(ex.squint, 0), smile = ex.smile, brow = ex.brow, inner = ex.inner;
      const eyes = R.eyes, brows = R.brows, inn = R.inner, chks = R.cheeks, crn = R.corners;
      const sB = 2 * (0.12 * fw) ** 2, sI = 2 * (0.07 * fw) ** 2, sC = 2 * (0.09 * fw) ** 2, sK = 2 * (0.11 * fw) ** 2;
      const zs = 1 / (fw * 2.4);
      for (let k = 0, n = 0, o = 0; k < NV; k++, n += 2, o += 3) {
        const x = uvA[n] * TW, y = uvA[n + 1] * TH; let dx = 0, dy = 0;
        for (const I of imps) { const ex_ = x - I.x, ey = y - I.y, g = Math.exp(-(ex_ * ex_ + ey * ey) / I.s2); dx += (I.nx * I.A - ex_ * I.Pn) * g; dy += (I.ny * I.A - ey * I.Pn) * g; }
        for (const G of grs) { const ex_ = x - G.x, ey = y - G.y, g = Math.exp(-(ex_ * ex_ + ey * ey) / G.s2); dx += G.dx * g; dy += G.dy * g; }
        if (y > line) { const w = Math.min(1, (y - line) / (0.9 * fh)); dx += h.jx * w; dy += h.jy * w; }
        // jaw drop and lips
        const wx = Math.exp(-(((x - M.c.x) / wxs) ** 2));
        if (open > 0.003 && wx > 0.01) {
          const t = (y - line) / (yBot - line), sm = t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t), below = y - R.chin.y;
          const decay = below > 0 ? Math.exp(-((below / (0.3 * fh)) ** 2)) : 1;
          dy += open * 0.2 * fh * wx * sm * decay;
          if (y < line && y > R.noseBottom.y) dy -= open * 0.02 * fh * wx * (y - R.noseBottom.y) / (line - R.noseBottom.y);
        }
        for (let s = 0; s < 2; s++) {
          const c = crn[s], g = Math.exp(-((x - c.x) ** 2 + (y - c.y) ** 2) / sC), side = s ? 1 : -1;
          dy -= smile * 0.04 * fw * g; dx += side * (smile * 0.012 - open * 0.02) * fw * g;
          const e = eyes[s], qx = (x - e.c.x) / (e.hw * 1.3), qy = (y - e.c.y) / (e.hh * 2.6), ge = Math.exp(-(qx * qx + qy * qy));
          dy += (e.c.y - y) * sq * 0.35 * ge;
          const b = brows[s], gb = Math.exp(-((x - b.x) ** 2 + (y - b.y) ** 2) / sB); dy -= (brow - sq * 0.25) * 0.045 * fw * gb;
          const ii = inn[s], gi = Math.exp(-((x - ii.x) ** 2 + (y - ii.y) ** 2) / sI); dy -= inner * 0.04 * fw * gi; dx -= side * inner * 0.012 * fw * gi;
          const ck = chks[s], gk = Math.exp(-((x - ck.x) ** 2 + (y - ck.y) ** 2) / sK); dy -= (Math.max(0, smile) * 0.4 + sq * 0.35) * 0.04 * fw * gk;
        }
        // 3D
        const X = (x + dx - pcx) * sx, Y = (y + dy - pcy) * syy, Zz = Z[k] - pz;
        const X1 = X * cy_ + Zz * sy_, Z1 = -X * sy_ + Zz * cy_;
        const Y2 = Y * cp - Z1 * sp, Z2 = Y * sp + Z1 * cp;
        const X3 = X1 * cr - Y2 * sr, Y3 = X1 * sr + Y2 * cr;
        const pr = f / (f - Z2);
        posA[o] = (ox + X3 * pr * HS) * dpr; posA[o + 1] = (oy + Y3 * pr * HS) * dpr; posA[o + 2] = -Z2 * zs;
      }
    }
    function drawGL() {
      gl.viewport(0, 0, glc.width, glc.height); gl.clearColor(0, 0, 0, 0); gl.clearDepth(1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      if (ovDirty) { octx.clearRect(0, 0, 256, 320); octx.globalAlpha = wetA; octx.drawImage(water, 0, 0); octx.globalAlpha = 1; octx.drawImage(cream, 0, 0); upload(tOv, ov); ovDirty = false; }
      gl.useProgram(prog);
      gl.bindBuffer(gl.ARRAY_BUFFER, vbuf); gl.bufferSubData(gl.ARRAY_BUFFER, 0, posA); gl.enableVertexAttribArray(L.aP); gl.vertexAttribPointer(L.aP, 3, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, ubuf); gl.enableVertexAttribArray(L.aU); gl.vertexAttribPointer(L.aU, 2, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibuf);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tFace); gl.uniform1i(L.uT, 0);
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, tOv); gl.uniform1i(L.uO, 1);
      gl.uniform2f(L.uR, glc.width, glc.height);
      const [eA, eB] = R.eyes, lid = Math.min(1, Math.max(ex.blink, ex.squint * 0.95));
      gl.uniform4f(L.uEA, eA.c.x, eA.c.y, eA.hw, eA.hh); gl.uniform4f(L.uEB, eB.c.x, eB.c.y, eB.hw, eB.hh);
      gl.uniform2f(L.uEAng, eA.ang, eB.ang); gl.uniform2f(L.uLid, lid, lid);
      gl.uniform2f(L.uGaze, ex.gx * eA.hw * 0.32 / TW, ex.gy * eA.hh * 0.25 / TH);
      gl.uniform3fv(L.uLA, boss.lid[0]); gl.uniform3fv(L.uLB, boss.lid[1]);
      const M = R.mouth, line = M.c.y, yBot = Math.max(M.lo.y, line + 0.005 * R.faceH) + 0.035 * R.faceH;
      gl.uniform4f(L.uM, M.c.x, (line + yBot) / 2, M.hw * 0.95, (yBot - line) / 2 + 0.006 * R.faceH);
      gl.uniform1f(L.uOpen, clamp(ex.open * 1.6, 0, 1));
      const K = new Float32Array(24); marks.slice(-6).forEach((m, i) => K.set([m.u, m.v, m.r, Math.max(0, m.i)], i * 4)); gl.uniform4fv(L.uK, K);
      gl.drawElements(gl.TRIANGLES, nIdx, gl.UNSIGNED_SHORT, 0);
    }

    function drawBG() {
      const x = bctx; x.setTransform(dpr, 0, 0, dpr, 0, 0);
      x.fillStyle = '#E9EEF5'; x.fillRect(0, 0, W, H);
      const wx = W * 0.07, wy = H * 0.05, ww = W * 0.3, wh = H * 0.24;
      x.fillStyle = '#fff'; x.fillRect(wx - 6, wy - 6, ww + 12, wh + 12); x.fillStyle = '#CFE6FF'; x.fillRect(wx, wy, ww, wh);
      x.fillStyle = '#A9C1DE'; [[0.05, 0.45], [0.25, 0.3], [0.45, 0.55], [0.68, 0.38], [0.85, 0.5]].forEach(([a, b]) => x.fillRect(wx + ww * a, wy + wh * b, ww * 0.16, wh * (1 - b)));
      x.fillStyle = '#fff'; x.fillRect(wx + ww / 2 - 3, wy, 6, wh);
      x.fillStyle = '#7FB77E'; x.beginPath(); x.ellipse(W * 0.9, H * 0.62, W * 0.07, H * 0.12, 0, 0, 7); x.fill();
      x.fillStyle = '#C98B4A'; x.fillRect(W * 0.86, H * 0.7, W * 0.08, H * 0.1);
      x.fillStyle = '#D9DFEA'; x.fillRect(0, H * 0.8, W, H * 0.2);
      // body with arms
      const fwS = R.faceW * HS, bx = HC.x + h.x * 0.35, by = HC.y + (R.chin.y - R.faceC.y + 0.36 * R.faceH) * HS + h.y * 0.3, sw = fwS * 1.35;
      const skin = 'rgb(' + boss.skin.map(v => Math.round(v * 235)).join(',') + ')';
      x.save(); x.translate(bx, H + 20); x.rotate(h.rol * 0.2 + h.yaw * 0.08 + h.x * 0.0006); x.translate(-bx, -(H + 20));
      x.fillStyle = skin; x.fillRect(bx - fwS * 0.2, by - 0.5 * R.faceH * HS, fwS * 0.4, 0.62 * R.faceH * HS);
      const arm = (s, A) => {
        const shx = bx + s * sw * 0.86, shy = by + fwS * 0.32, l1 = fwS * 0.75, l2 = fwS * 0.68;
        const a1 = Math.PI / 2 - s * 0.32 + s * A.a, a2 = a1 - s * (0.55 + A.b);
        const ex_ = shx + Math.cos(a1) * l1, ey = shy + Math.sin(a1) * l1, hx = ex_ + Math.cos(a2) * l2, hy = ey + Math.sin(a2) * l2;
        x.strokeStyle = (boss.outfit && boss.outfit.jacket) || '#2D3A5C'; x.lineCap = 'round'; x.lineWidth = fwS * 0.3; x.beginPath(); x.moveTo(shx, shy); x.lineTo(ex_, ey); x.lineTo(hx, hy); x.stroke();
        x.strokeStyle = '#fff'; x.lineWidth = fwS * 0.3; x.beginPath(); x.moveTo(hx - Math.cos(a2) * 2, hy - Math.sin(a2) * 2); x.lineTo(hx, hy); x.stroke();
        x.fillStyle = skin; x.beginPath(); x.arc(hx + Math.cos(a2) * fwS * 0.12, hy + Math.sin(a2) * fwS * 0.12, fwS * 0.15, 0, 7); x.fill();
      };
      arm(-1, arms[0]); arm(1, arms[1]);
      const o = boss.outfit || { jacket: '#2D3A5C', shirt: '#fff', tie: '#C8323C' };
      x.fillStyle = o.jacket; x.beginPath(); x.moveTo(bx - sw, H + 30); x.lineTo(bx - sw * 0.95, by + fwS * 0.4);
      x.quadraticCurveTo(bx - sw * 0.9, by + fwS * 0.12, bx - fwS * 0.3, by + fwS * 0.06); x.lineTo(bx + fwS * 0.3, by + fwS * 0.06);
      x.quadraticCurveTo(bx + sw * 0.9, by + fwS * 0.12, bx + sw * 0.95, by + fwS * 0.4); x.lineTo(bx + sw, H + 30); x.closePath(); x.fill();
      if (o.hoodie) {
        x.fillStyle = 'rgba(0,0,0,.18)'; x.beginPath(); x.ellipse(bx, by + fwS * 0.1, fwS * 0.42, fwS * 0.16, 0, 0, 7); x.fill();
        x.strokeStyle = '#fff'; x.lineWidth = 3; x.lineCap = 'round'; for (const s of [-1, 1]) { x.beginPath(); x.moveTo(bx + s * fwS * 0.12, by + fwS * 0.2); x.quadraticCurveTo(bx + s * fwS * 0.16, by + fwS * 0.5 + Math.sin(clock * 3 + s) * 4, bx + s * fwS * 0.1, by + fwS * 0.7); x.stroke(); }
        x.fillStyle = 'rgba(0,0,0,.12)'; x.fillRect(bx - fwS * 0.45, by + fwS * 0.9, fwS * 0.9, fwS * 0.4);
      } else {
        x.fillStyle = o.shirt || '#fff'; x.beginPath(); x.moveTo(bx - fwS * 0.3, by + fwS * 0.06); x.lineTo(bx + fwS * 0.3, by + fwS * 0.06); x.lineTo(bx, by + fwS * 0.95); x.closePath(); x.fill();
        if (o.tie) {
          x.fillStyle = o.tie; const tw = fwS * 0.08, flap = Math.sin(clock * 3) * 0.02 + h.vx * 0.0004;
          x.save(); x.translate(bx, by + fwS * 0.1); x.rotate(flap);
          x.beginPath(); x.moveTo(-tw, 0); x.lineTo(tw, 0); x.lineTo(tw * 0.6, fwS * 0.12); x.lineTo(tw * 1.3, fwS * 0.95); x.lineTo(0, fwS * 1.1); x.lineTo(-tw * 1.3, fwS * 0.95); x.lineTo(-tw * 0.6, fwS * 0.12); x.closePath(); x.fill(); x.restore();
        }
        if (o.bow) { x.fillStyle = o.bow; const w = fwS * 0.14; x.beginPath(); x.moveTo(bx, by + fwS * 0.14); x.lineTo(bx - w, by + fwS * 0.06); x.lineTo(bx - w, by + fwS * 0.22); x.closePath(); x.moveTo(bx, by + fwS * 0.14); x.lineTo(bx + w, by + fwS * 0.06); x.lineTo(bx + w, by + fwS * 0.22); x.closePath(); x.fill(); x.beginPath(); x.arc(bx, by + fwS * 0.14, fwS * 0.04, 0, 7); x.fill(); }
        if (o.pearls) { x.fillStyle = '#FFFDF6'; for (let k = 0; k <= 10; k++) { const t = k / 10, px_ = bx - fwS * 0.26 + t * fwS * 0.52, py_ = by + fwS * 0.1 + Math.sin(t * Math.PI) * fwS * 0.2; x.beginPath(); x.arc(px_, py_, fwS * 0.03, 0, 7); x.fill(); } }
        x.strokeStyle = 'rgba(0,0,0,.25)'; x.lineWidth = 3; x.beginPath(); x.moveTo(bx - fwS * 0.3, by + fwS * 0.06); x.lineTo(bx - fwS * 0.06, by + fwS * 1.05); x.moveTo(bx + fwS * 0.3, by + fwS * 0.06); x.lineTo(bx + fwS * 0.06, by + fwS * 1.05); x.stroke();
      }
      x.restore();
    }
    function drawHead2D() {
      const x = fctx; x.save(); x.translate(HC.x + h.x, HC.y + h.y); x.rotate(h.rol); x.scale((1 + h.q) * HS, (1 - 0.9 * h.q) * HS); x.translate(-R.faceC.x, -R.faceC.y);
      x.drawImage(boss.tex, 0, 0); x.restore();
    }
    function drawProp(x, kind, s) {
      x.lineWidth = 3; x.strokeStyle = '#1E2233'; x.lineJoin = 'round';
      if (kind === 'hand') {
        x.fillStyle = '#fff'; x.beginPath(); x.roundRect(-26 * s, -22 * s, 44 * s, 48 * s, 16 * s); x.fill(); x.stroke();
        x.beginPath(); x.ellipse(-28 * s, 2 * s, 9 * s, 16 * s, -0.5, 0, 7); x.fill(); x.stroke();
        x.fillStyle = '#E9EEF5'; x.beginPath(); x.roundRect(-20 * s, 24 * s, 32 * s, 16 * s, 6 * s); x.fill(); x.stroke();
      } else if (kind === 'chicken') {
        x.fillStyle = '#FFE14D'; x.beginPath(); x.ellipse(0, 40 * s, 14 * s, 44 * s, 0, 0, 7); x.fill(); x.stroke();
        x.beginPath(); x.arc(0, -8 * s, 15 * s, 0, 7); x.fill(); x.stroke();
        x.fillStyle = '#E8403A'; x.beginPath(); x.moveTo(-8 * s, -20 * s); x.lineTo(-3 * s, -32 * s); x.lineTo(2 * s, -22 * s); x.lineTo(8 * s, -30 * s); x.lineTo(9 * s, -18 * s); x.fill();
        x.fillStyle = '#FF8A3D'; x.beginPath(); x.moveTo(12 * s, -10 * s); x.lineTo(26 * s, -6 * s); x.lineTo(12 * s, -2 * s); x.fill();
        x.fillStyle = '#1E2233'; x.beginPath(); x.arc(4 * s, -12 * s, 2.5 * s, 0, 7); x.fill();
      } else if (kind === 'bat') {
        x.fillStyle = '#FF8A3D'; x.beginPath(); x.moveTo(-7 * s, 90 * s); x.lineTo(7 * s, 90 * s); x.lineTo(16 * s, -10 * s); x.quadraticCurveTo(16 * s, -34 * s, 0, -34 * s); x.quadraticCurveTo(-16 * s, -34 * s, -16 * s, -10 * s); x.closePath(); x.fill(); x.stroke();
        x.fillStyle = '#1E2233'; x.fillRect(-8 * s, 66 * s, 16 * s, 24 * s);
      } else if (kind === 'pie') {
        x.fillStyle = '#C98B4A'; x.beginPath(); x.ellipse(0, 6 * s, 32 * s, 12 * s, 0, 0, 7); x.fill(); x.stroke();
        x.fillStyle = '#FFF3D6'; x.beginPath(); x.ellipse(0, 0, 30 * s, 12 * s, 0, 0, 7); x.fill(); x.stroke();
        x.fillStyle = '#E8403A'; x.beginPath(); x.arc(0, -6 * s, 5 * s, 0, 7); x.fill();
      } else if (kind === 'balloon') {
        x.fillStyle = '#5FA8F0'; x.beginPath(); x.ellipse(0, 0, 22 * s, 26 * s, 0, 0, 7); x.fill(); x.stroke();
        x.fillStyle = 'rgba(255,255,255,.7)'; x.beginPath(); x.ellipse(-8 * s, -9 * s, 5 * s, 8 * s, 0, 0, 7); x.fill();
      } else {
        x.fillStyle = '#F06A97'; x.beginPath(); x.arc(0, 0, 22 * s, 0, 7); x.fill(); x.stroke();
        x.fillStyle = 'rgba(255,255,255,.7)'; x.beginPath(); x.ellipse(-7 * s, -8 * s, 6 * s, 4 * s, 0, 0, 7); x.fill();
      }
    }
    const star = (x, cx, cy, r) => { x.beginPath(); for (let i = 0; i < 10; i++) { const a = i * Math.PI / 5 - Math.PI / 2, rr = i % 2 ? r * 0.45 : r; x.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr); } x.closePath(); x.fill(); x.stroke(); };
    function drawFX() {
      const x = fctx; x.setTransform(dpr, 0, 0, dpr, 0, 0); x.clearRect(0, 0, W, H);
      if (!glOK) drawHead2D();
      const topY = HC.y + h.y + (R.top.y - R.faceC.y - 0.15 * R.faceH) * HS;
      if (dizzy > 0) { x.fillStyle = '#FFD23F'; x.strokeStyle = '#1E2233'; x.lineWidth = 2; for (let i = 0; i < 5; i++) { const a = clock * 4 + i * 1.256; star(x, HC.x + h.x + Math.cos(a) * R.faceW * HS * 0.6, topY + Math.sin(a) * 14, 10); } }
      for (const s of sprites) {
        x.save(); const k = Math.min(1, s.t / s.dur);
        if (s.y0 !== undefined) { const px = s.x0 + (s.x - s.x0) * k, py = s.y0 + (s.y - s.y0) * k - Math.sin(k * Math.PI) * 60; x.translate(px, py); x.rotate(k * 6); drawProp(x, s.kind, 1.5 - 0.5 * k); }
        else if (s.fall) { x.globalAlpha = 1 - k; x.translate(s.x, s.y + k * k * 300); drawProp(x, s.kind, 1); }
        else if (s.bounce) { x.globalAlpha = 1 - k; x.translate(s.x + s.vx * s.t, s.y - 200 * s.t + 600 * s.t * s.t); drawProp(x, 'ball', 0.9); }
        else { const sw = k < 0.35 ? -1.3 + (k / 0.35) * 1.3 : 0, out = k > 0.6 ? (k - 0.6) / 0.4 : 0; x.globalAlpha = 1 - out; x.translate(s.x, s.y); x.rotate((s.ang || 0) - Math.PI / 2 + sw); x.translate(0, -30 - out * 30); drawProp(x, s.kind, 1); }
        x.restore();
      }
      for (const p of parts) {
        x.globalAlpha = Math.max(0, 1 - p.t / p.life); x.fillStyle = p.c;
        if (p.kind === 'conf') { x.save(); x.translate(p.x, p.y); x.rotate(p.t * 8 + p.r); x.fillRect(-4, -2, 8, 4); x.restore(); }
        else { x.beginPath(); x.arc(p.x, p.y, p.r, 0, 7); x.fill(); }
      }
      x.globalAlpha = 1;
      for (const t of texts) {
        const k = t.t, sc = k < 0.12 ? 0.4 + k / 0.12 * 0.8 : k < 0.2 ? 1.2 - (k - 0.12) / 0.08 * 0.2 : 1;
        x.save(); x.globalAlpha = k > 0.6 ? 1 - (k - 0.6) / 0.3 : 1; x.translate(t.x, t.y - k * 40); x.rotate(t.rot); x.scale(sc, sc);
        x.font = 'italic 900 34px ui-rounded, system-ui, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
        x.lineWidth = 7; x.strokeStyle = '#1E2233'; x.strokeText(t.text, 0, 0); x.fillStyle = t.col; x.fillText(t.text, 0, 0); x.restore();
      }
      if (speech) {
        x.font = '800 16px ui-rounded, system-ui, sans-serif';
        const words = speech.text.split(' '), lines = []; let ln = '';
        for (const w of words) { const t = ln ? ln + ' ' + w : w; if (x.measureText(t).width > 170 && ln) { lines.push(ln); ln = w; } else ln = t; }
        lines.push(ln);
        const bw = Math.max(...lines.map(l => x.measureText(l).width)) + 28, bh = lines.length * 20 + 18;
        let bx = HC.x + h.x + R.faceW * HS * 0.45, by = topY - bh - 6;
        bx = clamp(bx, 8, W - bw - 8); by = Math.max(8, by);
        const a = Math.min(1, speech.t * 6, (speech.dur - speech.t) * 4);
        x.globalAlpha = Math.max(0, a); x.fillStyle = '#fff'; x.strokeStyle = '#1E2233'; x.lineWidth = 2.5;
        x.beginPath(); x.roundRect(bx, by, bw, bh, 16); x.fill(); x.stroke();
        x.beginPath(); x.moveTo(bx + 22, by + bh - 1); x.lineTo(bx + 14, by + bh + 16); x.lineTo(bx + 38, by + bh - 1); x.closePath(); x.fill(); x.stroke();
        x.fillStyle = '#fff'; x.fillRect(bx + 20, by + bh - 4, 20, 5);
        x.fillStyle = '#1E2233'; x.textAlign = 'left'; x.textBaseline = 'top'; lines.forEach((l, i) => x.fillText(l, bx + 14, by + 10 + i * 20));
        x.globalAlpha = 1;
      }
    }
    function tick(dt) {
      if (!running || !boss || !W) return;
      const n = Math.max(1, Math.ceil(dt / (1 / 120))), s = dt / n;
      for (let i = 0; i < n; i++) physics(s);
      drawBG();
      if (glOK) { deform(); drawGL(); }
      drawFX();
    }
    return { start, stop, tick, resize, speak: t => speak(t) };
  })();

  screens.boss = {
    show() {
      if (boss) { showView('game'); return; }
      const pick = store.get('boss-pick', null);
      if (pick && pick !== 'photo') { boss = cartoonBoss(pick); showView('game'); return; }
      if (pick === 'photo') loadBoss().then(b => { if (b && !boss) boss = b; showView(boss ? 'game' : 'intro'); });
      else showView('intro');
    },
    hide() { game.stop(); },
    tick(dt) { if (mode === 'game') game.tick(dt); },
    layout() { if (mode === 'setup') setup.resize(); if (mode === 'game') game.resize(); }
  };
})();
