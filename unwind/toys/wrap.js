/* Unwind — Bubble wrap: an endless roll with rare golden bubbles, big or small */
(() => {
  'use strict';
  const { $, sfx, tone, haptic, screens, store } = window.UNWIND;
  const scroller = $('#wrap-scroll'), sheet = $('#wrap-sheet'), nEl = $('#wrap-n'), gEl = $('#wrap-g');
  const st = store.get('wrap', { popped: 0, golden: 0, big: true });
  let rows = 0, cols = 5, b = 54, key = '';
  const paint = () => { nEl.textContent = st.popped; gEl.textContent = st.golden; };
  const save = () => store.set('wrap', st);

  function addRows(n) {
    const frag = document.createDocumentFragment();
    for (let r = 0; r < n; r++, rows++) {
      const row = document.createElement('div'); row.className = 'wr' + (rows % 2 ? ' o' : '');
      for (let c = 0; c < cols; c++) {
        const el = document.createElement('button'); el.className = 'wb';
        if (Math.random() < 1 / 45) { el.classList.add('gold'); el.setAttribute('aria-label', 'Golden bubble'); }
        else el.setAttribute('aria-label', 'Bubble');
        row.appendChild(el);
      }
      frag.appendChild(row);
    }
    sheet.appendChild(frag);
    // keep the roll light: drop old rows far above the view
    while (sheet.children.length > 220) { const h = sheet.firstElementChild.getBoundingClientRect().height + 7; sheet.firstElementChild.remove(); scroller.scrollTop -= h; }
  }
  function build(force) {
    const w = scroller.clientWidth - 20; if (!w) return;
    cols = st.big ? 5 : 8;
    b = Math.floor(Math.min(st.big ? 60 : 38, (w - 7 * (cols - 1)) / (cols + 0.6)));
    const k = cols + 'x' + b;
    if (!force && k === key) return;
    key = k; sheet.style.setProperty('--wb', b + 'px'); sheet.innerHTML = ''; rows = 0; scroller.scrollTop = 0;
    addRows(Math.ceil(scroller.clientHeight / (b + 7)) + 12);
  }
  function burst(el) {
    for (let i = 0; i < 10; i++) {
      const s = document.createElement('i'); s.className = 'spark'; const a = Math.random() * 6.28, d = 30 + Math.random() * 30;
      s.style.setProperty('--dx', Math.cos(a) * d + 'px'); s.style.setProperty('--dy', Math.sin(a) * d + 'px'); el.appendChild(s);
      setTimeout(() => s.remove(), 650);
    }
  }
  sheet.addEventListener('pointerdown', e => {
    const el = e.target.closest('.wb'); if (!el || el.classList.contains('p')) return;
    el.classList.add('p'); el.setAttribute('aria-pressed', 'true'); st.popped++;
    if (el.classList.contains('gold')) { st.golden++; burst(el); [988, 1319, 1568].forEach((f, i) => tone('sine', f, null, 0.25, 0.14, i * 0.06)); haptic(true); }
    else { sfx.snap(); haptic(); }
    paint(); if (st.popped % 10 === 0) save();
  });
  scroller.addEventListener('scroll', () => { if (scroller.scrollTop + scroller.clientHeight > scroller.scrollHeight - 400) addRows(10); }, { passive: true });
  const setSize = big => { st.big = big; save(); $('#wrap-big').setAttribute('aria-pressed', big); $('#wrap-small').setAttribute('aria-pressed', !big); build(true); sfx.click(); haptic(); };
  $('#wrap-big').addEventListener('click', () => setSize(true));
  $('#wrap-small').addEventListener('click', () => setSize(false));
  $('#wrap-new').addEventListener('click', () => { build(true); sfx.squish(0.3); haptic(true); });

  screens.wrap = {
    show() { $('#wrap-big').setAttribute('aria-pressed', st.big); $('#wrap-small').setAttribute('aria-pressed', !st.big); paint(); build(false); },
    hide() { save(); },
    layout() { build(false); }
  };
})();
