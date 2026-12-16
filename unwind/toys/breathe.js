/* Unwind — Breathe: calm, box and 4-7-8 patterns, 1/3/5 minute sessions, rain or ocean sound, daily calendar reminder */
(() => {
  'use strict';
  const { $, sfx, tone, haptic, screens, store, nodes, prefs } = window.UNWIND;
  const PATTERNS = [
    { id: 'calm', name: 'Calm 4·4·6', ph: [['Breathe in', 4, 0.55, 1], ['Hold', 4, 1, 1], ['Breathe out', 6, 1, 0.55]] },
    { id: 'box', name: 'Box 4·4·4·4', ph: [['Breathe in', 4, 0.55, 1], ['Hold', 4, 1, 1], ['Breathe out', 4, 1, 0.55], ['Hold', 4, 0.55, 0.55]] },
    { id: '478', name: 'Relax 4·7·8', ph: [['Breathe in', 4, 0.55, 1], ['Hold', 7, 1, 1], ['Breathe out', 8, 1, 0.55]] }
  ];
  const LENS = [1, 3, 5];
  const orb = $('#orb'), ph = $('#orb-phase'), cnt = $('#orb-count'), go = $('#br-go'), prog = $('#br-prog');
  const st = store.get('breathe', { pat: 'calm', len: 3, sound: 'off', sessions: 0, streak: 0, last: '' });
  let running = false, t = 0, phase = -1, amb = null;
  const save = () => store.set('breathe', st);
  const pat = () => PATTERNS.find(p => p.id === st.pat) || PATTERNS[0];
  const ease = x => 0.5 - Math.cos(Math.PI * x) / 2;
  const todayKey = d => d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate();

  function chipRow(el, items, cur, onPick) {
    el.innerHTML = '';
    items.forEach(([id, label]) => {
      const b = document.createElement('button'); b.className = 'chip'; b.textContent = label; b.setAttribute('aria-pressed', id === cur);
      b.addEventListener('click', () => { if (running) return; onPick(id); sfx.click(); haptic(); });
      el.appendChild(b);
    });
  }
  function paintChips() {
    chipRow($('#br-pat'), PATTERNS.map(p => [p.id, p.name]), st.pat, id => { st.pat = id; save(); paintChips(); });
    chipRow($('#br-len'), LENS.map(n => [n, n + ' min']), st.len, n => { st.len = n; save(); paintChips(); });
    document.querySelectorAll('#br-snd button').forEach(b => b.setAttribute('aria-pressed', b.dataset.s === st.sound));
    $('#br-rounds').textContent = st.sessions; $('#br-streak').textContent = st.streak;
  }

  /* ambient sound: synthesized rain or ocean */
  function startAmb() {
    stopAmb(); if (st.sound === 'off' || !prefs.sound) return;
    const n = nodes(); if (!n) return;
    const { ac, master, noiseBuf } = n, src = ac.createBufferSource(); src.buffer = noiseBuf; src.loop = true;
    const f = ac.createBiquadFilter(), g = ac.createGain(); g.gain.value = 0;
    src.connect(f); f.connect(g); g.connect(master);
    const nodesList = [src];
    if (st.sound === 'rain') {
      f.type = 'bandpass'; f.frequency.value = 1400; f.Q.value = 0.5; g.gain.setTargetAtTime(0.16, ac.currentTime, 0.8);
      const drops = setInterval(() => { if (Math.random() < 0.6) tone('sine', 1800 + Math.random() * 2400, 600, 0.03, 0.02 + Math.random() * 0.03); }, 70);
      amb = { stop() { clearInterval(drops); g.gain.setTargetAtTime(0, ac.currentTime, 0.4); setTimeout(() => { try { src.stop(); } catch (e) {} }, 1500); } };
    } else {
      f.type = 'lowpass'; f.frequency.value = 600;
      const lfo = ac.createOscillator(), lg = ac.createGain(); lfo.frequency.value = 0.09; lg.gain.value = 0.11;
      lfo.connect(lg); lg.connect(g.gain); g.gain.setValueAtTime(0.13, ac.currentTime);
      const lf2 = ac.createGain(); lf2.gain.value = 350; lfo.connect(lf2); lf2.connect(f.frequency);
      lfo.start(); nodesList.push(lfo);
      amb = { stop() { g.gain.cancelScheduledValues(ac.currentTime); g.gain.setTargetAtTime(0, ac.currentTime, 0.4); setTimeout(() => { try { src.stop(); lfo.stop(); } catch (e) {} }, 1500); } };
    }
    src.start();
  }
  function stopAmb() { if (amb) { amb.stop(); amb = null; } }
  document.querySelectorAll('#br-snd button').forEach(b => b.addEventListener('click', () => {
    st.sound = b.dataset.s; save(); paintChips(); sfx.click(); if (running) startAmb();
  }));

  function setPhase(p) {
    if (p === phase) return; phase = p;
    if (p >= 0) { tone('sine', [392, 523.25, 329.63, 440][p] || 392, null, 1.4, 0.15); haptic(); }
  }
  function stop(done) {
    running = false; t = 0; setPhase(-1); orb.style.transform = 'scale(.55)'; stopAmb();
    prog.setAttribute('stroke-dashoffset', 295.3); go.textContent = 'Start';
    if (done) {
      const today = new Date(), k = todayKey(today), y = new Date(today); y.setDate(y.getDate() - 1);
      if (st.last !== k) { st.streak = st.last === todayKey(y) ? st.streak + 1 : 1; st.last = k; }
      st.sessions++; save(); paintChips();
      ph.textContent = 'Well done'; cnt.textContent = st.streak + '-day streak';
      [523.25, 659.25, 783.99].forEach((f, i) => tone('sine', f, null, 0.6, 0.14, i * 0.18)); haptic(true);
    } else { ph.textContent = 'Ready'; cnt.textContent = 'Tap start'; }
  }
  go.addEventListener('click', () => { if (running) stop(false); else { running = true; t = 0; phase = -1; go.textContent = 'Stop'; startAmb(); } });

  /* daily reminder as a repeating calendar event */
  const rem = $('#br-rem'), msg = $('#br-rem-msg');
  $('#br-bell').addEventListener('click', () => { rem.hidden = false; msg.textContent = ''; });
  $('#br-rem-x').addEventListener('click', () => { rem.hidden = true; });
  $('#br-rem-go').addEventListener('click', () => {
    const [hh, mm] = ($('#br-time').value || '09:00').split(':').map(Number), d = new Date(); d.setHours(hh, mm, 0, 0);
    if (d < new Date()) d.setDate(d.getDate() + 1);
    const p = n => String(n).padStart(2, '0'), local = d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + 'T' + p(hh) + p(mm) + '00';
    const now = new Date(), stamp = now.getUTCFullYear() + p(now.getUTCMonth() + 1) + p(now.getUTCDate()) + 'T' + p(now.getUTCHours()) + p(now.getUTCMinutes()) + p(now.getUTCSeconds()) + 'Z';
    const url = location.href.split('#')[0] + '#breathe';
    const ics = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Unwind//Breathe//EN', 'BEGIN:VEVENT', 'UID:unwind-breathe-' + now.getTime() + '@unwind', 'DTSTAMP:' + stamp, 'DTSTART:' + local, 'DURATION:PT5M', 'RRULE:FREQ=DAILY',
      'SUMMARY:Breathe with Unwind', 'DESCRIPTION:A few calm minutes. Open: ' + url, 'URL:' + url, 'BEGIN:VALARM', 'TRIGGER:PT0M', 'ACTION:DISPLAY', 'DESCRIPTION:Time to breathe', 'END:VALARM', 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
    try {
      const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([ics], { type: 'text/calendar' })); a.download = 'unwind-breathe.ics';
      document.body.appendChild(a); a.click(); a.remove();
      msg.textContent = 'Open the downloaded event and tap Add to save the daily reminder.';
    } catch (e) { msg.textContent = 'Your browser blocked the calendar file here. Try from Safari.'; }
  });

  screens.breathe = {
    show() { paintChips(); },
    hide() { if (running) stop(false); rem.hidden = true; },
    tick(dt) {
      if (!running) return;
      const P = pat().ph, cyc = P.reduce((s, x) => s + x[1], 0), total = st.len * 60;
      t += dt;
      if (t >= total) { stop(true); return; }
      prog.setAttribute('stroke-dashoffset', (295.3 * (1 - t / total)).toFixed(1));
      let c = t % cyc, i = 0; while (c >= P[i][1]) { c -= P[i][1]; i++; }
      const [label, dur, s0, s1] = P[i], s = s0 + (s1 - s0) * ease(c / dur);
      setPhase(i);
      orb.style.transform = 'scale(' + s.toFixed(4) + ')';
      if (ph.textContent !== label) ph.textContent = label;
      const L = String(Math.ceil(dur - c)); if (cnt.textContent !== L) cnt.textContent = L;
    }
  };
})();
