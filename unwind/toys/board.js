/* Unwind — Click board: a fidget-cube style board of switches, rockers, keys, a big button, a dial, a slider and a joystick */
(() => {
  'use strict';
  const { $, sfx, tone, noise, haptic, screens, store } = window.UNWIND;
  const fb = $('#fb'), nEl = $('#fb-n');
  let clicks = store.get('board-clicks', 0);
  const count = (n) => { clicks += n || 1; nEl.textContent = clicks; if (clicks % 10 === 0) store.set('board-clicks', clicks); };
  const snd = {
    rocker() { noise(0.02, 0.6, 'bandpass', 1200, null, 2); tone('sine', 120, 70, 0.05, 0.3); },
    keyDown() { noise(0.018, 0.7, 'bandpass', 2600, null, 3); tone('triangle', 240, 140, 0.03, 0.25); },
    keyUp() { noise(0.012, 0.35, 'bandpass', 3400, null, 3); },
    big() { tone('square', 140, 60, 0.07, 0.12); noise(0.03, 0.5, 'lowpass', 900, null, 1); },
    tick() { noise(0.008, 0.5, 'bandpass', 4200, null, 4); },
    thunk() { tone('sine', 110, 60, 0.08, 0.35); }
  };
  const colors = ['#F06A97', '#FFC145', '#4FA8F0', '#4FC3A1', '#8C7CF8'];
  const cell = (cls, label) => { const c = document.createElement('div'); c.className = 'cell ' + cls; if (label) c.insertAdjacentHTML('beforeend', '<small>' + label + '</small>'); fb.appendChild(c); return c; };

  // toggles
  for (let i = 0; i < 3; i++) {
    const c = cell('c2'), b = document.createElement('button'); b.className = 'swt'; b.style.setProperty('--c', colors[i]);
    b.setAttribute('aria-pressed', 'false'); b.setAttribute('aria-label', 'Switch ' + (i + 1));
    b.innerHTML = '<span class="lamp"></span><span class="trk"><span class="knob"></span></span>';
    b.addEventListener('click', () => { b.setAttribute('aria-pressed', b.getAttribute('aria-pressed') !== 'true'); sfx.click(); haptic(); count(); });
    c.prepend(b);
  }
  // rockers + big button
  for (let i = 0; i < 2; i++) {
    const c = cell('c2'), b = document.createElement('button'); b.className = 'rocker'; b.style.setProperty('--c', colors[3 + i]);
    b.setAttribute('aria-pressed', 'false'); b.setAttribute('aria-label', 'Rocker switch ' + (i + 1));
    b.innerHTML = '<span><b>I</b><b>O</b></span>';
    b.addEventListener('click', () => { b.setAttribute('aria-pressed', b.getAttribute('aria-pressed') !== 'true'); snd.rocker(); haptic(true); count(); });
    c.prepend(b);
  }
  {
    const c = cell('c2'), b = document.createElement('button'); b.className = 'arcade'; b.setAttribute('aria-label', 'Big button');
    const up = () => { if (!b.classList.contains('down')) return; b.classList.remove('down'); snd.keyUp(); };
    b.addEventListener('pointerdown', e => { e.preventDefault(); b.classList.add('down'); snd.big(); haptic(true); count(); });
    b.addEventListener('pointerup', up); b.addEventListener('pointerleave', up); b.addEventListener('pointercancel', up);
    c.prepend(b);
  }
  // keyboard keys
  {
    const c = cell('c6', 'Clicky keys'), row = document.createElement('div'); row.className = 'keys';
    ['Esc', 'Ctrl', 'Space', 'Enter'].forEach(k => {
      const b = document.createElement('button'); b.className = 'key'; b.textContent = k; if (k === 'Space') b.style.flex = '1';
      const up = () => { if (!b.classList.contains('down')) return; b.classList.remove('down'); snd.keyUp(); };
      b.addEventListener('pointerdown', e => { e.preventDefault(); b.classList.add('down'); snd.keyDown(); haptic(); count(); });
      b.addEventListener('pointerup', up); b.addEventListener('pointerleave', up); b.addEventListener('pointercancel', up);
      row.appendChild(b);
    });
    c.prepend(row);
  }
  // dial with detents
  {
    const c = cell('c3', 'Dial'), d = document.createElement('div'); d.className = 'dial'; d.setAttribute('role', 'slider'); d.setAttribute('aria-label', 'Dial');
    d.innerHTML = '<i></i>'; c.prepend(d);
    let rot = 0, last = null, det = 0;
    const ang = e => { const r = d.getBoundingClientRect(); return Math.atan2(e.clientY - r.top - r.height / 2, e.clientX - r.left - r.width / 2) * 180 / Math.PI; };
    d.addEventListener('pointerdown', e => { e.preventDefault(); try { d.setPointerCapture(e.pointerId); } catch (x) {} last = ang(e); });
    d.addEventListener('pointermove', e => {
      if (last === null) return; const a = ang(e); let x = a - last; if (x > 180) x -= 360; if (x < -180) x += 360; last = a; rot += x;
      d.style.transform = 'rotate(' + rot + 'deg)';
      const nd = Math.round(rot / 20); if (nd !== det) { det = nd; snd.tick(); haptic(); count(); d.setAttribute('aria-valuenow', ((det % 18) + 18) % 18); }
    });
    const end = () => { last = null; }; d.addEventListener('pointerup', end); d.addEventListener('pointercancel', end);
  }
  // joystick
  {
    const c = cell('c3', 'Joystick'), j = document.createElement('div'); j.className = 'joy'; j.setAttribute('aria-label', 'Joystick');
    j.innerHTML = '<b></b>'; c.prepend(j);
    const k = j.firstChild; let on = false, dir = -1, x = 0, y = 0, raf = 0;
    const move = e => {
      const r = j.getBoundingClientRect(); let dx = e.clientX - r.left - r.width / 2, dy = e.clientY - r.top - r.height / 2; const n = Math.hypot(dx, dy), m = 34;
      if (n > m) { dx *= m / n; dy *= m / n; }
      x = dx; y = dy; k.style.transform = 'translate(' + dx + 'px,' + dy + 'px)';
      const nd = n > 20 ? Math.round(Math.atan2(dy, dx) / (Math.PI / 4) + 8) % 8 : -1;
      if (nd !== dir) { dir = nd; if (nd >= 0) { snd.tick(); haptic(); count(); } }
    };
    j.addEventListener('pointerdown', e => { e.preventDefault(); try { j.setPointerCapture(e.pointerId); } catch (z) {} on = true; cancelAnimationFrame(raf); move(e); });
    j.addEventListener('pointermove', e => { if (on) move(e); });
    const end = () => {
      if (!on) return; on = false; dir = -1;
      const back = () => { x *= 0.6; y *= 0.6; k.style.transform = 'translate(' + x + 'px,' + y + 'px)'; if (Math.abs(x) + Math.abs(y) > 0.5) raf = requestAnimationFrame(back); else k.style.transform = ''; };
      back(); snd.thunk(); haptic();
    };
    j.addEventListener('pointerup', end); j.addEventListener('pointercancel', end);
  }
  // notched slider
  {
    const c = cell('c6', 'Slider'), s = document.createElement('div'); s.className = 'slider'; s.setAttribute('role', 'slider'); s.setAttribute('aria-label', 'Slider');
    s.innerHTML = '<div class="tr"></div><div class="th" style="left:14px"></div>'; c.prepend(s);
    const th = s.lastChild; let on = false, notch = 0;
    const set = e => {
      const r = s.getBoundingClientRect(), x = Math.max(14, Math.min(r.width - 14, e.clientX - r.left)); th.style.left = x + 'px';
      const n = Math.round((x - 14) / (r.width - 28) * 10); if (n !== notch) { notch = n; snd.tick(); haptic(); count(); s.setAttribute('aria-valuenow', n); }
    };
    s.addEventListener('pointerdown', e => { e.preventDefault(); try { s.setPointerCapture(e.pointerId); } catch (z) {} on = true; set(e); });
    s.addEventListener('pointermove', e => { if (on) set(e); });
    const end = () => { on = false; }; s.addEventListener('pointerup', end); s.addEventListener('pointercancel', end);
  }
  screens.switches = { show() { nEl.textContent = clicks; }, hide() { store.set('board-clicks', clicks); } };
})();
