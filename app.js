// ════════════════════════════════════════════════════════════════════════════
//  J.A.R.V.I.S. — interface controller
// ════════════════════════════════════════════════════════════════════════════
const $ = s => document.querySelector(s);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const store = { get(k, d) { try { const v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch (_) { return d; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (_) {} } };

const settings = { address: 'sir', city: '', voice: 'en-GB-RyanNeural', filter: true, sens: 18, model: 'auto', wake: false, muted: false, ...store.get('jarvis-settings', {}) };
const saveSettings = () => store.set('jarvis-settings', settings);
let history = [];
let msgCount = 0;
// WEB = running as a plain website (e.g. GitHub Pages) without the desktop app's local service.
let WEB = false;
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
async function detectMode() {
  try { const c = new AbortController(); setTimeout(() => c.abort(), 1500); const r = await fetch('/api/telemetry', { signal: c.signal }); const t = r.ok && await r.json(); if (typeof t?.cpu !== 'number') throw 0; WEB = false; }
  catch (_) { WEB = !!window.JarvisWeb; }
  document.body.classList.toggle('web', WEB);
  return WEB;
}

// ─── state ──────────────────────────────────────────────────────────────────
function setState(s, sub) {
  HUD.state = s; document.body.dataset.state = s;
  $('#stateText').textContent = { idle: 'STANDBY', listening: 'LISTENING', thinking: 'PROCESSING', speaking: 'SPEAKING' }[s] || s.toUpperCase();
  $('#stateSub').textContent = sub || { idle: settings.wake ? 'SAY “JARVIS” TO ENGAGE' : 'ALL SYSTEMS NOMINAL', listening: 'GO AHEAD', thinking: 'ANALYSING REQUEST', speaking: 'TRANSMITTING' }[s] || '';
  $('#btnMic').classList.toggle('on', s === 'listening');
  $('#btnMic').classList.toggle('busy', s === 'thinking');
}

// ─── clock ──────────────────────────────────────────────────────────────────
function clock() {
  const d = new Date();
  $('#clock').textContent = d.toLocaleTimeString('en-GB', { hour12: false });
  $('#date').textContent = d.toLocaleDateString('en-GB', { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' }).toUpperCase();
}
setInterval(clock, 1000); clock();

// ─── audio engine ───────────────────────────────────────────────────────────
const ac = new (window.AudioContext || window.webkitAudioContext)();
const outAnalyser = ac.createAnalyser(); outAnalyser.fftSize = 256; outAnalyser.smoothingTimeConstant = .72; outAnalyser.connect(ac.destination);
function impulse(seconds = .7, decay = 3.2) {
  const len = ac.sampleRate * seconds, buf = ac.createBuffer(2, len, ac.sampleRate);
  for (let c = 0; c < 2; c++) { const d = buf.getChannelData(c); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay); }
  return buf;
}
// "Holographic" voice processing: gentle EQ, compression and a small-room tail.
function voiceChain() {
  const input = ac.createGain();
  if (!settings.filter) { input.connect(outAnalyser); return input; }
  const hp = ac.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 85;
  const pres = ac.createBiquadFilter(); pres.type = 'peaking'; pres.frequency.value = 3200; pres.Q.value = .9; pres.gain.value = 2.5;
  const air = ac.createBiquadFilter(); air.type = 'highshelf'; air.frequency.value = 9000; air.gain.value = 2;
  const comp = ac.createDynamicsCompressor(); comp.threshold.value = -20; comp.ratio.value = 3; comp.attack.value = .004; comp.release.value = .2;
  const verb = ac.createConvolver(); verb.buffer = impulse();
  const wet = ac.createGain(); wet.gain.value = .12; const dry = ac.createGain(); dry.gain.value = .95;
  input.connect(hp).connect(pres).connect(air).connect(comp);
  comp.connect(dry).connect(outAnalyser); comp.connect(verb).connect(wet).connect(outAnalyser);
  return input;
}

let current = null, speakToken = 0, followUntil = 0;
function stopSpeaking() {
  speakToken++;
  if (current) { try { current.stop(); } catch (_) {} current = null; }
  if ('speechSynthesis' in window) speechSynthesis.cancel();
  $('#subtitle').textContent = '';
  if (HUD.state === 'speaking') { setState('idle'); HUD.analyser = null; }
}
const speakable = t => t.replace(/https?:\/\/\S+/g, '').replace(/[*_#`>|]/g, '').replace(/\s+/g, ' ').trim();
function trimForSpeech(t, max = 650) {
  if (t.length <= max) return t;
  const cut = t.slice(0, max); const end = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('? '), cut.lastIndexOf('! '));
  return end > 120 ? cut.slice(0, end + 1) : cut + '…';
}
function subtitles(text, duration, token) {
  const parts = text.match(/[^.!?]+[.!?]*\s*/g) || [text]; const total = text.length; let at = 0;
  parts.forEach(p => { const start = at / total * duration * 1000; at += p.length; setTimeout(() => { if (token === speakToken) $('#subtitle').textContent = p.trim(); }, start); });
}
async function speak(text) {
  stopSpeaking();
  const line = trimForSpeech(speakable(text));
  if (!line || settings.muted) return afterSpeech();
  const token = speakToken;
  setState('speaking');
  if (ac.state === 'suspended') await ac.resume().catch(() => {});
  if (settings.voice !== 'system' && !WEB) {
    try {
      const r = await fetch('/api/speak', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: line, voice: settings.voice }) });
      if (!r.ok) throw new Error((await r.json()).error);
      const buf = await ac.decodeAudioData(await r.arrayBuffer());
      if (token !== speakToken) return;
      const src = ac.createBufferSource(); src.buffer = buf; src.connect(voiceChain());
      HUD.analyser = outAnalyser; current = src;
      src.onended = () => { if (token === speakToken) { current = null; $('#subtitle').textContent = ''; HUD.analyser = null; afterSpeech(); } };
      subtitles(line, buf.duration, token); src.start();
      return;
    } catch (e) { console.warn('Neural voice unavailable, using system voice:', e.message); }
  }
  systemSpeak(line, token);
}
// Browsers' own voices. Edge offers Microsoft's natural "Ryan" voice; Chrome has "Google UK English Male".
function britishVoice() {
  const vs = speechSynthesis.getVoices(), gb = v => /en[-_]GB/i.test(v.lang);
  return vs.find(v => gb(v) && /ryan/i.test(v.name) && /natural|online/i.test(v.name)) || vs.find(v => gb(v) && /natural|online/i.test(v.name) && /thomas|alfie|elliot|ethan|noah|oliver/i.test(v.name))
    || vs.find(v => /uk english male/i.test(v.name)) || vs.find(v => gb(v) && /george|ryan|thomas|daniel|oliver|arthur|male/i.test(v.name))
    || vs.find(v => gb(v) && !/hazel|susan|libby|sonia|maisie|female|kate|serena|martha|fiona|uk english female/i.test(v.name)) || vs.find(v => /david|mark|guy/i.test(v.name)) || vs.find(v => /^en/i.test(v.lang));
}
// Speech synthesis has no audio stream, so the core is driven by a simulated level that pulses on each word.
let pulse = 0;
const fakeAnalyser = { getByteFrequencyData(a) { pulse *= .9; for (let i = 0; i < a.length; i++) a[i] = Math.max(0, (90 + pulse * 140) * (1 - i / 70) + (Math.random() - .5) * 60); } };
function systemSpeak(line, token) {
  if (!('speechSynthesis' in window)) return afterSpeech();
  const go = () => {
    const u = new SpeechSynthesisUtterance(line), v = britishVoice();
    if (v) { u.voice = v; u.lang = v.lang; } else u.lang = 'en-GB';
    const natural = v && /natural|online/i.test(v.name);
    u.rate = natural ? 1 : .96; u.pitch = natural ? 1 : .82;
    u.onboundary = () => { pulse = 1; };
    u.onend = u.onerror = () => { if (token === speakToken) { $('#subtitle').textContent = ''; HUD.analyser = null; afterSpeech(); } };
    HUD.analyser = fakeAnalyser;
    $('#subtitle').textContent = line.length > 200 ? line.slice(0, 200) + '…' : line;
    speechSynthesis.speak(u);
  };
  if (speechSynthesis.getVoices().length) go();
  else { let done = false; const once = () => { if (!done) { done = true; go(); } }; speechSynthesis.addEventListener('voiceschanged', once, { once: true }); setTimeout(once, 1200); }
}
function afterSpeech() {
  setState('idle');
  if (settings.wake) followUntil = Date.now() + 7000;
}

// ─── speech recognition (Whisper, running locally in a worker) ─────────────
let worker = null, earsReady = null, sttId = 0; const sttWaiters = {};
function ears() {
  if (earsReady) return earsReady;
  earsReady = new Promise((resolve, reject) => {
    worker = new Worker('stt-worker.js', { type: 'module' });
    const files = {};
    worker.onmessage = e => {
      const m = e.data;
      if (m.type === 'progress' && m.p?.status === 'progress' && m.p.total) {
        files[m.p.file] = m.p; const all = Object.values(files); const done = all.reduce((a, f) => a + f.loaded, 0), tot = all.reduce((a, f) => a + f.total, 0);
        chip('#chipEars', 'warn', `CALIBRATING ${Math.round(done / tot * 100)}%`);
      } else if (m.type === 'ready') { chip('#chipEars', '', 'READY'); resolve(); }
      else if (m.type === 'result') { sttWaiters[m.id]?.resolve(m.text); delete sttWaiters[m.id]; }
      else if (m.type === 'error') { if (m.id && sttWaiters[m.id]) { sttWaiters[m.id].reject(new Error(m.error)); delete sttWaiters[m.id]; } else { chip('#chipEars', 'warn', 'FAULT'); earsReady = null; reject(new Error(m.error)); } }
    };
    worker.onerror = e => { chip('#chipEars', 'warn', 'FAULT'); earsReady = null; reject(new Error(e.message || 'Speech engine failed to start')); };
    chip('#chipEars', 'warn', 'CALIBRATING');
    worker.postMessage({ type: 'load' });
  });
  return earsReady;
}
function transcribe(audio) { const id = ++sttId; return new Promise((resolve, reject) => { sttWaiters[id] = { resolve, reject }; worker.postMessage({ type: 'transcribe', id, audio }, [audio.buffer]); }); }

let mic = null, micAnalyser = null, recorder = null, chunks = [], recording = false, manual = false, voiceAt = 0, recStart = 0;
const td = new Float32Array(1024);
async function openMic() {
  if (mic) return;
  mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
  micAnalyser = ac.createAnalyser(); micAnalyser.fftSize = 2048; micAnalyser.smoothingTimeConstant = .6;
  ac.createMediaStreamSource(mic).connect(micAnalyser);
  requestAnimationFrame(vadLoop);
}
function micLevel() { micAnalyser.getFloatTimeDomainData(td); let s = 0; for (const x of td) s += x * x; return Math.sqrt(s / td.length) * 100; }
function startRec() {
  if (recording) return;
  chunks = []; recorder = new MediaRecorder(mic); recorder.ondataavailable = e => e.data.size && chunks.push(e.data);
  recorder.onstop = processRec; recorder.start(); recording = true; recStart = voiceAt = Date.now();
  HUD.analyser = micAnalyser; setState('listening', manual ? 'GO AHEAD' : 'VOICE DETECTED');
}
function stopRec() { if (!recording) return; recording = false; try { recorder.stop(); } catch (_) {} if (HUD.analyser === micAnalyser) HUD.analyser = null; }
function vadLoop() {
  if (mic) {
    const thr = .5 + (30 - settings.sens) * .12, lvl = micLevel(), now = Date.now();
    const busy = HUD.state === 'thinking' || HUD.state === 'speaking';
    if (lvl > thr) voiceAt = now;
    if (!recording && settings.wake && !busy && lvl > thr * 1.4) { manual = false; startRec(); }
    if (recording) {
      const silence = now - voiceAt, len = now - recStart;
      if ((silence > (manual ? 1600 : 950) && len > 600) || len > 15000) stopRec();
    }
  }
  requestAnimationFrame(vadLoop);
}
const junk = /^\s*(\[.*\]|\(.*\)|thank you\.?|thanks for watching!?|you\.?|bye\.?|\.+|okay\.?)\s*$/i;
async function processRec() {
  const blob = new Blob(chunks, { type: recorder.mimeType || 'audio/webm' });
  const wasManual = manual; manual = false;
  if (blob.size < 1500) { setState('idle'); return; }
  setState('thinking', 'TRANSCRIBING');
  try {
    await ears();
    const dec = new (window.OfflineAudioContext || window.webkitOfflineAudioContext)(1, 16000, 16000);
    const audio = await dec.decodeAudioData(await blob.arrayBuffer());
    const off = new OfflineAudioContext(1, Math.ceil(audio.duration * 16000), 16000);
    const s = off.createBufferSource(); s.buffer = audio; s.connect(off.destination); s.start();
    const pcm = (await off.startRendering()).getChannelData(0);
    let text = (await transcribe(new Float32Array(pcm))).trim();
    if (!text || junk.test(text)) { setState('idle'); return; }
    if (settings.wake && !wasManual && Date.now() > followUntil) {
      const m = text.match(/\b(?:jarv\w*|jerv\w*|javis|jarbis|garvis)\b[,.!?]?\s*(.*)$/i);
      if (!m) { setState('idle'); return; }
      text = m[1].trim();
      if (!text) { setState('idle'); followUntil = Date.now() + 8000; speak(pick([`Yes, ${settings.address}?`, `${cap(settings.address)}?`, 'Listening.', 'At your service.'])); return; }
    }
    setState('idle'); ask(text, { voice: true });
  } catch (e) { setState('idle'); addMsg('err', `Audio input fault: ${e.message}`); }
}
// Website mode: the browser's own speech recognition (Chrome / Edge) — fast, no model download.
let rec = null, recWanted = false;
function nativeListen(continuous) {
  if (rec) { recWanted = false; rec.stop(); return; }
  recWanted = continuous;
  rec = new SR(); rec.lang = 'en-GB'; rec.interimResults = true; rec.continuous = continuous;
  rec.onstart = () => { if (!continuous) setState('listening', 'GO AHEAD'); chip('#chipEars', 'live', continuous ? 'WAKE WORD' : 'LISTENING'); };
  rec.onresult = e => {
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const r = e.results[i], said = r[0].transcript.trim();
      if (!r.isFinal) { if (!continuous || HUD.state === 'listening') $('#subtitle').textContent = said; continue; }
      $('#subtitle').textContent = '';
      if (!said) continue;
      if (continuous && Date.now() > followUntil) {
        const m = said.match(/\b(?:jarv\w*|jerv\w*|javis|jarbis|garvis)\b[,.!?]?\s*(.*)$/i);
        if (!m) continue;
        if (!m[1].trim()) { followUntil = Date.now() + 8000; speak(pick([`Yes, ${settings.address}?`, 'Listening.', 'At your service.'])); continue; }
        ask(m[1].trim(), { voice: true });
      } else { if (HUD.state === 'speaking') continue; ask(said, { voice: true }); }
    }
  };
  rec.onerror = e => { if (e.error === 'not-allowed') { recWanted = false; addMsg('err', 'Microphone permission was denied. Allow it in the address bar and try again.'); } else if (!['no-speech', 'aborted'].includes(e.error)) addMsg('err', `Speech input: ${e.error}`); };
  rec.onend = () => { rec = null; if (HUD.state === 'listening') setState('idle'); if (recWanted && settings.wake) setTimeout(() => settings.wake && !rec && nativeListen(true), 300); else chip('#chipEars', '', 'READY'); };
  rec.start();
}
async function tapMic() {
  if (ac.state === 'suspended') ac.resume();
  if (HUD.state === 'speaking') { stopSpeaking(); }
  if (WEB && SR) { if (rec && settings.wake) { rec.stop(); } setTimeout(() => nativeListen(false), rec ? 350 : 0); return; }
  try {
    ears().catch(e => addMsg('err', `Speech engine: ${e.message}`));
    await openMic();
    if (recording) { stopRec(); return; }
    manual = true; startRec();
  } catch (e) { addMsg('err', `Microphone unavailable: ${e.message}`); }
}
const pick = a => a[Math.floor(Math.random() * a.length)];
const cap = s => s.charAt(0).toUpperCase() + s.slice(1);

// ─── chat ───────────────────────────────────────────────────────────────────
function stamp() { return new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }); }
function addMsg(kind, text) {
  const el = document.createElement('div'); el.className = `msg ${kind}`;
  el.innerHTML = `<header><b>${kind === 'user' ? 'YOU' : kind === 'err' ? 'SYSTEM' : 'JARVIS'}</b><span>${stamp()}</span></header><div class="steps"></div><div class="body"></div>`;
  el.querySelector('.body').textContent = text || '';
  $('#log').append(el); $('#log').scrollTop = 1e9;
  $('#msgCount').textContent = String(++msgCount).padStart(3, '0');
  return el;
}
function openLink(url) { if (WEB) return window.open(url, '_blank', 'noopener'); fetch('/api/open', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url }) }).catch(() => window.open(url, '_blank')); }
function host(u) { try { return new URL(u).hostname.replace(/^www\./, ''); } catch (_) { return u; } }
function renderExtras(el, d) {
  if (d.cards) for (const c of d.cards) {
    const card = document.createElement('div');
    if (c.kind === 'weather') {
      const w = c.data; card.className = 'card weather';
      card.innerHTML = `<b>${w.temp}${w.unit}</b><div><div>${esc(cap(w.condition))}</div><small style="color:var(--muted)">${esc(w.place)} · feels ${w.feels}° · wind ${w.wind} ${w.windUnit} · humidity ${w.humidity}%</small></div>`;
    } else if (c.kind === 'news' || c.kind === 'results') {
      card.className = 'card';
      c.data.slice(0, 6).forEach((it, i) => {
        const row = document.createElement('div'); row.className = 'row';
        row.innerHTML = `<i>${String(i + 1).padStart(2, '0')}</i><div>${esc(it.title)}<small>${esc(it.source || it.snippet || host(it.url))}</small></div>`;
        row.onclick = () => openLink(it.url); card.append(row);
      });
    } else continue;
    el.append(card);
  }
  if (d.sources?.length) {
    const s = document.createElement('div'); s.className = 'sources';
    d.sources.slice(0, 5).forEach(src => { const a = document.createElement('a'); a.textContent = '↗ ' + host(src.url); a.title = src.title; a.onclick = () => openLink(src.url); s.append(a); });
    el.append(s);
  }
}

let busy = false;
async function ask(text, opts = {}) {
  text = text.trim(); if (!text) return;
  if (busy) stopSpeaking();
  stopSpeaking(); busy = true;
  addMsg('user', text);
  const el = addMsg('ai', ''), body = el.querySelector('.body'), steps = el.querySelector('.steps');
  body.classList.add('typing');
  setState('thinking');
  const t0 = performance.now();
  let lastStep = null, final = null, streamed = '';
  const onEvent = ev => {
    if (ev.type === 'status') { lastStep?.classList.remove('run'); lastStep = document.createElement('div'); lastStep.className = 'step run'; lastStep.textContent = ev.text; steps.append(lastStep); $('#stateSub').textContent = ev.text.toUpperCase().slice(0, 60); }
    else if (ev.type === 'token') { streamed += ev.text; body.textContent = streamed; }
    else if (ev.type === 'done') final = ev;
    else if (ev.type === 'error') throw new Error(ev.text);
    $('#log').scrollTop = 1e9;
  };
  try {
    const context = { address: settings.address, homeCity: settings.city, model: settings.model, history };
    if (WEB) final = await JarvisWeb.handle(text, context, onEvent);
    else {
      const r = await fetch('/api/chat', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ message: text, context }) });
      const reader = r.body.getReader(), dec = new TextDecoder(); let buf = '';
      for (;;) {
        const { value, done } = await reader.read(); if (done) break;
        buf += dec.decode(value, { stream: true }); let i;
        while ((i = buf.indexOf('\n')) >= 0) { const line = buf.slice(0, i); buf = buf.slice(i + 1); if (line.trim()) onEvent(JSON.parse(line)); }
      }
    }
    lastStep?.classList.remove('run');
    if (final?.open) window.open(final.open, '_blank', 'noopener');
    if (!final) throw new Error('No response from core.');
    body.classList.remove('typing');
    body.textContent = final.text;
    renderExtras(el, final);
    HUD.latency = `${Math.round(performance.now() - t0)} MS`;
    history = [...history, { role: 'user', content: text }, { role: 'assistant', content: final.text }].slice(-12);
    for (const a of final.actions || []) { if (a.kind === 'timer') addTimer(a.seconds, a.label); if (a.kind === 'cancelTimers') clearTimers(); }
    $('#log').scrollTop = 1e9;
    busy = false;
    speak(final.speak || final.text);
  } catch (e) {
    busy = false; lastStep?.classList.remove('run'); body.classList.remove('typing');
    el.remove(); addMsg('err', `Core fault: ${e.message}`); setState('idle');
  }
}

// ─── timers ─────────────────────────────────────────────────────────────────
let timers = [];
function addTimer(seconds, label) {
  const t = { id: Math.random(), end: Date.now() + seconds * 1000, label, el: document.createElement('div') };
  t.el.className = 'timer'; t.el.innerHTML = `<b></b><span>${esc(label)}</span><button title="Cancel">✕</button>`;
  t.el.querySelector('button').onclick = () => { t.el.remove(); timers = timers.filter(x => x !== t); };
  $('#timers').append(t.el); timers.push(t); tickTimers();
}
function clearTimers() { timers.forEach(t => t.el.remove()); timers = []; }
function chime() {
  const t = ac.currentTime;
  [880, 1318.5, 1760].forEach((f, i) => { const o = ac.createOscillator(), g = ac.createGain(); o.type = 'sine'; o.frequency.value = f; g.gain.setValueAtTime(0, t + i * .16); g.gain.linearRampToValueAtTime(.18, t + i * .16 + .02); g.gain.exponentialRampToValueAtTime(.0001, t + i * .16 + .6); o.connect(g).connect(ac.destination); o.start(t + i * .16); o.stop(t + i * .16 + .7); });
}
function tickTimers() {
  const now = Date.now();
  for (const t of [...timers]) {
    const left = Math.max(0, Math.ceil((t.end - now) / 1000));
    t.el.querySelector('b').textContent = `${String(Math.floor(left / 3600)).padStart(2, '0')}:${String(Math.floor(left % 3600 / 60)).padStart(2, '0')}:${String(left % 60).padStart(2, '0')}`;
    if (left <= 0) {
      t.el.remove(); timers = timers.filter(x => x !== t); chime();
      const isTimer = /timer$/.test(t.label);
      const msg = isTimer ? `${cap(settings.address)}, your ${t.label} is complete.` : `${cap(settings.address)}, a reminder: ${t.label}.`;
      addMsg('ai', msg); setTimeout(() => speak(msg), 900);
    }
  }
}
setInterval(tickTimers, 500);

// ─── telemetry, weather, news, core status ─────────────────────────────────
const cpuHist = [];
function gauge(sel, v) { const g = $(sel); g.querySelector('.g-fill').style.strokeDashoffset = 314.16 * (1 - v / 100); g.querySelector('b').textContent = v; g.classList.toggle('hot', v > 85); }
function fmtUp(s) { const d = Math.floor(s / 86400), h = Math.floor(s % 86400 / 3600), m = Math.floor(s % 3600 / 60); return `${d ? d + 'D ' : ''}${String(h).padStart(2, '0')}H ${String(m).padStart(2, '0')}M`; }
// Website mode: real browser-side readings (battery, frame rate, threads, device memory, connection).
let fps = 60, fpsFrames = 0, fpsAt = performance.now(), battery = null;
(function fpsLoop(now) { fpsFrames++; if (now - fpsAt >= 1000) { fps = Math.round(fpsFrames * 1000 / (now - fpsAt)); fpsFrames = 0; fpsAt = now; } requestAnimationFrame(fpsLoop); })(performance.now());
navigator.getBattery?.().then(b => { battery = b; }).catch(() => {});
const sessionStart = Date.now();
function webTelemetry() {
  const bat = battery ? Math.round(battery.level * 100) : 100, fp = Math.min(100, Math.round(fps / 60 * 100));
  gauge('#gCpu', bat); gauge('#gMem', fp);
  $('#gCpu small').textContent = battery ? (battery.charging ? 'BATTERY ⚡' : 'BATTERY %') : 'POWER %'; $('#gMem small').textContent = 'RENDER %';
  $('#gCpu').classList.toggle('hot', !!battery && bat < 20 && !battery.charging); $('#gMem').classList.remove('hot');
  const c = navigator.connection;
  $('#sCpu').textContent = `${navigator.hardwareConcurrency || '—'} THREADS`;
  $('#sMem').textContent = navigator.deviceMemory ? `${navigator.deviceMemory}+ GB` : `${fps} FPS`;
  $('#sUp').textContent = fmtUp((Date.now() - sessionStart) / 1000); $('#sHost').textContent = c?.effectiveType ? `WEB · ${c.effectiveType.toUpperCase()}` : 'WEB CLIENT';
  chip('#chipNet', navigator.onLine ? '' : 'warn', navigator.onLine ? 'ONLINE' : 'OFFLINE');
  cpuHist.push(fp); if (cpuHist.length > 48) cpuHist.shift(); HUD.spark($('#spark'), cpuHist);
}
async function telemetry() {
  if (WEB) return webTelemetry();
  try {
    const t = await (await fetch('/api/telemetry')).json();
    gauge('#gCpu', t.cpu); gauge('#gMem', t.mem);
    $('#sCpu').textContent = `${t.cores} THREADS`; $('#sCpu').title = t.cpuModel;
    $('#sMem').textContent = `${t.memUsed} / ${t.memTotal} GB`; $('#sUp').textContent = fmtUp(t.uptime); $('#sHost').textContent = t.host.toUpperCase();
    chip('#chipNet', t.network === 'ONLINE' ? '' : 'warn', t.network);
    cpuHist.push(t.cpu); if (cpuHist.length > 48) cpuHist.shift(); HUD.spark($('#spark'), cpuHist);
  } catch (_) {}
}
function chip(sel, cls, text) { const c = $(sel); c.className = 'chip' + (cls ? ' ' + cls : ''); if (text != null) c.querySelector('b').textContent = text; }

let lastWeather = null;
async function loadWeather() {
  try {
    const w = WEB ? await JarvisWeb.weather(settings.city) : await (await fetch('/api/weather?place=' + encodeURIComponent(settings.city))).json();
    if (!w || w.error || w.temp == null) throw new Error(w?.error || 'no data');
    lastWeather = w;
    if (!$('#wxTemp')) return;
    $('#wxTemp').textContent = w.temp; $('#wxUnit').textContent = w.unit; $('#wxPlace').textContent = w.place.toUpperCase();
    $('#wxCond').textContent = w.condition; $('#wxExtra').textContent = `FEELS ${w.feels}° · WIND ${w.wind} ${w.windUnit.toUpperCase()} · RH ${w.humidity}%`;
    $('#wxDays').innerHTML = w.days.map((d, i) => `<div><b>${i ? new Date(d.date + 'T12:00').toLocaleDateString('en-GB', { weekday: 'short' }).toUpperCase() : 'TODAY'}</b><span>${d.max}° / ${d.min}°</span><small>☂ ${d.rain}%</small></div>`).join('');
  } catch (_) { lastWeather = null; }
}
async function loadNews() {
  try {
    const items = WEB ? await JarvisWeb.news() : await (await fetch('/api/news')).json(); if (!Array.isArray(items) || !items.length) return;
    const inner = $('#tickerInner'); inner.innerHTML = '';
    items.forEach(it => { const s = document.createElement('span'); s.innerHTML = `<em>${esc((it.source || 'WIRE').toUpperCase())}</em>${esc(it.title)}`; s.onclick = () => openLink(it.url); inner.append(s); });
  } catch (_) {}
}
let brain = null;
async function loadBrain(refresh) {
  if (WEB) { brain = null; HUD.core = 'WEB'; chip('#chipCore', '', 'WEB CORE'); return null; }
  try {
    brain = await (await fetch(`/api/brain?model=${encodeURIComponent(settings.model)}${refresh ? '&refresh' : ''}`)).json();
    HUD.core = brain.active ? brain.active.split(':')[0].toUpperCase() : 'AUTONOMOUS';
    chip('#chipCore', brain.active ? '' : (brain.online ? 'warn' : ''), brain.active ? `NEURAL · ${brain.active.toUpperCase()}` : 'AUTONOMOUS');
  } catch (_) { brain = null; }
  return brain;
}

// ─── settings dialog ────────────────────────────────────────────────────────
function fillSettings() {
  $('#setAddress').value = settings.address; $('#setCity').value = settings.city; $('#setVoice').value = settings.voice;
  $('#setFilter').checked = settings.filter; $('#setSens').value = settings.sens;
  const sel = $('#setModel'); sel.querySelectorAll('option.m').forEach(o => o.remove());
  (brain?.list || []).forEach(m => { const o = new Option(`${m.name} · ${(m.size / 1e9).toFixed(1)} GB${m.size > 6e9 ? ' (slow on most laptops)' : ''}`, m.name); o.className = 'm'; sel.add(o); });
  sel.value = settings.model; if (sel.value !== settings.model) sel.value = 'auto';
  const n = $('#coreNote');
  if (WEB) { n.innerHTML = 'You’re using the <b>website version</b>. It answers from Wikipedia, weather and dictionary services right in your browser and speaks with your browser’s best British voice (Microsoft Edge has the natural “Ryan” voice). For the local AI model, PC control and full web search, download the desktop app from the GitHub Releases page.'; return; }
  if (!brain?.online) n.innerHTML = 'Ollama isn’t running, so JARVIS uses his built-in <b>skills &amp; research engine</b>. Install Ollama from ollama.com to unlock the neural core.';
  else if (brain.active) n.innerHTML = `Neural core online: <b>${esc(brain.active)}</b>, running privately on this PC. JARVIS researches the web, then this model writes the reply.`;
  else n.innerHTML = 'Ollama is running, but no model small enough to converse quickly is installed. JARVIS is using his built-in <b>skills &amp; research engine</b>. Install the fast core below for natural conversation.';
  $('#btnPull').hidden = !brain?.online || (brain.list || []).some(m => m.name.startsWith('llama3.2'));
}
$('#btnSettings').onclick = async () => { await loadBrain(true); fillSettings(); $('#settings').showModal(); };
$('#saveSettings').onclick = () => {
  const cityChanged = settings.city !== $('#setCity').value.trim();
  Object.assign(settings, { address: $('#setAddress').value.trim() || 'sir', city: $('#setCity').value.trim(), voice: $('#setVoice').value, filter: $('#setFilter').checked, sens: +$('#setSens').value, model: $('#setModel').value });
  saveSettings(); loadBrain(); if (cityChanged) loadWeather();
};
$('#btnPull').onclick = async () => {
  const bar = $('#pullBar'); bar.hidden = false; $('#btnPull').disabled = true;
  const set = (p, txt) => { bar.querySelector('i').style.width = p + '%'; bar.querySelector('span').textContent = txt; };
  set(0, 'CONTACTING OLLAMA…');
  try {
    const r = await fetch('/api/brain/pull', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({}) });
    const rd = r.body.getReader(), dec = new TextDecoder(); let buf = '';
    for (;;) { const { value, done } = await rd.read(); if (done) break; buf += dec.decode(value, { stream: true }); let i;
      while ((i = buf.indexOf('\n')) >= 0) { const d = JSON.parse(buf.slice(0, i)); buf = buf.slice(i + 1); if (d.error) throw new Error(d.error);
        if (d.total) set(Math.round(d.completed / d.total * 100), `${(d.status || '').toUpperCase()} ${Math.round((d.completed || 0) / d.total * 100)}%`); else set(100, (d.status || '').toUpperCase()); } }
    await loadBrain(true); fillSettings(); set(100, 'NEURAL CORE INSTALLED');
  } catch (e) { set(0, 'FAILED: ' + e.message); }
  $('#btnPull').disabled = false;
};

// ─── controls ───────────────────────────────────────────────────────────────
function syncPills() {
  $('#btnWake').classList.toggle('on', settings.wake); $('#btnWake b').textContent = settings.wake ? 'ON' : 'OFF';
  $('#btnMute').classList.toggle('on', !settings.muted); $('#btnMute b').textContent = settings.muted ? 'OFF' : 'ON';
}
$('#btnWake').onclick = async () => {
  settings.wake = !settings.wake; saveSettings(); syncPills(); setState(HUD.state);
  if (WEB && SR) { if (settings.wake) { if (!rec) nativeListen(true); } else if (rec) { recWanted = false; rec.stop(); } return; }
  if (settings.wake) { try { await openMic(); ears().catch(e => addMsg('err', `Speech engine: ${e.message}`)); chip('#chipEars', 'live', earsReady ? 'WAKE WORD' : 'CALIBRATING'); ears().then(() => settings.wake && chip('#chipEars', 'live', 'WAKE WORD')).catch(() => {}); } catch (e) { addMsg('err', `Microphone unavailable: ${e.message}`); settings.wake = false; syncPills(); } }
  else { if (recording && !manual) stopRec(); chip('#chipEars', '', 'READY'); }
};
$('#btnMute').onclick = () => { settings.muted = !settings.muted; saveSettings(); syncPills(); if (settings.muted) stopSpeaking(); };
$('#btnMic').onclick = tapMic;
$('#composer').onsubmit = e => { e.preventDefault(); const v = $('#input').value; $('#input').value = ''; autosize(); ask(v); };
const autosize = () => { const i = $('#input'); i.style.height = 'auto'; i.style.height = Math.min(120, i.scrollHeight) + 'px'; };
$('#input').addEventListener('input', autosize);
$('#input').addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); $('#composer').requestSubmit(); } });
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && !$('#settings').open) stopSpeaking();
  if (e.code === 'Space' && !/INPUT|TEXTAREA|SELECT|BUTTON/.test(document.activeElement.tagName) && !$('#settings').open) { e.preventDefault(); tapMic(); }
});
document.querySelectorAll('[data-ask]').forEach(b => b.onclick = () => ask(b.dataset.ask));
if (window.jarvisWindow) { $('#winMin').onclick = () => jarvisWindow.minimize(); $('#winMax').onclick = () => jarvisWindow.maximize(); $('#winClose').onclick = () => jarvisWindow.close(); }
else document.querySelectorAll('#winMin,#winMax,#winClose').forEach(b => b.remove());

// ─── boot sequence ──────────────────────────────────────────────────────────
async function boot() {
  const log = $('#bootlog');
  const line = async (label, work, wait = 160) => {
    const row = document.createElement('div'); row.textContent = label.padEnd(34, '.') + ' '; log.append(row);
    let res = 'OK', cls = 'ok';
    try { const r = await work?.(); if (r) [res, cls] = Array.isArray(r) ? r : [r, 'ok']; } catch (_) { res = 'DEGRADED'; cls = 'warn'; }
    const s = document.createElement('span'); s.className = cls; s.textContent = res; row.append(s); await sleep(wait);
  };
  setState('idle'); syncPills();
  const anim = setInterval(() => { HUD.boot = Math.min(1, HUD.boot + .02); }, 30);
  await line('INITIALISING CORE KERNEL', async () => (await detectMode()) ? 'WEB MODE' : 'DESKTOP MODE', 220);
  await line('LOADING SKILL MATRIX', null, 140);
  await line('ESTABLISHING UPLINK', async () => {
    if (WEB) return navigator.onLine ? 'SECURE' : ['OFFLINE', 'warn'];
    const r = await fetch('/api/telemetry'); const t = await r.json(); return t.network === 'ONLINE' ? 'SECURE' : ['OFFLINE', 'warn'];
  });
  await line('NEURAL CORE', async () => { if (WEB) { await loadBrain(); return 'WEB CORE'; } const b = await loadBrain(true); return b?.active ? b.active.toUpperCase() : ['AUTONOMOUS MODE', b?.online ? 'warn' : 'ok']; });
  await line('VOICE SYNTHESIS', async () => WEB ? 'BROWSER EN-GB' : settings.voice === 'system' ? 'SYSTEM' : 'EN-GB NEURAL');
  await line('ATMOSPHERIC SENSORS', async () => { await loadWeather(); return lastWeather ? 'ONLINE' : ['NO SIGNAL', 'warn']; });
  await line('ALL SYSTEMS', null, 400);
  loadNews(); telemetry(); setInterval(telemetry, 2000); setInterval(loadWeather, 20 * 60000); setInterval(loadNews, 15 * 60000); setInterval(() => loadBrain(), 60000);
  const go = async () => {
    $('#boot').classList.add('gone'); clearInterval(anim); HUD.boot = 1;
    const h = new Date().getHours(), pod = h < 5 ? 'evening' : h < 12 ? 'morning' : h < 18 ? 'afternoon' : 'evening';
    let greet = `Good ${pod}, ${settings.address}. All systems are online.`;
    if (lastWeather) greet += ` It's ${lastWeather.temp} degrees in ${lastWeather.short} with ${lastWeather.condition}.`;
    addMsg('ai', greet); speak(greet);
    if (settings.wake) { settings.wake = false; $('#btnWake').click(); }
  };
  await ac.resume().catch(() => {});
  if (ac.state === 'running') go();
  else { const b = $('#bootGo'); b.hidden = false; b.onclick = async () => { await ac.resume(); go(); }; }
}
boot();
