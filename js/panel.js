// Holographic canvas panels: flat 3D surfaces whose contents are drawn with the 2D canvas API.
import * as THREE from 'three';

export const CYAN = '#3ee6ff', CYAN2 = '#9ff6ff', AMBER = '#ffb547', RED = '#ff5d6c', DIM = 'rgba(62,230,255,.25)';
export const FONT = '"Rajdhani","Segoe UI",system-ui,sans-serif', HUDFONT = '"Orbitron","Segoe UI",system-ui,sans-serif';

export function makePanel(widthM, heightM, px = 1024) {
  const canvas = document.createElement('canvas');
  canvas.width = px; canvas.height = Math.round(px * heightM / widthM);
  const ctx = canvas.getContext('2d');
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
  const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(widthM, heightM), mat);
  mesh.renderOrder = 10;
  mesh.userData.panel = { canvas, ctx, tex, W: canvas.width, H: canvas.height };
  mesh.draw = fn => { const p = mesh.userData.panel; p.ctx.clearRect(0, 0, p.W, p.H); fn(p.ctx, p.W, p.H); p.tex.needsUpdate = true; };
  return mesh;
}

// Chamfered holo frame used by every panel.
export function frame(ctx, x, y, w, h, { fill = 'rgba(4,22,36,.72)', stroke = CYAN, cut = 28, glow = 18, lw = 4 } = {}) {
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(x + cut, y); ctx.lineTo(x + w, y); ctx.lineTo(x + w, y + h - cut); ctx.lineTo(x + w - cut, y + h); ctx.lineTo(x, y + h); ctx.lineTo(x, y + cut); ctx.closePath();
  ctx.fillStyle = fill; ctx.fill();
  ctx.shadowColor = stroke; ctx.shadowBlur = glow; ctx.strokeStyle = stroke; ctx.lineWidth = lw; ctx.stroke();
  ctx.shadowBlur = 0; ctx.fillStyle = stroke; ctx.fillRect(x + cut + 6, y - 3, Math.min(160, w * .3), 6);
  ctx.restore();
}

export function wrapText(ctx, text, x, y, maxW, lineH, maxLines = 99) {
  const words = String(text).split(/\s+/); let line = '', n = 0;
  for (let i = 0; i < words.length; i++) {
    const test = line ? line + ' ' + words[i] : words[i];
    if (ctx.measureText(test).width > maxW && line) {
      if (++n >= maxLines) { ctx.fillText(line.replace(/\s*\S*$/, '') + ' …', x, y); return y + lineH; }
      ctx.fillText(line, x, y); y += lineH; line = words[i];
    } else line = test;
  }
  if (line) { ctx.fillText(line, x, y); y += lineH; }
  return y;
}

// Soft round glow sprite texture (for particles, paint and halos).
let glowTex;
export function glowTexture() {
  if (glowTex) return glowTex;
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d'), r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(.2, 'rgba(255,255,255,.85)'); r.addColorStop(.5, 'rgba(255,255,255,.25)'); r.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = r; g.fillRect(0, 0, 128, 128);
  glowTex = new THREE.CanvasTexture(c); glowTex.colorSpace = THREE.SRGBColorSpace;
  return glowTex;
}
