// Holographic HUD renderer: the animated core + the ambient background.
(() => {
  const HUD = window.HUD = { state: 'idle', analyser: null, level: 0, boot: 0 };
  const COL = { idle: [62, 230, 255], listening: [150, 245, 255], thinking: [255, 181, 71], speaking: [62, 230, 255] };
  let col = [...COL.idle];
  const rgba = (c, a) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;
  const freq = new Uint8Array(128);

  // ── background: hex lattice + drifting motes ──
  const bg = document.getElementById('bg'), bx = bg.getContext('2d');
  let motes = [];
  function sizeBg() {
    const d = devicePixelRatio || 1; bg.width = innerWidth * d; bg.height = innerHeight * d; bx.setTransform(d, 0, 0, d, 0, 0);
    motes = Array.from({ length: 70 }, () => ({ x: Math.random() * innerWidth, y: Math.random() * innerHeight, v: .1 + Math.random() * .35, r: Math.random() * 1.6 + .3, a: Math.random() * .5 + .1 }));
  }
  function drawBg(t) {
    const w = innerWidth, h = innerHeight;
    const g = bx.createRadialGradient(w / 2, h * .45, 0, w / 2, h * .45, Math.max(w, h) * .75);
    g.addColorStop(0, '#062033'); g.addColorStop(.55, '#030f1a'); g.addColorStop(1, '#01050a');
    bx.fillStyle = g; bx.fillRect(0, 0, w, h);
    const s = 34, hh = s * Math.sqrt(3) / 2;
    bx.strokeStyle = 'rgba(62,230,255,0.035)'; bx.lineWidth = 1; bx.beginPath();
    for (let y = -hh, row = 0; y < h + hh; y += hh, row++) for (let x = (row % 2) * s * 1.5 - s; x < w + s; x += s * 3) {
      for (let k = 0; k < 6; k++) { const a = Math.PI / 3 * k, px = x + s / 2 * Math.cos(a), py = y + s / 2 * Math.sin(a); k ? bx.lineTo(px, py) : bx.moveTo(px, py); } bx.closePath();
    }
    bx.stroke();
    for (const m of motes) {
      m.y -= m.v; if (m.y < -5) { m.y = h + 5; m.x = Math.random() * w; }
      bx.fillStyle = `rgba(62,230,255,${m.a * (.6 + .4 * Math.sin(t / 900 + m.x))})`; bx.beginPath(); bx.arc(m.x, m.y, m.r, 0, 7); bx.fill();
    }
  }

  // ── core ──
  const cv = document.getElementById('core'), cx = cv.getContext('2d');
  let W = 0, H = 0;
  function sizeCore() { const d = devicePixelRatio || 1, r = cv.getBoundingClientRect(); W = r.width; H = r.height; cv.width = W * d; cv.height = H * d; cx.setTransform(d, 0, 0, d, 0, 0); }
  const arc = (x, y, r, a0, a1) => { cx.beginPath(); cx.arc(x, y, r, a0, a1); cx.stroke(); };
  let spin = 0, ripple = [], lastT = 0, smooth = 0;

  function drawCore(t) {
    const dt = Math.min(50, t - lastT); lastT = t;
    const target = COL[HUD.state] || COL.idle; for (let i = 0; i < 3; i++) col[i] += (target[i] - col[i]) * .06;
    let lvl = 0;
    if (HUD.analyser) { HUD.analyser.getByteFrequencyData(freq); let s = 0; for (let i = 2; i < 60; i++) s += freq[i]; lvl = s / 58 / 255; } else freq.fill(0);
    smooth += (lvl - smooth) * .25; HUD.level = smooth;
    const busy = HUD.state === 'thinking';
    spin += dt * (busy ? .0022 : .0005);
    const boot = Math.min(1, HUD.boot);
    cx.clearRect(0, 0, W, H);
    const X = W / 2, Y = H * .47, R = Math.min(W, H) * .36 * (0.85 + .15 * boot);
    cx.save(); cx.globalAlpha = boot; cx.lineCap = 'butt';

    // faint polar grid
    cx.strokeStyle = rgba(col, .05); cx.lineWidth = 1;
    for (let k = 1; k <= 4; k++) arc(X, Y, R * k * .32, 0, 7);
    for (let a = 0; a < 24; a++) { const an = a * Math.PI / 12; cx.beginPath(); cx.moveTo(X + Math.cos(an) * R * .3, Y + Math.sin(an) * R * .3); cx.lineTo(X + Math.cos(an) * R * 1.32, Y + Math.sin(an) * R * 1.32); cx.stroke(); }

    // outer bearing ring with labels
    cx.save(); cx.translate(X, Y); cx.rotate(spin * .25);
    for (let i = 0; i < 180; i++) {
      const a = i / 180 * Math.PI * 2, long = i % 15 === 0, mid = i % 5 === 0;
      cx.strokeStyle = rgba(col, long ? .8 : mid ? .45 : .2); cx.lineWidth = long ? 2 : 1;
      const r0 = R * 1.18, r1 = r0 + (long ? 12 : mid ? 7 : 4);
      cx.beginPath(); cx.moveTo(Math.cos(a) * r0, Math.sin(a) * r0); cx.lineTo(Math.cos(a) * r1, Math.sin(a) * r1); cx.stroke();
      if (long) { cx.save(); cx.rotate(a + Math.PI / 2); cx.fillStyle = rgba(col, .55); cx.font = '9px "Share Tech Mono", monospace'; cx.textAlign = 'center'; cx.fillText(String(i * 2).padStart(3, '0'), 0, -r1 - 5); cx.restore(); }
    }
    cx.restore();

    // segmented ring (counter-rotating)
    cx.save(); cx.translate(X, Y); cx.rotate(-spin * .7);
    cx.lineWidth = 3; cx.shadowColor = rgba(col, .9); cx.shadowBlur = 10;
    [[0, .9], [1.05, 1.55], [1.7, 2.9], [3.1, 3.4], [3.55, 4.9], [5.05, 6.05]].forEach(([a, b], i) => { cx.strokeStyle = rgba(col, i % 2 ? .55 : .9); arc(0, 0, R * 1.06, a, b); });
    cx.shadowBlur = 0; cx.restore();

    // dashed ring
    cx.save(); cx.translate(X, Y); cx.rotate(spin * 1.3);
    cx.setLineDash([2, 7]); cx.strokeStyle = rgba(col, .5); cx.lineWidth = 6; arc(0, 0, R * .95, 0, 7); cx.setLineDash([]);
    cx.restore();

    // thick tri-arcs (spin fast when thinking)
    cx.save(); cx.translate(X, Y); cx.rotate(spin * (busy ? 3 : 1.8));
    cx.lineWidth = R * .05; cx.shadowColor = rgba(col, 1); cx.shadowBlur = 16;
    for (let k = 0; k < 3; k++) { cx.strokeStyle = rgba(col, .85); arc(0, 0, R * .82, k * 2.094, k * 2.094 + 1.35); }
    cx.shadowBlur = 0; cx.lineWidth = 1; cx.strokeStyle = rgba(col, .35); arc(0, 0, R * .76, 0, 7); arc(0, 0, R * .88, 0, 7);
    cx.restore();

    // orbiting nodes
    for (let k = 0; k < 3; k++) {
      const a = spin * (2 + k) + k * 2.1, r = R * (1.06 + k * .0), px = X + Math.cos(a) * r, py = Y + Math.sin(a) * r;
      cx.fillStyle = rgba(col, 1); cx.shadowColor = rgba(col, 1); cx.shadowBlur = 12; cx.beginPath(); cx.arc(px, py, 3.2, 0, 7); cx.fill(); cx.shadowBlur = 0;
    }

    // audio-reactive radial spectrum
    const bars = 96, base = R * .6;
    cx.save(); cx.translate(X, Y); cx.rotate(-Math.PI / 2);
    for (let i = 0; i < bars; i++) {
      const fi = i < bars / 2 ? i : bars - i;
      const v = HUD.analyser ? freq[3 + fi] / 255 : 0;
      const idle = .035 + .025 * Math.sin(t / 400 + i * .5) * (busy ? 3 : 1);
      const len = R * (idle + v * .3);
      const a = i / bars * Math.PI * 2;
      cx.strokeStyle = rgba(col, .35 + v * .65); cx.lineWidth = 2.2;
      cx.beginPath(); cx.moveTo(Math.cos(a) * base, Math.sin(a) * base); cx.lineTo(Math.cos(a) * (base + len), Math.sin(a) * (base + len)); cx.stroke();
    }
    cx.restore();

    // inner hex lattice core
    const pulse = 1 + Math.sin(t / 700) * .03 + smooth * .5;
    const cr = R * .42 * pulse;
    const glow = cx.createRadialGradient(X, Y, 0, X, Y, cr * 1.6);
    glow.addColorStop(0, rgba([255, 255, 255], .95)); glow.addColorStop(.18, rgba(col, .9)); glow.addColorStop(.45, rgba(col, .28)); glow.addColorStop(1, rgba(col, 0));
    cx.fillStyle = glow; cx.beginPath(); cx.arc(X, Y, cr * 1.6, 0, 7); cx.fill();
    cx.save(); cx.translate(X, Y); cx.rotate(spin * -1.1);
    cx.strokeStyle = rgba([235, 255, 255], .85); cx.lineWidth = 1.6; cx.shadowColor = rgba(col, 1); cx.shadowBlur = 14;
    for (const s of [cr * .78, cr * .5]) { cx.beginPath(); for (let k = 0; k <= 6; k++) { const a = Math.PI / 3 * k; k ? cx.lineTo(Math.cos(a) * s, Math.sin(a) * s) : cx.moveTo(Math.cos(a) * s, Math.sin(a) * s); } cx.stroke(); }
    cx.rotate(Math.PI / 6); cx.lineWidth = 1; cx.strokeStyle = rgba([235, 255, 255], .45);
    for (let k = 0; k < 6; k++) { const a = Math.PI / 3 * k; cx.beginPath(); cx.moveTo(Math.cos(a) * cr * .25, Math.sin(a) * cr * .25); cx.lineTo(Math.cos(a) * cr * .9, Math.sin(a) * cr * .9); cx.stroke(); }
    cx.shadowBlur = 0; cx.restore();

    // listening ripples
    if (HUD.state === 'listening' && t % 900 < dt) ripple.push({ r: R * .45, a: .8 });
    ripple = ripple.filter(p => (p.r += dt * .12, p.a -= dt * .0011) > 0);
    for (const p of ripple) { cx.strokeStyle = rgba(col, p.a); cx.lineWidth = 2; arc(X, Y, p.r, 0, 7); }

    // side readouts
    cx.font = '10px "Share Tech Mono", monospace'; cx.fillStyle = rgba(col, .55); cx.textAlign = 'left';
    const lx = X + R * 1.42, rx = X - R * 1.42;
    if (W > 620) {
      [`SYNC ${(97 + Math.sin(t / 1300) * 2).toFixed(2)}%`, `FREQ ${(432 + smooth * 200).toFixed(1)} HZ`, `AMP  ${(smooth * 100).toFixed(1)}`, `CYCLE ${(t / 1000 | 0) % 10000}`].forEach((s, i) => cx.fillText(s, lx, Y - 24 + i * 15));
      cx.textAlign = 'right';
      [`MODE ${HUD.state.toUpperCase()}`, `LAT  ${HUD.latency || '—'}`, `CORE ${HUD.core || 'AUTO'}`, `LINK SECURE`].forEach((s, i) => cx.fillText(s, rx, Y - 24 + i * 15));
      cx.strokeStyle = rgba(col, .3); cx.lineWidth = 1;
      cx.beginPath(); cx.moveTo(lx - 8, Y - 36); cx.lineTo(X + R * 1.3, Y - 36); cx.lineTo(X + R * 1.22, Y - 20); cx.stroke();
      cx.beginPath(); cx.moveTo(rx + 8, Y - 36); cx.lineTo(X - R * 1.3, Y - 36); cx.lineTo(X - R * 1.22, Y - 20); cx.stroke();
    }
    cx.restore();
  }

  // sparkline helper for CPU history
  HUD.spark = (canvas, data) => {
    const d = devicePixelRatio || 1, w = canvas.clientWidth, h = canvas.clientHeight;
    if (canvas.width !== w * d) { canvas.width = w * d; canvas.height = h * d; }
    const c = canvas.getContext('2d'); c.setTransform(d, 0, 0, d, 0, 0); c.clearRect(0, 0, w, h);
    c.strokeStyle = 'rgba(62,230,255,.12)'; for (let y = 0; y <= h; y += h / 4) { c.beginPath(); c.moveTo(0, y); c.lineTo(w, y); c.stroke(); }
    if (data.length < 2) return;
    const step = w / (data.length - 1);
    c.beginPath(); data.forEach((v, i) => { const x = i * step, y = h - v / 100 * (h - 2) - 1; i ? c.lineTo(x, y) : c.moveTo(x, y); });
    c.strokeStyle = '#3ee6ff'; c.lineWidth = 1.5; c.shadowColor = '#3ee6ff'; c.shadowBlur = 6; c.stroke(); c.shadowBlur = 0;
    c.lineTo(w, h); c.lineTo(0, h); c.closePath(); const g = c.createLinearGradient(0, 0, 0, h); g.addColorStop(0, 'rgba(62,230,255,.25)'); g.addColorStop(1, 'rgba(62,230,255,0)'); c.fillStyle = g; c.fill();
  };

  function frame(t) { drawBg(t); drawCore(t); requestAnimationFrame(frame); }
  addEventListener('resize', () => { sizeBg(); sizeCore(); });
  new ResizeObserver(sizeCore).observe(cv);
  sizeBg(); sizeCore(); requestAnimationFrame(frame);
})();
