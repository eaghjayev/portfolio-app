/* Unwind — Spinner: skins unlocked by total spins, longer glide, personal top spins */
(() => {
  'use strict';
  const { $, sfx, haptic, screens, store, prefs, nodes } = window.UNWIND;
  const SKINS = [
    { id: 'classic', name: 'Classic', need: 0, glide: 0.72, hum: 1 },
    { id: 'metal', name: 'Metal', need: 50, glide: 0.8, hum: 1.5 },
    { id: 'glow', name: 'Glow', need: 250, glide: 0.82, hum: 0.8 },
    { id: 'rainbow', name: 'Rainbow', need: 1000, glide: 0.86, hum: 1.2 }
  ];
  const sec = $('#s-spin'), dial = $('#spin-dial'), rpmEl = $('#spin-rpm'), bestEl = $('#spin-best'), turnsEl = $('#spin-turns'), note = $('#spin-note');
  const st = store.get('spin', { total: 0, skin: 'classic', top: [] });
  let a = 0, v = 0, total = st.total * 360, drag = null, hum = null, shown = '', peak = 0, skin = SKINS.find(s => s.id === st.skin) || SKINS[0];
  const save = () => { st.total = Math.floor(total / 360); store.set('spin', st); };

  const chips = $('#spin-skins');
  const lockSvg = '<svg class="lock" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>';
  function paintSkins() {
    const spins = Math.floor(total / 360);
    chips.innerHTML = '';
    SKINS.forEach(s => {
      const open = spins >= s.need, b = document.createElement('button');
      b.className = 'chip'; b.setAttribute('aria-pressed', s.id === skin.id);
      b.innerHTML = open ? s.name : lockSvg + s.name + ' · ' + spins + '/' + s.need;
      if (!open) b.disabled = true;
      b.addEventListener('click', () => { skin = s; st.skin = s.id; save(); applySkin(); paintSkins(); sfx.click(); haptic(); });
      chips.appendChild(b);
    });
  }
  function applySkin() {
    dial.className = 'skin-' + skin.id; sec.classList.toggle('dark', skin.id === 'glow');
    if (skin.id !== 'rainbow') dial.style.filter = '';
  }
  const ang = e => { const r = dial.getBoundingClientRect(); return Math.atan2(e.clientY - (r.top + r.height / 2), e.clientX - (r.left + r.width / 2)) * 180 / Math.PI; };
  dial.addEventListener('pointerdown', e => {
    try { dial.setPointerCapture(e.pointerId); } catch (x) {}
    drag = { last: ang(e), t: performance.now(), id: e.pointerId }; v = 0; peak = 0; haptic();
  });
  dial.addEventListener('pointermove', e => {
    if (!drag || e.pointerId !== drag.id) return;
    const x = ang(e); let d = x - drag.last; if (d > 180) d -= 360; if (d < -180) d += 360;
    const now = performance.now(), dt = Math.max(4, now - drag.t);
    v = v * 0.5 + (d / dt * 1000) * 0.5; a += d; total += Math.abs(d); drag.last = x; drag.t = now;
  });
  const end = e => {
    if (!drag || (e && e.pointerId !== drag.id)) return;
    if (performance.now() - drag.t > 120) v = 0;
    v = Math.max(-6000, Math.min(6000, v * 1.45)); drag = null;
    if (Math.abs(v) > 400) haptic(true);
  };
  dial.addEventListener('pointerup', end); dial.addEventListener('pointercancel', end);
  $('#spin-flick').addEventListener('click', () => { v = Math.min(6000, Math.max(v, 0) + 2000); haptic(true); sfx.click(); });
  $('#spin-stop').addEventListener('click', () => { v = 0; haptic(); });

  /* records */
  function record(rpm) {
    if (rpm < 30) return;
    const d = new Date(), when = d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
    st.top.push({ rpm, when, skin: skin.name }); st.top.sort((x, y) => y.rpm - x.rpm); st.top = st.top.slice(0, 5); save();
  }
  const sheet = $('#spin-sheet');
  $('#spin-rec').addEventListener('click', () => {
    $('#spin-list').innerHTML = st.top.length ? st.top.map(r => '<li>' + r.rpm + ' RPM · ' + r.skin + ' · ' + r.when + '</li>').join('') : '<li>No spins yet. Give it a flick!</li>';
    sheet.hidden = false;
  });
  $('#spin-sheet-x').addEventListener('click', () => { sheet.hidden = true; });

  /* hum */
  function startHum() {
    const n = nodes(); if (!n || hum) return;
    const o = n.ac.createOscillator(), o2 = n.ac.createOscillator(), f = n.ac.createBiquadFilter(), g = n.ac.createGain();
    o.type = 'sawtooth'; o2.type = 'triangle'; f.type = 'lowpass'; f.frequency.value = 700; g.gain.value = 0;
    o.connect(f); o2.connect(f); f.connect(g); g.connect(n.master); o.start(); o2.start();
    hum = { o, o2, g, ac: n.ac };
  }
  function stopHum() { if (!hum) return; const h = hum; hum = null; try { h.g.gain.setTargetAtTime(0, h.ac.currentTime, 0.05); setTimeout(() => { try { h.o.stop(); h.o2.stop(); } catch (e) {} }, 300); } catch (e) {} }

  let lastSpins = Math.floor(total / 360);
  screens.spin = {
    show() { applySkin(); paintSkins(); bestEl.textContent = st.top[0] ? st.top[0].rpm : 0; },
    hide() { stopHum(); save(); sheet.hidden = true; },
    tick(dt) {
      if (!drag) { a += v * dt; total += Math.abs(v * dt); v *= Math.pow(skin.glide, dt); if (Math.abs(v) < 4) { if (v !== 0 && peak) { record(peak); peak = 0; } v = 0; } }
      a %= 360;
      dial.style.transform = 'rotate(' + a.toFixed(2) + 'deg)';
      const rpm = Math.round(Math.abs(v) / 6); if (rpm > peak) peak = rpm;
      if (skin.id === 'rainbow') dial.style.filter = 'hue-rotate(' + Math.round(a) + 'deg)';
      const spins = Math.floor(total / 360);
      const s = rpm + '|' + spins + '|' + (st.top[0] ? st.top[0].rpm : 0);
      if (s !== shown) {
        shown = s; rpmEl.textContent = rpm; turnsEl.textContent = spins; bestEl.textContent = Math.max(st.top[0] ? st.top[0].rpm : 0, peak);
        if (spins !== lastSpins) {
          const unlocked = SKINS.find(k => k.need > lastSpins && k.need <= spins);
          lastSpins = spins;
          if (unlocked) { paintSkins(); note.textContent = unlocked.name + ' skin unlocked! Tap it above.'; [523, 784].forEach((f, i) => window.UNWIND.tone('sine', f, null, 0.3, 0.16, i * 0.12)); haptic(true); save(); }
          else if (spins % 25 === 0) save();
        }
      }
      if (rpm > 3 && prefs.sound) startHum();
      if (hum) {
        const t = hum.ac.currentTime;
        hum.o.frequency.setTargetAtTime((38 + rpm * 0.22) * skin.hum, t, 0.05);
        hum.o2.frequency.setTargetAtTime((76 + rpm * 0.44) * skin.hum, t, 0.05);
        hum.g.gain.setTargetAtTime(prefs.sound ? Math.min(0.07, rpm / 7000) : 0, t, 0.08);
        if (rpm === 0 && !drag) stopHum();
      }
    }
  };
})();
