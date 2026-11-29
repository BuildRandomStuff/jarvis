// ════════════════════════════════════════════════════════════════════
//  J.A.R.V.I.S. XR — mixed-reality assistant for passthrough headsets
// ════════════════════════════════════════════════════════════════════
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { XRControllerModelFactory } from 'three/addons/webxr/XRControllerModelFactory.js';
import { XRHandModelFactory } from 'three/addons/webxr/XRHandModelFactory.js';
import { makePanel, frame, wrapText, CYAN, CYAN2, AMBER, RED, FONT, HUDFONT } from './panel.js';
import * as OBJ from './objects.js';
import { think, weather } from './brain.js';

const $ = s => document.querySelector(s);
const settings = (() => { try { return { address: 'sir', ...JSON.parse(localStorage.getItem('jxr') || '{}') }; } catch (_) { return { address: 'sir' }; } })();

// ─── renderer / scene ─────────────────────────────────────────────
const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, stencil: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2)); renderer.setSize(innerWidth, innerHeight);
renderer.xr.enabled = true; renderer.xr.setReferenceSpaceType('local-floor');
document.body.prepend(renderer.domElement);

const scene = new THREE.Scene();
const DESK_BG = new THREE.Color('#030b14');
scene.background = DESK_BG;
const camera = new THREE.PerspectiveCamera(70, innerWidth / innerHeight, .02, 100);
camera.position.set(0, 1.6, 1.2);
scene.add(new THREE.HemisphereLight('#bff4ff', '#203040', 1.4));
const sun = new THREE.DirectionalLight('#ffffff', 1.6); sun.position.set(2, 4, 1); scene.add(sun);

const controls = new OrbitControls(camera, renderer.domElement);
controls.target.set(0, 1.1, -.6); controls.enableDamping = true;
controls.mouseButtons = { LEFT: null, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.ROTATE };
controls.update();

// desktop-only "room" so the preview isn't empty
const deskRoom = new THREE.Group(); scene.add(deskRoom);
deskRoom.add(new THREE.Mesh(new THREE.PlaneGeometry(12, 12).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: '#0b1826', roughness: 1 })));
const wallM = new THREE.MeshStandardMaterial({ color: '#0d1d2c', roughness: 1 });
const wall = new THREE.Mesh(new THREE.PlaneGeometry(12, 4), wallM); wall.position.set(0, 2, -3); deskRoom.add(wall);
const table = new THREE.Mesh(new THREE.BoxGeometry(1.2, .05, .6), new THREE.MeshStandardMaterial({ color: '#1a2a3a' })); table.position.set(-1.2, .72, -1.6); deskRoom.add(table);
const deskSurfaces = [deskRoom.children[0], wall, table];

// ─── world objects ────────────────────────────────────────────────
const placedRoot = new THREE.Group(); scene.add(placedRoot);
const orb = OBJ.createOrb(); orb.position.set(.35, 1.45, .2); scene.add(orb);
const reticle = OBJ.createReticle(); scene.add(reticle);
const grid = OBJ.createFloorGrid(); scene.add(grid);
const painter = new OBJ.Painter(placedRoot);
const fx = [];
let tool = 'portal';
let mode = 'idle'; // assistant state: idle | thinking | listening | speaking

// ─── audio: tiny synth for UI sounds ─────────────────────────────
const AC = window.AudioContext || window.webkitAudioContext; let ac = null;
const audio = () => (ac ||= new AC());
function tone(f0, f1, dur, type = 'sine', vol = .15, delay = 0) {
  const a = audio(), t = a.currentTime + delay, o = a.createOscillator(), g = a.createGain();
  o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + .01); g.gain.exponentialRampToValueAtTime(.0001, t + dur);
  o.connect(g).connect(a.destination); o.start(t); o.stop(t + dur + .05);
}
const sounds = {
  click: () => tone(1400, 900, .06, 'triangle', .08),
  place: () => { tone(220, 880, .25, 'sine', .12); tone(660, 1320, .18, 'triangle', .05, .05); },
  portal: () => { tone(60, 240, 1.2, 'sawtooth', .05); tone(400, 1600, .9, 'sine', .06, .1); },
  erase: () => tone(900, 120, .22, 'square', .05),
  bounce: v => tone(300 + Math.random() * 200, 120, .09, 'sine', .08 * v),
  chime: () => [880, 1318, 1760].forEach((f, i) => tone(f, f, .6, 'sine', .12, i * .15)),
  wake: () => { tone(500, 1000, .12, 'sine', .08); tone(1000, 1500, .12, 'sine', .06, .1); }
};

// ─── voice out (British male where available) ─────────────────────
let speakLevel = 0, speaking = false;
function pickVoice() {
  const vs = speechSynthesis.getVoices();
  return vs.find(v => /en-GB/i.test(v.lang) && /ryan|thomas|george|daniel|oliver|arthur|male/i.test(v.name)) || vs.find(v => /en-GB/i.test(v.lang) && !/female|hazel|susan|libby|sonia|kate|serena|martha/i.test(v.name)) || vs.find(v => /en-GB/i.test(v.lang)) || vs.find(v => /^en/i.test(v.lang));
}
function speak(text) {
  if (!('speechSynthesis' in window)) return;
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text.slice(0, 400)); u.voice = pickVoice() || null; u.lang = 'en-GB'; u.rate = 1; u.pitch = .85;
  u.onstart = () => { speaking = true; mode = 'speaking'; }; u.onend = u.onerror = () => { speaking = false; if (mode === 'speaking') mode = 'idle'; };
  u.onboundary = () => { speakLevel = .7 + Math.random() * .3; };
  speechSynthesis.speak(u);
}
if ('speechSynthesis' in window) speechSynthesis.onvoiceschanged = () => {};

// ─── answer bubble (floats above the orb) ─────────────────────────
const bubble = makePanel(.56, .2, 1024); bubble.visible = false; scene.add(bubble);
let bubbleUntil = 0;
function showBubble(who, text, color = CYAN) {
  bubble.draw((c, W, H) => {
    OBJ && frame(c, 6, 6, W - 12, H - 12, { stroke: color, fill: 'rgba(3,18,30,.82)' });
    c.fillStyle = color; c.font = `600 26px ${HUDFONT}`; c.fillText(who, 36, 52);
    c.fillStyle = '#eafcff'; c.font = `500 36px ${FONT}`; wrapText(c, text, 36, 100, W - 72, 40, 6);
  });
  bubble.visible = true; bubble.scale.setScalar(.001); bubbleUntil = performance.now() + 5000 + text.length * 55;
}

// ─── menu (holographic tool palette that floats by your waist) ────
const BTN = [
  ['portal', '◎ PORTAL', 'place'], ['fish', '≋ HOLO FISH', 'place'], ['clock', '◷ CLOCK', 'place'], ['weather', '☁ WEATHER', 'place'],
  ['paint', '✎ LIGHT PAINT', 'tool'], ['balls', '● NEON ORBS', 'tool'], ['timer', '⧗ TIMER 5M', 'place'], ['fact', '✦ RANDOM FACT', 'ask'],
  ['talk', '◉ TALK TO JARVIS', 'talk'], ['joke', '☺ JOKE', 'ask'], ['scan', '⌖ SCAN ROOM', 'ask'], ['erase', '✕ ERASER', 'tool'],
  ['grid', '▦ FLOOR GRID', 'ask'], ['clear', '⟲ CLEAR ALL', 'ask']
];
const MW = .52, MH = .4, menu = makePanel(MW, MH, 1100); scene.add(menu);
const MP = menu.userData.panel, COLS = 4, PAD = 34, TOP = 104, BH = 118, BG = 14;
const rects = BTN.map((b, i) => { const col = i % COLS, row = Math.floor(i / COLS), bw = (MP.W - PAD * 2 - BG * (COLS - 1)) / COLS; return { id: b[0], label: b[1], kind: b[2], x: PAD + col * (bw + BG), y: TOP + row * (BH + BG), w: bw, h: BH }; });
let hoverBtn = null, statusText = 'POINT AT A SURFACE · PULL TRIGGER TO PLACE';
function drawMenu() {
  menu.draw((c, W, H) => {
    frame(c, 6, 6, W - 12, H - 12, { fill: 'rgba(2,14,24,.86)' });
    c.fillStyle = CYAN; c.font = `800 34px ${HUDFONT}`; c.fillText('J.A.R.V.I.S.', PAD, 66);
    c.font = `500 22px ${HUDFONT}`; c.fillStyle = 'rgba(160,240,255,.7)'; c.fillText('REALITY LAYERS', PAD + 270, 64);
    c.textAlign = 'right'; c.fillStyle = mode === 'listening' ? RED : mode === 'thinking' ? AMBER : CYAN2; c.fillText(`● ${mode.toUpperCase()}`, W - PAD, 64); c.textAlign = 'left';
    for (const r of rects) {
      const active = r.id === tool, hov = hoverBtn === r.id, talkOn = r.id === 'talk' && mode === 'listening';
      c.save(); c.beginPath(); c.moveTo(r.x + 14, r.y); c.lineTo(r.x + r.w, r.y); c.lineTo(r.x + r.w, r.y + r.h - 14); c.lineTo(r.x + r.w - 14, r.y + r.h); c.lineTo(r.x, r.y + r.h); c.lineTo(r.x, r.y + 14); c.closePath();
      c.fillStyle = talkOn ? 'rgba(255,93,108,.35)' : active ? 'rgba(62,230,255,.32)' : hov ? 'rgba(62,230,255,.18)' : 'rgba(62,230,255,.06)'; c.fill();
      c.strokeStyle = talkOn ? RED : active || hov ? CYAN : 'rgba(62,230,255,.35)'; c.lineWidth = active ? 4 : 2; if (active || hov) { c.shadowColor = CYAN; c.shadowBlur = 14; } c.stroke(); c.restore();
      c.fillStyle = active || hov ? '#ffffff' : CYAN2; c.font = `600 ${r.label.length > 13 ? 23 : 26}px ${HUDFONT}`; c.textAlign = 'center'; c.fillText(r.label, r.x + r.w / 2, r.y + r.h / 2 + 9); c.textAlign = 'left';
    }
    c.fillStyle = 'rgba(160,240,255,.75)'; c.font = `500 26px ${FONT}`; c.fillText(statusText.slice(0, 80), PAD, H - 34);
  });
}
function menuHit(uv) { const x = uv.x * MP.W, y = (1 - uv.y) * MP.H; return rects.find(r => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) || null; }
function setStatus(s) { statusText = s; drawMenu(); }

// ─── pointers: XR controllers / hands, or the mouse on desktop ───
const raycaster = new THREE.Raycaster();
const pointers = [];
const tmpM = new THREE.Matrix4(), tmpV = new THREE.Vector3(), tmpQ = new THREE.Quaternion();
const floorPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);

function makePointer(obj, isXR) {
  const p = { obj, isXR, selecting: false, squeezing: false, hit: null, hitNormal: new THREE.Vector3(0, 1, 0), hitSource: null, inputSource: null, hist: [], grabbed: null, btnPrev: [] };
  if (isXR) {
    const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(0, 0, -1)]), new THREE.LineBasicMaterial({ color: CYAN, transparent: true, opacity: .7, blending: THREE.AdditiveBlending }));
    line.scale.z = 2; line.name = 'ray'; obj.add(line); p.line = line;
    obj.addEventListener('connected', e => { p.inputSource = e.data; requestHitSource(p); line.visible = e.data.targetRayMode !== 'gaze'; });
    obj.addEventListener('disconnected', () => { p.inputSource = null; p.hitSource?.cancel?.(); p.hitSource = null; });
    obj.addEventListener('selectstart', () => onSelectStart(p)); obj.addEventListener('selectend', () => onSelectEnd(p));
    obj.addEventListener('squeezestart', () => onSqueezeStart(p)); obj.addEventListener('squeezeend', () => onSqueezeEnd(p));
  }
  pointers.push(p); return p;
}
function rayOf(p) {
  if (p.isXR) { tmpM.identity().extractRotation(p.obj.matrixWorld); raycaster.ray.origin.setFromMatrixPosition(p.obj.matrixWorld); raycaster.ray.direction.set(0, 0, -1).applyMatrix4(tmpM); }
  else raycaster.setFromCamera(mouse, camera);
  return raycaster;
}
const tipOf = p => rayOf(p).ray.at(p.isXR ? .06 : .9, new THREE.Vector3());

let xrSession = null, refSpace = null;
async function requestHitSource(p) {
  if (!xrSession || !p.inputSource || !xrSession.requestHitTestSource) return;
  try { p.hitSource = await xrSession.requestHitTestSource({ space: p.inputSource.targetRaySpace }); } catch (_) { p.hitSource = null; }
}

for (let i = 0; i < 2; i++) {
  const c = renderer.xr.getController(i); scene.add(c); makePointer(c, true);
  const grip = renderer.xr.getControllerGrip(i); grip.add(new XRControllerModelFactory().createControllerModel(grip)); scene.add(grip);
  const hand = renderer.xr.getHand(i); hand.add(new XRHandModelFactory().createHandModel(hand, 'mesh')); scene.add(hand);
}
const mouse = new THREE.Vector2(); const mousePtr = makePointer(new THREE.Object3D(), false); scene.add(mousePtr.obj);

// ─── interactions ────────────────────────────────────────────────
function rootOf(o) { while (o && o.parent !== placedRoot) o = o.parent; return o; }
function pickPlaced(p) { const hits = rayOf(p).intersectObjects(placedRoot.children, true).filter(h => h.object.visible && rootOf(h.object)); return hits.length ? rootOf(hits[0].object) : null; }
function onSelectStart(p) {
  audio(); p.selecting = true;
  // menu first
  const mh = rayOf(p).intersectObject(menu, false)[0];
  if (mh) { const b = menuHit(mh.uv); if (b) { sounds.click(); press(b); } p.menuPress = true; return; }
  p.menuPress = false;
  if (tool === 'paint') { painter.begin(); return; }
  if (tool === 'erase') { const o = pickPlaced(p); if (o) removeObj(o); return; }
  if (tool === 'balls') return; // thrown on release
  if (p.hit) place(tool, p.hit.clone(), p.hitNormal.clone());
}
function onSelectEnd(p) {
  p.selecting = false;
  if (p.menuPress) { p.menuPress = false; return; }
  if (tool === 'paint') painter.end();
  if (tool === 'balls') {
    const r = rayOf(p).ray, v = velocityOf(p).multiplyScalar(1.3).add(r.direction.clone().multiplyScalar(p.isXR ? 1.2 : 4.5));
    if (!p.isXR) v.y += 1.5;
    const b = OBJ.createBall(tipOf(p), v); placedRoot.add(b); sounds.click();
  }
}
function onSqueezeStart(p) { const o = pickPlaced(p); if (o) { p.grabbed = o; p.obj.attach(o); sounds.click(); } }
function onSqueezeEnd(p) { if (p.grabbed) { placedRoot.attach(p.grabbed); p.grabbed = null; } }
function velocityOf(p) { const h = p.hist; if (h.length < 2) return new THREE.Vector3(); const a = h[0], b = h[h.length - 1], dt = (b.t - a.t) / 1000 || 1; return b.p.clone().sub(a.p).divideScalar(dt); }

function press(b) {
  if (b.kind === 'place') { tool = b.id; setStatus(b.id === 'timer' ? 'POINT AT A SURFACE · TRIGGER TO START A 5-MINUTE TIMER' : `POINT AT A SURFACE · TRIGGER TO PLACE ${b.label.slice(2)}`); }
  else if (b.kind === 'tool') { tool = b.id; setStatus({ paint: 'HOLD TRIGGER AND DRAW IN THE AIR', balls: 'SWING AND RELEASE TRIGGER TO THROW', erase: 'POINT AT A HOLOGRAM · TRIGGER TO DELETE' }[b.id]); }
  else if (b.kind === 'talk') listen();
  else ask({ fact: 'tell me a random fact', joke: 'tell me a joke', scan: 'scan the room', grid: 'toggle the grid', clear: 'clear everything' }[b.id], { silentUser: true });
  drawMenu();
}

function faceYaw(o, from) { const c = camera.getWorldPosition(tmpV); o.lookAt(c.x, from.y, c.z); }
function place(kind, pos, normal = new THREE.Vector3(0, 1, 0), extra) {
  let o;
  const wallHit = Math.abs(normal.y) < .5;
  switch (kind) {
    case 'portal': o = OBJ.createPortal(); sounds.portal(); break;
    case 'fish': o = OBJ.createFishTank(); break;
    case 'clock': o = OBJ.createClock(); break;
    case 'weather': o = OBJ.createCard('ATMOSPHERICS', 'Contacting weather satellites…'); weather().then(w => { const nw = OBJ.createWeather(w); nw.position.copy(o.position); nw.quaternion.copy(o.quaternion); placedRoot.add(nw); removeObj(o, true); }).catch(e => o.userData.setContent('ATMOSPHERICS', 'No signal: ' + e.message)); break;
    case 'timer': { const s = extra?.seconds || 300, label = extra?.label || `${s / 60 | 0} minute timer`; o = OBJ.createTimer(s, label, g => { sounds.chime(); const msg = /timer$/.test(label) ? `${cap(settings.address)}, your ${label} is complete.` : `${cap(settings.address)}, a reminder: ${label}.`; showBubble('JARVIS', msg, AMBER); speak(msg); setTimeout(() => removeObj(g), 9000); }); break; }
    case 'card': o = OBJ.createCard(extra.title, extra.body, { accent: CYAN2 }); break;
    default: return null;
  }
  o.position.copy(pos);
  if (kind === 'portal' && wallHit) { o.children[0].position.y = 0; o.lookAt(pos.clone().add(normal)); o.position.addScaledVector(normal, .01); }
  else faceYaw(o, pos);
  placedRoot.add(o); sounds.place?.();
  const burst = OBJ.createBurst(pos); if (wallHit) burst.lookAt(pos.clone().add(normal)), burst.rotateX(Math.PI / 2); scene.add(burst); fx.push(burst);
  return o;
}
function removeObj(o, quiet) {
  if (!quiet) { sounds.erase(); const b = OBJ.createBurst(o.getWorldPosition(new THREE.Vector3()), RED); scene.add(b); fx.push(b); }
  o.parent?.remove(o);
  o.traverse(n => { n.geometry?.dispose?.(); if (n.material) [].concat(n.material).forEach(m => { m.map?.dispose?.(); m.dispose?.(); }); });
}
const cap = s => s.charAt(0).toUpperCase() + s.slice(1);

// A sensible spot in front of you (used for voice commands)
let spawnN = 0;
const SPREAD = [0, -.5, .5, -1, 1, -.25, .25];
function spotAhead(dist, onFloor) {
  const cam = camera.getWorldPosition(new THREE.Vector3()), dir = camera.getWorldDirection(new THREE.Vector3()); dir.y = 0; dir.normalize();
  dir.applyAxisAngle(new THREE.Vector3(0, 1, 0), SPREAD[spawnN++ % SPREAD.length]); // fan out so holograms don't stack
  const live = pointers.find(p => p.hit && p.isXR);
  if (live && onFloor && spawnN === 1) return { pos: live.hit.clone(), normal: live.hitNormal.clone() };
  const p = cam.clone().addScaledVector(dir, dist); p.y = onFloor ? 0 : Math.max(.6, cam.y - .55);
  return { pos: p, normal: new THREE.Vector3(0, 1, 0) };
}

// ─── assistant ───────────────────────────────────────────────────
async function ask(text, { silentUser } = {}) {
  if (!text?.trim()) return;
  if (!silentUser) showBubble('YOU', text, AMBER);
  addLog('you', text);
  mode = 'thinking'; drawMenu();
  let r;
  try { r = await think(text, { address: settings.address }); } catch (e) { r = { text: `Something went wrong: ${e.message}` }; }
  mode = 'idle';
  for (const a of r.act || []) {
    if (a.do === 'spawn') {
      if (a.what === 'balls') { for (let i = 0; i < 6; i++) { const s = spotAhead(1.2, false).pos; s.y += .8 + Math.random() * .5; s.x += (Math.random() - .5) * .6; placedRoot.add(OBJ.createBall(s, new THREE.Vector3((Math.random() - .5) * 2, Math.random() * 2, (Math.random() - .5) * 2))); } }
      else { const s = spotAhead(a.what === 'portal' ? 2 : 1.4, a.what === 'portal' || a.what === 'fish'); place(a.what, s.pos, s.normal); }
    }
    if (a.do === 'timer') { const s = spotAhead(1, false); place('timer', s.pos, s.normal, a); }
    if (a.do === 'weather') { const s = spotAhead(1.1, false); const o = OBJ.createWeather(a.data); o.position.copy(s.pos); faceYaw(o, s.pos); placedRoot.add(o); sounds.place(); }
    if (a.do === 'card') { const s = spotAhead(1.1, false); place('card', s.pos, s.normal, a); }
    if (a.do === 'tool') { tool = a.tool; }
    if (a.do === 'clear') { [...placedRoot.children].forEach(o => removeObj(o, true)); sounds.erase(); }
    if (a.do === 'scan') { grid.userData.scan(camera.getWorldPosition(new THREE.Vector3())); tone(200, 800, 1.6, 'sine', .05); }
    if (a.do === 'grid') grid.userData.toggle();
  }
  showBubble('JARVIS', r.text); addLog('jarvis', r.text); speak(r.text); drawMenu();
}

// voice in (Web Speech API where the browser supports it)
const SR = window.SpeechRecognition || window.webkitSpeechRecognition; let rec = null;
function listen() {
  audio();
  if (!SR) { const msg = "This browser doesn't support voice input, so use the menu buttons — or open this page on a desktop browser to type to me."; showBubble('JARVIS', msg); speak("Voice input isn't available in this browser. The menu has you covered."); $('#chatInput')?.focus(); return; }
  if (rec) { rec.stop(); return; }
  speechSynthesis?.cancel(); sounds.wake();
  rec = new SR(); rec.lang = 'en-GB'; rec.interimResults = true; rec.maxAlternatives = 1;
  mode = 'listening'; drawMenu(); showBubble('LISTENING', '…', RED);
  let final = '';
  rec.onresult = e => { let s = ''; for (const r of e.results) s += r[0].transcript; final = s; showBubble('LISTENING', s, RED); };
  rec.onerror = e => { showBubble('JARVIS', `Microphone: ${e.error}`); };
  rec.onend = () => { rec = null; mode = 'idle'; drawMenu(); if (final.trim()) ask(final); };
  rec.start();
}

// ─── XR session ──────────────────────────────────────────────────
async function startXR(kind) {
  audio();
  const session = await navigator.xr.requestSession(kind, { requiredFeatures: ['local-floor'], optionalFeatures: ['hit-test', 'hand-tracking', 'plane-detection', 'mesh-detection'] });
  renderer.xr.setFoveation?.(1);
  await renderer.xr.setSession(session);
  xrSession = session; refSpace = renderer.xr.getReferenceSpace();
  scene.background = kind === 'immersive-ar' ? null : new THREE.Color('#02060c');
  deskRoom.visible = false; controls.enabled = false; $('#overlay').classList.add('hidden');
  pointers.forEach(p => p.inputSource && requestHitSource(p));
  session.addEventListener('end', () => { xrSession = null; scene.background = DESK_BG; deskRoom.visible = true; controls.enabled = true; $('#overlay').classList.remove('hidden'); pointers.forEach(p => { p.hitSource = null; }); });
  setTimeout(() => {
    grid.userData.scan(camera.getWorldPosition(new THREE.Vector3())); tone(200, 800, 1.6, 'sine', .05);
    const hello = `Good ${new Date().getHours() < 12 ? 'morning' : new Date().getHours() < 18 ? 'afternoon' : 'evening'}, ${settings.address}. Passthrough online. Your room has been mapped — pick something from the menu and point at any surface.`;
    showBubble('JARVIS', hello); speak(hello);
  }, 800);
}

// ─── per-frame ───────────────────────────────────────────────────
const clock = new THREE.Clock();
renderer.setAnimationLoop((time, frameXR) => {
  const dt = Math.min(.05, clock.getDelta()), t = clock.elapsedTime;
  const camPos = camera.getWorldPosition(new THREE.Vector3()), camQ = camera.getWorldQuaternion(new THREE.Quaternion());
  if (!xrSession) controls.update();

  // pointers: hit-test, rays, painting, hover, gamepad buttons
  let anyHit = null; hoverBtn = null;
  for (const p of pointers) {
    if (p.isXR && !p.inputSource) continue;
    const r = rayOf(p);
    p.hist.push({ p: tipOf(p), t: performance.now() }); while (p.hist.length > 6) p.hist.shift();
    const mh = r.intersectObject(menu, false)[0];
    if (mh) { const b = menuHit(mh.uv); hoverBtn = b?.id || null; if (p.line) p.line.scale.z = mh.distance; p.hit = null; continue; }
    p.hit = null;
    if (p.isXR && frameXR && p.hitSource) {
      const res = frameXR.getHitTestResults(p.hitSource);
      if (res.length) { const pose = res[0].getPose(refSpace); if (pose) { tmpM.fromArray(pose.transform.matrix); p.hit = new THREE.Vector3().setFromMatrixPosition(tmpM); p.hitNormal.set(0, 1, 0).applyQuaternion(tmpQ.setFromRotationMatrix(tmpM)); } }
    }
    if (!p.hit && !p.isXR) { const h = r.intersectObjects(deskSurfaces, false)[0]; if (h) { p.hit = h.point.clone(); p.hitNormal.copy(h.face.normal).transformDirection(h.object.matrixWorld); } }
    if (!p.hit) { const f = r.ray.intersectPlane(floorPlane, new THREE.Vector3()); if (f && f.distanceTo(r.ray.origin) < 8) { p.hit = f; p.hitNormal.set(0, 1, 0); } }
    if (p.line) p.line.scale.z = p.hit ? p.hit.distanceTo(r.ray.origin) : 2;
    if (p.selecting && tool === 'paint' && !p.menuPress) painter.add(tipOf(p));
    if (p.hit && !anyHit && (p.isXR || mouseInside)) anyHit = p;
    // gamepad: A/X = talk, B/Y = toggle menu
    const gp = p.inputSource?.gamepad;
    if (gp) { const b = gp.buttons.map(x => x.pressed); if (b[4] && !p.btnPrev[4]) listen(); if (b[5] && !p.btnPrev[5]) menu.visible = !menu.visible; p.btnPrev = b; }
  }
  const placing = ['portal', 'fish', 'clock', 'weather', 'timer'].includes(tool);
  reticle.visible = !!(anyHit && placing);
  if (reticle.visible) {
    const n = anyHit.hitNormal, q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), n);
    reticle.matrix.compose(anyHit.hit, q, new THREE.Vector3(1, 1, 1)); reticle.userData.update(t);
  }

  // orb follows at your shoulder
  const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(camQ); fwd.y = 0; fwd.normalize();
  const right = new THREE.Vector3().crossVectors(fwd, new THREE.Vector3(0, 1, 0));
  const target = camPos.clone().addScaledVector(fwd, xrSession ? .6 : 1.5).addScaledVector(right, xrSession ? .38 : .75); target.y = camPos.y - .05 + Math.sin(t * 1.3) * .025;
  orb.position.lerp(target, 1 - Math.exp(-dt * 2.2));
  speakLevel *= .9; const lvl = speaking ? Math.max(speakLevel, .25 + Math.sin(t * 18) * .15) : mode === 'listening' ? .3 : 0;
  orb.userData.update(t, dt, lvl, mode);

  // bubble above orb
  if (bubble.visible) {
    bubble.position.lerp(orb.position.clone().add(new THREE.Vector3(0, .25, 0)), .2); bubble.lookAt(camPos);
    const left = bubbleUntil - performance.now();
    bubble.scale.setScalar(Math.min(1, bubble.scale.x + dt * 6) * (left < 400 ? Math.max(.001, left / 400) : 1));
    if (left <= 0 && mode !== 'listening') bubble.visible = false;
  }

  // menu floats low and to the left, lazily following your gaze
  if (!menu.userData.init || !xrSession) { menu.userData.yaw = Math.atan2(-fwd.x, -fwd.z); menu.userData.init = true; }
  const yaw = Math.atan2(-fwd.x, -fwd.z); let dy = yaw - menu.userData.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
  if (Math.abs(dy) > .6) menu.userData.yaw += dy * dt * 2.5;
  const my = menu.userData.yaw, mfwd = new THREE.Vector3(-Math.sin(my), 0, -Math.cos(my)), mright = new THREE.Vector3().crossVectors(mfwd, new THREE.Vector3(0, 1, 0));
  const mpos = camPos.clone().addScaledVector(mfwd, xrSession ? .52 : .95).addScaledVector(mright, xrSession ? -.2 : -.05); mpos.y = camPos.y - (xrSession ? .38 : .5);
  menu.position.lerp(mpos, xrSession ? .12 : 1); menu.lookAt(camPos.x, camPos.y + .1, camPos.z);
  if (hoverBtn !== menu.userData.lastHover) { menu.userData.lastHover = hoverBtn; drawMenu(); }

  // world updates
  placedRoot.children.forEach(o => o.userData.update?.(t, dt, camPos, sounds));
  for (let i = fx.length - 1; i >= 0; i--) { fx[i].userData.update(t, dt); if (fx[i].userData.dead) { scene.remove(fx[i]); fx.splice(i, 1); } }
  grid.userData.update(t, dt, camPos);
  // remove orbs that roll far away
  placedRoot.children.filter(o => o.userData.kind === 'ball' && (o.userData.age > 60 || o.position.length() > 30)).forEach(o => removeObj(o, true));

  renderer.render(scene, camera);
});

// ─── desktop overlay & input ─────────────────────────────────────
let mouseInside = false;
renderer.domElement.addEventListener('pointermove', e => { mouse.set(e.clientX / innerWidth * 2 - 1, -e.clientY / innerHeight * 2 + 1); mouseInside = true; });
renderer.domElement.addEventListener('pointerleave', () => { mouseInside = false; });
renderer.domElement.addEventListener('pointerdown', e => { if (e.button === 0 && !xrSession) { mouse.set(e.clientX / innerWidth * 2 - 1, -e.clientY / innerHeight * 2 + 1); onSelectStart(mousePtr); } });
addEventListener('pointerup', e => { if (e.button === 0 && !xrSession && mousePtr.selecting) onSelectEnd(mousePtr); });
addEventListener('resize', () => { camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); renderer.setSize(innerWidth, innerHeight); });
addEventListener('keydown', e => { if (e.target.tagName !== 'INPUT' && e.code === 'Space') { e.preventDefault(); listen(); } });

function addLog(who, text) { const el = document.createElement('div'); el.className = 'line ' + who; el.innerHTML = `<b>${who === 'you' ? 'YOU' : 'JARVIS'}</b>`; el.append(document.createTextNode(' ' + text)); $('#log').append(el); $('#log').scrollTop = 1e9; }
$('#chat').addEventListener('submit', e => { e.preventDefault(); const v = $('#chatInput').value; $('#chatInput').value = ''; ask(v); });
$('#addr').value = settings.address; $('#addr').addEventListener('change', e => { settings.address = e.target.value.trim() || 'sir'; try { localStorage.setItem('jxr', JSON.stringify(settings)); } catch (_) {} });
$('#hide').addEventListener('click', () => $('#overlay').classList.toggle('mini'));

async function setupButtons() {
  const ar = await navigator.xr?.isSessionSupported?.('immersive-ar').catch(() => false);
  const vr = await navigator.xr?.isSessionSupported?.('immersive-vr').catch(() => false);
  const btn = $('#enter');
  if (ar) { btn.textContent = '◈ ENTER MIXED REALITY'; btn.onclick = () => startXR('immersive-ar').catch(e => alert(e.message)); }
  else if (vr) { btn.textContent = '◈ ENTER VR (NO PASSTHROUGH)'; btn.onclick = () => startXR('immersive-vr').catch(e => alert(e.message)); $('#support').textContent = 'Passthrough isn’t available in this browser — VR mode will use a dark void instead.'; }
  else { btn.textContent = 'DESKTOP PREVIEW MODE'; btn.disabled = true; $('#support').textContent = 'No headset detected. Open this page in the Meta Quest Browser for passthrough. Preview: left-click to use tools, right-drag to look around, scroll to zoom.'; }
}
document.fonts?.ready.then(() => { drawMenu(); });
drawMenu(); setupButtons();
window.jarvisXR = { ask, place, press: id => press(rects.find(r => r.id === id)), scene, camera };
