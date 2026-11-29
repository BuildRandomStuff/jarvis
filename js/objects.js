// Everything JARVIS can project into your room.
import * as THREE from 'three';
import { makePanel, frame, wrapText, glowTexture, CYAN, CYAN2, AMBER, FONT, HUDFONT } from './panel.js';

const additive = (color, opacity = 1) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
const billboard = (obj, camPos) => { const p = obj.getWorldPosition(new THREE.Vector3()); obj.lookAt(camPos.x, p.y, camPos.z); };

// ─── JARVIS orb: the assistant's body. Floats beside you and pulses when he talks ───
export function createOrb() {
  const g = new THREE.Group(); g.name = 'jarvis';
  const fres = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { uTime: { value: 0 }, uLevel: { value: 0 }, uColor: { value: new THREE.Color(CYAN) } },
    vertexShader: `varying vec3 vN; varying vec3 vV; void main(){ vec4 mv = modelViewMatrix*vec4(position,1.); vN = normalize(normalMatrix*normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix*mv; }`,
    fragmentShader: `uniform float uTime; uniform float uLevel; uniform vec3 uColor; varying vec3 vN; varying vec3 vV;
      void main(){ float f = pow(1.-abs(dot(vN,vV)), 2.2); float core = pow(abs(dot(vN,vV)), 6.)*(.55+uLevel*.8);
      vec3 c = uColor*f*1.6 + vec3(.8,1.,1.)*core; gl_FragColor = vec4(c, clamp(f+core,0.,1.)); }`
  });
  const core = new THREE.Mesh(new THREE.SphereGeometry(.06, 40, 30), fres); g.add(core);
  const rings = [];
  [[.095, .004, 0], [.115, .003, 1.1], [.135, .002, 2.2]].forEach(([r, t, tilt], i) => {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(r, t, 8, 90, Math.PI * (1.3 + i * .25)), additive(i === 1 ? CYAN2 : CYAN, .9));
    ring.rotation.x = tilt; g.add(ring); rings.push(ring);
  });
  const hex = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.IcosahedronGeometry(.075, 0)), new THREE.LineBasicMaterial({ color: CYAN2, transparent: true, opacity: .5, blending: THREE.AdditiveBlending }));
  g.add(hex);
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: CYAN, transparent: true, opacity: .55, blending: THREE.AdditiveBlending, depthWrite: false }));
  halo.scale.setScalar(.42); g.add(halo);
  const light = new THREE.PointLight(CYAN, .6, 1.5); g.add(light);
  g.userData.update = (t, dt, level, mode) => {
    fres.uniforms.uLevel.value = level;
    const col = mode === 'thinking' ? AMBER : mode === 'listening' ? '#ffffff' : CYAN;
    fres.uniforms.uColor.value.lerp(new THREE.Color(col), .08);
    rings.forEach((r, i) => { r.rotation.z += dt * (i + 1) * (mode === 'thinking' ? 3 : .8) * (i % 2 ? -1 : 1); r.rotation.y += dt * .3 * (i + 1); r.material.color.lerp(new THREE.Color(col), .05); });
    hex.rotation.y += dt * .6; hex.rotation.x += dt * .25;
    const s = 1 + level * .35 + Math.sin(t * 2.2) * .03; core.scale.setScalar(s);
    halo.material.opacity = .35 + level * .6; halo.scale.setScalar(.38 + level * .25);
  };
  return g;
}

// ─── Reticle: shows where a hologram will land ───
export function createReticle() {
  const g = new THREE.Group();
  const ring = new THREE.Mesh(new THREE.RingGeometry(.07, .085, 48).rotateX(-Math.PI / 2), additive(CYAN, .95));
  const inner = new THREE.Mesh(new THREE.CircleGeometry(.012, 24).rotateX(-Math.PI / 2), additive(CYAN2, 1));
  const ticks = new THREE.Mesh(new THREE.RingGeometry(.1, .115, 4, 1, 0, Math.PI * 2).rotateX(-Math.PI / 2), additive(CYAN, .5));
  g.add(ring, inner, ticks); g.visible = false; g.matrixAutoUpdate = false;
  g.userData.update = t => { ticks.rotation.y = t; ring.scale.setScalar(1 + Math.sin(t * 5) * .06); };
  return g;
}

// ─── Holo clock ───
export function createClock() {
  const g = new THREE.Group(); g.userData.kind = 'clock';
  const base = new THREE.Mesh(new THREE.RingGeometry(.11, .13, 64).rotateX(-Math.PI / 2), additive(CYAN, .6)); g.add(base);
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(.11, .13, .24, 48, 1, true), new THREE.MeshBasicMaterial({ color: CYAN, transparent: true, opacity: .07, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false })); beam.position.y = .12; g.add(beam);
  const face = new THREE.Group(); face.position.y = .36; g.add(face);
  const rings = [0, 1, 2].map(i => { const m = new THREE.Mesh(new THREE.RingGeometry(.15 + i * .022, .158 + i * .022, 80, 1, 0, Math.PI * 2), additive(i ? CYAN : CYAN2, .85)); face.add(m); return m; });
  const panel = makePanel(.36, .16, 512); face.add(panel);
  let last = '';
  g.userData.update = (t, dt, cam) => {
    billboard(face, cam); const d = new Date();
    rings[0].geometry.dispose(); rings[0].geometry = new THREE.RingGeometry(.15, .158, 80, 1, Math.PI / 2, -Math.PI * 2 * (d.getSeconds() + d.getMilliseconds() / 1000) / 60);
    rings[1].rotation.z = -Math.PI * 2 * d.getMinutes() / 60; rings[2].rotation.z += dt * .2;
    const s = d.toLocaleTimeString('en-GB', { hour12: false });
    if (s !== last) { last = s; panel.draw((c, W, H) => { c.textAlign = 'center'; c.fillStyle = CYAN2; c.shadowColor = CYAN; c.shadowBlur = 20; c.font = `600 104px ${HUDFONT}`; c.fillText(s.slice(0, 5), W / 2, H * .6); c.shadowBlur = 0; c.font = `500 34px ${HUDFONT}`; c.fillStyle = CYAN; c.fillText(d.toLocaleDateString('en-GB', { weekday: 'short', day: '2-digit', month: 'short' }).toUpperCase() + '  ·  ' + s.slice(6), W / 2, H * .9); }); }
  };
  return g;
}

// ─── Info card (weather, notes, assistant answers) ───
export function createCard(title, body, { accent = CYAN, icon = '◈', w = .5, h = .3 } = {}) {
  const g = new THREE.Group(); g.userData.kind = 'card';
  const panel = makePanel(w, h, 900); panel.position.y = h / 2 + .05; g.add(panel);
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(.002, .002, .05), additive(accent, .7)); stem.position.y = .025; g.add(stem);
  g.userData.setContent = (tt, bb) => panel.draw((c, W, H) => {
    frame(c, 8, 8, W - 16, H - 16, { stroke: accent });
    c.fillStyle = accent; c.font = `600 34px ${HUDFONT}`; c.fillText(`${icon}  ${tt}`.toUpperCase(), 44, 70);
    c.fillStyle = '#e6fbff'; c.font = `500 40px ${FONT}`; wrapText(c, bb, 44, 135, W - 88, 48, Math.floor((H - 150) / 48));
  });
  g.userData.setContent(title, body);
  g.userData.update = (t, dt, cam) => { billboard(panel, cam); panel.position.y = h / 2 + .05 + Math.sin(t * 1.4 + g.id) * .006; };
  return g;
}

export function createWeather(w) {
  const g = new THREE.Group(); g.userData.kind = 'weather';
  const panel = makePanel(.46, .34, 900); panel.position.y = .26; g.add(panel);
  const isRain = /rain|drizzle|shower|thunder/.test(w.condition), isSnow = /snow/.test(w.condition), isCloud = /cloud|overcast|fog/.test(w.condition);
  // a little particle weather system above the card
  const n = isRain || isSnow ? 260 : 0, pos = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { pos[i * 3] = (Math.random() - .5) * .4; pos[i * 3 + 1] = .45 + Math.random() * .3; pos[i * 3 + 2] = (Math.random() - .5) * .25; }
  const pg = new THREE.BufferGeometry(); pg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const pts = new THREE.Points(pg, new THREE.PointsMaterial({ size: isSnow ? .012 : .006, map: glowTexture(), color: isSnow ? '#ffffff' : CYAN2, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
  if (n) g.add(pts);
  const sun = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: w.isDay ? AMBER : '#cfe8ff', transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
  sun.scale.setScalar(.16); sun.position.set(.17, .5, 0); if (!isRain && !isSnow) g.add(sun);
  panel.draw((c, W, H) => {
    frame(c, 8, 8, W - 16, H - 16);
    c.fillStyle = CYAN; c.font = `600 30px ${HUDFONT}`; c.fillText('◈ ATMOSPHERICS', 44, 66);
    c.fillStyle = CYAN2; c.shadowColor = CYAN; c.shadowBlur = 24; c.font = `600 180px ${HUDFONT}`; c.fillText(`${w.temp}°`, 40, 270); c.shadowBlur = 0;
    c.fillStyle = '#e6fbff'; c.font = `600 44px ${FONT}`; c.fillText(w.condition.replace(/^\w/, m => m.toUpperCase()), 430, 165);
    c.fillStyle = CYAN; c.font = `500 32px ${FONT}`; c.fillText(w.place.toUpperCase().slice(0, 26), 430, 215);
    c.fillText(`FEELS ${w.feels}° · WIND ${w.wind} MPH`, 430, 260);
    w.days.forEach((d, i) => { const x = 44 + i * 270; c.strokeStyle = 'rgba(62,230,255,.35)'; c.lineWidth = 2; c.strokeRect(x, 320, 250, 300 > H ? 0 : H - 360); c.fillStyle = CYAN; c.font = `600 26px ${HUDFONT}`; c.fillText(i ? new Date(d.date + 'T12:00').toLocaleDateString('en-GB', { weekday: 'short' }).toUpperCase() : 'TODAY', x + 18, 365); c.fillStyle = '#e6fbff'; c.font = `500 40px ${FONT}`; c.fillText(`${d.max}° / ${d.min}°   ☂${d.rain}%`, x + 18, 415); });
  });
  g.userData.update = (t, dt, cam) => {
    billboard(panel, cam);
    if (n) { const a = pg.attributes.position; for (let i = 0; i < n; i++) { let y = a.getY(i) - dt * (isSnow ? .06 : .5); if (y < .42) y = .75; a.setY(i, y); if (isSnow) a.setX(i, a.getX(i) + Math.sin(t + i) * .0004); } a.needsUpdate = true; }
    sun.material.opacity = .7 + Math.sin(t * 2) * .2;
  };
  return g;
}

// ─── Countdown hologram ───
export function createTimer(seconds, label, onDone) {
  const g = new THREE.Group(); g.userData.kind = 'timer';
  const end = performance.now() + seconds * 1000;
  const face = new THREE.Group(); face.position.y = .3; g.add(face);
  const track = new THREE.Mesh(new THREE.RingGeometry(.13, .145, 80), additive(CYAN, .2)); face.add(track);
  let arc = new THREE.Mesh(new THREE.RingGeometry(.13, .145, 80), additive(AMBER, .95)); face.add(arc);
  const panel = makePanel(.24, .12, 512); face.add(panel);
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(.002, .002, .16), additive(AMBER, .6)); stem.position.y = .08; g.add(stem);
  let lastTxt = '', done = false;
  g.userData.update = (t, dt, cam) => {
    billboard(face, cam);
    const left = Math.max(0, (end - performance.now()) / 1000), frac = left / seconds;
    arc.geometry.dispose(); arc.geometry = new THREE.RingGeometry(.13, .145, 80, 1, Math.PI / 2, Math.PI * 2 * frac);
    const s = Math.ceil(left), txt = `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
    if (txt !== lastTxt) { lastTxt = txt; panel.draw((c, W, H) => { c.textAlign = 'center'; c.fillStyle = AMBER; c.shadowColor = AMBER; c.shadowBlur = 18; c.font = `600 96px ${HUDFONT}`; c.fillText(txt, W / 2, H * .62); c.shadowBlur = 0; c.fillStyle = '#ffe6bf'; c.font = `500 34px ${FONT}`; c.fillText(label.slice(0, 26), W / 2, H * .92); }); }
    if (!left && !done) { done = true; onDone?.(g); }
    if (done) face.scale.setScalar(1 + Math.abs(Math.sin(t * 8)) * .15);
  };
  return g;
}

// ─── Portal: a window into deep space cut into your room (stencil-masked) ───
export function createPortal() {
  const g = new THREE.Group(); g.userData.kind = 'portal';
  const R = .55, ref = 1 + Math.floor(Math.random() * 200);
  const holder = new THREE.Group(); holder.position.y = R + .08; g.add(holder);
  const mask = new THREE.Mesh(new THREE.CircleGeometry(R, 64), new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, stencilWrite: true, stencilRef: ref, stencilZPass: THREE.ReplaceStencilOp, side: THREE.DoubleSide }));
  mask.renderOrder = 1; holder.add(mask);
  const inside = new THREE.Group(); holder.add(inside);
  // Inside the portal ignores real/virtual depth so it always shows through the opening.
  const stencil = m => { m.stencilWrite = true; m.stencilRef = ref; m.stencilFunc = THREE.EqualStencilFunc; m.depthTest = false; m.depthWrite = false; return m; };
  // deep-space backdrop
  const sky = new THREE.Mesh(new THREE.SphereGeometry(6, 32, 24, 0, Math.PI * 2, 0, Math.PI), stencil(new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, uniforms: { uTime: { value: 0 } },
    vertexShader: `varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
    fragmentShader: `uniform float uTime; varying vec3 vP;
      float h(vec3 p){ return fract(sin(dot(p, vec3(12.9898,78.233,37.719)))*43758.5453); }
      float n(vec3 p){ vec3 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); return mix(mix(mix(h(i),h(i+vec3(1,0,0)),f.x),mix(h(i+vec3(0,1,0)),h(i+vec3(1,1,0)),f.x),f.y),mix(mix(h(i+vec3(0,0,1)),h(i+vec3(1,0,1)),f.x),mix(h(i+vec3(0,1,1)),h(i+vec3(1,1,1)),f.x),f.y),f.z); }
      void main(){ vec3 d = normalize(vP); float neb = 0.; vec3 q = d*3.+vec3(uTime*.02,0.,0.); float a=.5; for(int i=0;i<5;i++){ neb += n(q)*a; q*=2.1; a*=.5; }
        vec3 col = mix(vec3(.01,.0,.04), vec3(.25,.05,.45), smoothstep(.35,.85,neb)); col = mix(col, vec3(.05,.55,.8), smoothstep(.55,.95,n(d*5.+3.))*.6);
        float s = step(.996, h(floor(d*480.))); col += vec3(s)*(.6+.4*sin(uTime*3.+h(floor(d*480.))*40.));
        gl_FragColor = vec4(col,1.); }`
  })));
  sky.renderOrder = 2; sky.position.z = -2; inside.add(sky);
  const planet = new THREE.Mesh(new THREE.SphereGeometry(.7, 48, 32), stencil(new THREE.MeshStandardMaterial({ color: '#2a6bff', emissive: '#0a1a55', roughness: .6 })));
  planet.position.set(.5, -.1, -3.2); planet.renderOrder = 3; inside.add(planet);
  const pring = new THREE.Mesh(new THREE.RingGeometry(.9, 1.35, 96), stencil(new THREE.MeshBasicMaterial({ color: '#9fd8ff', transparent: true, opacity: .45, side: THREE.DoubleSide })));
  pring.rotation.x = 1.25; pring.position.copy(planet.position); pring.renderOrder = 4; inside.add(pring);
  planet.renderOrder = 5; // drawn after the ring so it sits in front of it
  const sunL = new THREE.DirectionalLight('#ffffff', 2.4); sunL.position.set(-3, 2, 1); inside.add(sunL);
  // rim
  const rim = new THREE.Mesh(new THREE.TorusGeometry(R, .018, 12, 96), additive(CYAN, 1)); holder.add(rim);
  const rim2 = new THREE.Mesh(new THREE.RingGeometry(R + .03, R + .06, 96, 1, 0, Math.PI * 1.4), additive(CYAN2, .7)); holder.add(rim2);
  const spark = new THREE.Points(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(Array.from({ length: 180 }, (_, i) => { const a = i / 60 * Math.PI * 2; return i % 3 === 0 ? Math.cos(a) * R : i % 3 === 1 ? Math.sin(a) * R : 0; })), 3)), new THREE.PointsMaterial({ size: .03, map: glowTexture(), color: CYAN2, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
  holder.add(spark);
  const open = { v: 0 };
  holder.scale.setScalar(.001);
  g.userData.update = (t, dt) => {
    open.v = Math.min(1, open.v + dt * 1.4); const e = 1 - Math.pow(1 - open.v, 3); holder.scale.setScalar(Math.max(.001, e));
    sky.material.uniforms.uTime.value = t; planet.rotation.y += dt * .1; rim2.rotation.z -= dt * .8; spark.rotation.z += dt * .5;
  };
  g.userData.faceCamera = true;
  return g;
}

// ─── Holo fish: a little school of light-fish that swims around a spot in your room ───
export function createFishTank() {
  const g = new THREE.Group(); g.userData.kind = 'fish';
  const fishGeo = new THREE.ConeGeometry(.018, .07, 6).rotateX(Math.PI / 2);
  const tailGeo = new THREE.ConeGeometry(.016, .03, 3).rotateX(-Math.PI / 2).translate(0, 0, -.045);
  const fish = Array.from({ length: 14 }, (_, i) => {
    const m = new THREE.Group(), hue = [.5, .55, .85, .1, .33][Math.floor(Math.random() * 5)] + Math.random() * .04, mat = additive(new THREE.Color().setHSL(hue, 1, .45), .8);
    m.add(new THREE.Mesh(fishGeo, mat)); const tail = new THREE.Mesh(tailGeo, mat); m.add(tail);
    m.userData = { r: .25 + Math.random() * .45, h: .6 + Math.random() * .9, sp: (.4 + Math.random() * .5) * (Math.random() < .5 ? 1 : -1), ph: Math.random() * 6.28, bob: Math.random() * 6, tail };
    g.add(m); return m;
  });
  const bubbles = new THREE.Points(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(Array.from({ length: 120 }, () => (Math.random() - .5) * .9)), 3)), new THREE.PointsMaterial({ size: .012, map: glowTexture(), color: '#bff', transparent: true, opacity: .7, blending: THREE.AdditiveBlending, depthWrite: false }));
  g.add(bubbles);
  g.userData.update = (t, dt) => {
    fish.forEach(f => { const u = f.userData, a = t * u.sp + u.ph; const p = new THREE.Vector3(Math.cos(a) * u.r, u.h + Math.sin(t * .7 + u.bob) * .08, Math.sin(a) * u.r); f.lookAt(g.localToWorld(p.clone().add(new THREE.Vector3(-Math.sin(a) * u.sp, 0, Math.cos(a) * u.sp)))); f.position.copy(p); u.tail.rotation.y = Math.sin(t * 12 + u.ph) * .5; });
    const b = bubbles.geometry.attributes.position; for (let i = 0; i < b.count; i++) { let y = b.getY(i) + dt * .12; if (y > 1.6) y = .2; b.setY(i, y < .2 ? .2 + Math.random() : y); } b.needsUpdate = true;
  };
  return g;
}

// ─── Light painting ───
export class Painter {
  constructor(scene) { this.scene = scene; this.strokes = []; this.active = null; this.hue = Math.random(); }
  begin() {
    const max = 4000, geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(max * 3), 3));
    geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(max * 3), 3)); geo.setDrawRange(0, 0);
    const pts = new THREE.Points(geo, new THREE.PointsMaterial({ size: .022, map: glowTexture(), vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    pts.frustumCulled = false; pts.userData.kind = 'paint'; pts.userData.count = 0; pts.userData.max = max;
    this.scene.add(pts); this.strokes.push(pts); this.active = pts; this.last = null;
  }
  add(p) {
    const s = this.active; if (!s) return;
    if (this.last && this.last.distanceTo(p) < .006) return;
    const steps = this.last ? Math.min(8, Math.ceil(this.last.distanceTo(p) / .006)) : 1;
    for (let k = 1; k <= steps; k++) {
      if (s.userData.count >= s.userData.max) return;
      const q = this.last ? this.last.clone().lerp(p, k / steps) : p, i = s.userData.count++;
      s.geometry.attributes.position.setXYZ(i, q.x, q.y, q.z);
      this.hue = (this.hue + .0025) % 1; const c = new THREE.Color().setHSL(this.hue, 1, .6);
      s.geometry.attributes.color.setXYZ(i, c.r, c.g, c.b);
    }
    this.last = p.clone(); s.geometry.setDrawRange(0, s.userData.count);
    s.geometry.attributes.position.needsUpdate = s.geometry.attributes.color.needsUpdate = true; s.geometry.computeBoundingSphere();
  }
  end() { this.active = null; this.last = null; }
}

// ─── Bouncy neon orbs with simple physics ───
export function createBall(pos, vel) {
  const r = .045 + Math.random() * .03, c = new THREE.Color().setHSL(Math.random(), 1, .55);
  const m = new THREE.Mesh(new THREE.SphereGeometry(r, 24, 16), new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: 1.4, roughness: .3 }));
  const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: c, transparent: true, opacity: .6, blending: THREE.AdditiveBlending, depthWrite: false })); glow.scale.setScalar(r * 6); m.add(glow);
  m.position.copy(pos); m.userData = { kind: 'ball', v: vel.clone(), r, age: 0 };
  m.userData.update = (t, dt, cam, sounds) => {
    const u = m.userData; u.age += dt;
    u.v.y -= 9.8 * dt; m.position.addScaledVector(u.v, dt);
    if (m.position.y < u.r) { m.position.y = u.r; if (Math.abs(u.v.y) > .4) sounds?.bounce(Math.min(1, Math.abs(u.v.y) / 5)); u.v.y = Math.abs(u.v.y) * .72; u.v.x *= .9; u.v.z *= .9; }
    m.rotation.x += u.v.z * dt / u.r; m.rotation.z -= u.v.x * dt / u.r;
  };
  return m;
}

// ─── Floor grid + scan wave (makes the room feel "mapped") ───
export function createFloorGrid() {
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    uniforms: { uTime: { value: 0 }, uScan: { value: -1 }, uCenter: { value: new THREE.Vector2() }, uOn: { value: 1 } },
    vertexShader: `varying vec2 vW; void main(){ vec4 w = modelMatrix*vec4(position,1.); vW = w.xz; gl_Position = projectionMatrix*viewMatrix*w; }`,
    fragmentShader: `uniform float uTime; uniform float uScan; uniform vec2 uCenter; uniform float uOn; varying vec2 vW;
      void main(){ vec2 g = abs(fract(vW*2.)-.5)/fwidth(vW*2.); float line = 1.-min(min(g.x,g.y),1.);
        float d = distance(vW, uCenter); float fade = smoothstep(4.,.5,d);
        float wave = uScan>=0. ? smoothstep(.25,0.,abs(d-uScan))*smoothstep(6.,1.,uScan) : 0.;
        float a = (line*.22*fade*uOn + wave*(.35+line*.9));
        gl_FragColor = vec4(vec3(.24,.9,1.)*a, a); }`
  });
  const m = new THREE.Mesh(new THREE.PlaneGeometry(20, 20).rotateX(-Math.PI / 2), mat); m.position.y = .002; m.renderOrder = -1;
  m.userData.scan = center => { mat.uniforms.uCenter.value.set(center.x, center.z); mat.uniforms.uScan.value = 0; };
  m.userData.update = (t, dt, cam) => {
    mat.uniforms.uTime.value = t;
    if (mat.uniforms.uScan.value >= 0) { mat.uniforms.uScan.value += dt * 2.2; if (mat.uniforms.uScan.value > 7) mat.uniforms.uScan.value = -1; }
    else mat.uniforms.uCenter.value.lerp(new THREE.Vector2(cam.x, cam.z), .02);
  };
  m.userData.toggle = () => { mat.uniforms.uOn.value = mat.uniforms.uOn.value ? 0 : 1; return !!mat.uniforms.uOn.value; };
  return m;
}

// ─── Placement burst effect ───
export function createBurst(pos, color = CYAN) {
  const m = new THREE.Mesh(new THREE.RingGeometry(.02, .035, 48).rotateX(-Math.PI / 2), additive(color, 1));
  m.position.copy(pos); m.position.y += .005; m.userData.kind = 'fx';
  m.userData.update = (t, dt) => { m.scale.multiplyScalar(1 + dt * 9); m.material.opacity -= dt * 1.6; if (m.material.opacity <= 0) m.userData.dead = true; };
  return m;
}
