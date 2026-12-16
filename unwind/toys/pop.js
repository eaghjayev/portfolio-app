/* Unwind — Pop-it: five shapes, a real two-sided flip, pop race and a daily shape */
(() => {
  'use strict';
  const { $, sfx, tone, haptic, screens, store } = window.UNWIND;
  const star = (() => { let p = ''; for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, r = i % 2 ? 21 : 48; p += (i ? 'L' : 'M') + (50 + Math.cos(a) * r).toFixed(1) + ' ' + (53 + Math.sin(a) * r).toFixed(1); } return p + 'Z'; })();
  const SHAPES = [
    { id: 'classic', name: 'Classic', body: '#FFD6E4', path: 'M12 6H88Q96 6 96 14V86Q96 94 88 94H12Q4 94 4 86V14Q4 6 12 6Z' },
    { id: 'heart', name: 'Heart', body: '#FFC9D6', path: 'M50 94C22 74 2 56 3 32C4 13 20 4 33 5C42 6 47 12 50 19C53 12 58 6 67 5C80 4 96 13 97 32C98 56 78 74 50 94Z' },
    { id: 'star', name: 'Star', body: '#FFE3A8', path: star },
    { id: 'cat', name: 'Cat', body: '#FFE0C2', path: 'M14 34L9 3L35 19Q50 15 65 19L91 3L86 34Q97 50 95 66Q91 95 50 97Q9 95 5 66Q3 50 14 34Z' },
    { id: 'dino', name: 'Dino', body: '#CFF2D9', path: 'M4 66Q2 50 16 48L38 46Q41 30 52 22L58 9Q66 2 80 7Q96 13 95 27Q94 37 81 37L72 39Q75 52 73 60L79 66Q83 73 76 75L68 73L66 94L55 94L55 77L40 77L40 94L29 94L29 75Q14 77 4 66Z' }
  ];
  const COLORS = ['#F06A97', '#FF8A5C', '#FFC145', '#4FC3A1', '#4FA8F0', '#8C7CF8', '#C86BE0', '#F06A97'];
  const day = new Date(), key = day.getFullYear() * 10000 + (day.getMonth() + 1) * 100 + day.getDate();
  const daily = SHAPES[(key * 2654435761 >>> 0) % SHAPES.length].id;
  const stage = $('#pop-stage'), tray = $('#pop-tray'), countEl = $('#pop-count'), hint = $('#pop-hint'), raceBtn = $('#pop-race'), flipBtn = $('#pop-flip');
  let shape = store.get('pop-shape', daily), bubbles = [], btns = [], side = 0, race = null, turning = false, size = 300;
  const bests = store.get('pop-bests', {});
  let total = store.get('stats', {}).pops || 0;

  /* shape picker */
  const chips = $('#pop-shapes');
  SHAPES.forEach(s => {
    const b = document.createElement('button'); b.className = 'chip'; b.dataset.id = s.id;
    b.innerHTML = (s.id === daily ? '<svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2l3 7 7 .6-5.3 4.7 1.6 7.2L12 17.8 5.7 21.5l1.6-7.2L2 9.6 9 9z"/></svg>' : '') + s.name + (s.id === daily ? ' · today' : '');
    b.addEventListener('click', () => { if (race) return; shape = s.id; store.set('pop-shape', shape); build(); sfx.click(); haptic(); });
    chips.appendChild(b);
  });

  /* lay bubbles inside the shape */
  const probe = document.createElement('canvas').getContext('2d');
  function layout() {
    const S = SHAPES.find(s => s.id === shape) || SHAPES[0], P = new Path2D(S.path);
    const cols = 7, rows = 8, r = 5.6, list = [];
    for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
      const x = 8 + i * 14, y = 9 + j * 11.8, k = r * 1.05, q = k * 0.72;
      const ok = [[0, 0], [k, 0], [-k, 0], [0, k], [0, -k], [q, q], [-q, q], [q, -q], [-q, -q]].every(([dx, dy]) => probe.isPointInPath(P, x + dx, y + dy));
      if (ok) list.push({ x, y, row: j });
    }
    return { S, list };
  }
  function build() {
    const { S, list } = layout();
    chips.querySelectorAll('.chip').forEach(c => c.setAttribute('aria-pressed', c.dataset.id === shape));
    tray.innerHTML = `<svg viewBox="0 0 100 100" aria-hidden="true"><path d="${S.path}" fill="${S.body}" stroke="rgba(0,0,0,.08)" stroke-width="1.2" stroke-linejoin="round"/><path d="${S.path}" fill="none" stroke="rgba(255,255,255,.7)" stroke-width="0.8" transform="translate(-.6 -.6)"/></svg>`;
    bubbles = list.map(b => ({ ...b, popped: false })); btns = [];
    bubbles.forEach((b, i) => {
      const el = document.createElement('button'); el.className = 'pb'; el.style.setProperty('--c', COLORS[b.row % COLORS.length]);
      el.setAttribute('aria-label', 'Bubble ' + (i + 1));
      el.addEventListener('pointerdown', e => { e.preventDefault(); press(i); });
      tray.appendChild(el); btns.push(el);
    });
    side = 0; tray.style.transform = ''; resize(); update();
  }
  function place() {
    tray.style.width = tray.style.height = size + 'px';
    const k = size / 100, d = 11.4 * k;
    bubbles.forEach((b, i) => { const el = btns[i], x = side ? 100 - b.x : b.x; el.style.width = el.style.height = d + 'px'; el.style.left = (x * k - d / 2) + 'px'; el.style.top = (b.y * k - d / 2) + 'px'; el.classList.toggle('p', b.popped); });
    tray.querySelector('svg').style.transform = side ? 'scaleX(-1)' : '';
    tray.querySelector('svg path').setAttribute('fill-opacity', side ? 0.85 : 1);
  }
  function resize() {
    const r = stage.getBoundingClientRect(); if (!r.width) return;
    size = Math.floor(Math.max(200, Math.min(r.width - 28, r.height - 12, 420)));
    place();
  }
  function press(i) {
    if (turning || bubbles[i].popped || (race && !race.go)) return;
    bubbles[i].popped = true; btns[i].classList.add('p');
    sfx.pop(1 + (bubbles[i].row % 8) * 0.07); haptic();
    total++; const st = store.get('stats', {}); st.pops = total; store.set('stats', st);
    update();
  }
  function update() {
    const left = bubbles.filter(b => !b.popped).length;
    if (race && race.go) {
      if (!left) finishRace();
      return;
    }
    countEl.textContent = bubbles.length - left;
    countEl.insertAdjacentHTML('beforeend', '<small style="font-size:22px;opacity:.6"> / ' + bubbles.length + '</small>');
    hint.textContent = !left ? 'All popped. Flip it over!' : left === bubbles.length ? 'Tap a bubble to pop it · ' + total + ' popped all time' : 'Keep going, slowly.';
  }
  function flip(cb) {
    if (turning) return;
    turning = true; tray.classList.add('turn'); haptic(true); sfx.boing(0.3);
    setTimeout(() => {
      side ^= 1; bubbles.forEach(b => { b.popped = !b.popped; }); place();
      tray.classList.remove('turn');
      setTimeout(() => { turning = false; update(); if (cb) cb(); }, 280);
    }, 280);
  }
  flipBtn.addEventListener('click', () => { if (!race) flip(); });

  /* pop race */
  function startRace() {
    if (race) { race = null; raceBtn.textContent = 'Pop race'; flipBtn.disabled = false; update(); return; }
    bubbles.forEach(b => b.popped = false); place();
    race = { go: false }; raceBtn.textContent = 'Stop race'; flipBtn.disabled = true;
    let n = 3;
    const tick = () => {
      if (!race) return;
      if (n > 0) { countEl.textContent = n; hint.textContent = 'Get ready…'; tone('sine', 660, null, 0.12, 0.2); haptic(); n--; setTimeout(tick, 700); }
      else { race.go = true; race.t0 = performance.now(); hint.textContent = 'Pop them all!'; tone('sine', 990, null, 0.2, 0.25); haptic(true); }
    };
    tick();
  }
  function finishRace() {
    const t = (performance.now() - race.t0) / 1000, prev = bests[shape];
    race = null; raceBtn.textContent = 'Race again'; flipBtn.disabled = false;
    countEl.textContent = t.toFixed(2) + 's';
    if (!prev || t < prev) { bests[shape] = +t.toFixed(2); store.set('pop-bests', bests); hint.textContent = prev ? 'New best! Old best: ' + prev.toFixed(2) + 's' : 'First record set!'; [523, 659, 784].forEach((f, i) => tone('sine', f, null, 0.3, 0.16, i * 0.1)); }
    else hint.textContent = 'Best: ' + prev.toFixed(2) + 's. Try again!';
    haptic(true);
  }
  raceBtn.addEventListener('click', startRace);

  /* best times */
  const sheet = $('#pop-sheet');
  $('#pop-best').addEventListener('click', () => {
    $('#pop-bests').innerHTML = SHAPES.map(s => '<li>' + s.name + ': ' + (bests[s.id] ? bests[s.id].toFixed(2) + ' s' : '—') + '</li>').join('');
    sheet.hidden = false;
  });
  $('#pop-sheet-x').addEventListener('click', () => { sheet.hidden = true; });

  screens.pop = {
    show() { if (!bubbles.length) build(); else resize(); },
    hide() { if (race) { race = null; raceBtn.textContent = 'Pop race'; flipBtn.disabled = false; } sheet.hidden = true; },
    layout: resize,
    tick() { if (race && race.go) countEl.textContent = ((performance.now() - race.t0) / 1000).toFixed(1) + 's'; }
  };
})();
