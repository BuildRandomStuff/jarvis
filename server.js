// JARVIS local service: serves the HUD and exposes the on-device brain, voice and web tools.
// Everything listens on 127.0.0.1 only. No API keys are used anywhere.
const http = require('http');
const fs = require('fs');
const path = require('path');
const brain = require('./core/brain');
const web = require('./core/web');
const actions = require('./core/actions');

const root = __dirname;
const mime = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.mjs': 'application/javascript; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.wasm': 'application/wasm' };
const PUBLIC = new Set(['/index.html', '/style.css', '/app.js', '/hud.js', '/webcore.js', '/stt-worker.js', '/vendor/transformers.min.js', '/icon.png']);

function send(res, status, body, type = 'application/json') {
  res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store' }); res.end(body);
}
const json = (res, obj, status = 200) => send(res, status, JSON.stringify(obj));
function readBody(req) {
  return new Promise((resolve, reject) => {
    let raw = ''; req.on('data', c => { raw += c; if (raw.length > 2e6) req.destroy(); });
    req.on('end', () => { try { resolve(raw ? JSON.parse(raw) : {}); } catch (e) { reject(e); } }); req.on('error', reject);
  });
}

// ── British neural voice (Microsoft "Ryan", en-GB) via the free Edge read-aloud service ──
let MsEdgeTTS, OUTPUT_FORMAT;
try { ({ MsEdgeTTS, OUTPUT_FORMAT } = require('msedge-tts')); } catch (_) {}
async function synthesise(text, voice = 'en-GB-RyanNeural') {
  if (!MsEdgeTTS) throw new Error('Neural voice module missing');
  const tts = new MsEdgeTTS();
  await tts.setMetadata(voice, OUTPUT_FORMAT.AUDIO_24KHZ_96KBITRATE_MONO_MP3);
  const safe = text.replace(/[<>&]/g, c => ({ '<': ' less than ', '>': ' greater than ', '&': ' and ' }[c])).slice(0, 2500);
  const { audioStream } = tts.toStream(safe, { rate: '-3%', pitch: '-4Hz' });
  return await new Promise((resolve, reject) => {
    const chunks = []; const timer = setTimeout(() => reject(new Error('Voice service timed out')), 20000);
    audioStream.on('data', c => chunks.push(c));
    audioStream.on('end', () => { clearTimeout(timer); try { tts.close(); } catch (_) {} const b = Buffer.concat(chunks); b.length ? resolve(b) : reject(new Error('No audio returned')); });
    audioStream.on('error', e => { clearTimeout(timer); reject(e); });
  });
}

function handler(req, res) {
  const url = new URL(req.url, 'http://localhost');
  const p = url.pathname;
  (async () => {
    if (req.method === 'POST' && p === '/api/chat') {
      const { message = '', context = {} } = await readBody(req);
      res.writeHead(200, { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-store' });
      const emit = ev => { try { res.write(JSON.stringify(ev) + '\n'); } catch (_) {} };
      try {
        const out = await brain.handle(String(message).slice(0, 2000), context, emit);
        emit({ type: 'done', ...out });
      } catch (e) { emit({ type: 'error', text: e.message || 'Internal fault.' }); }
      return res.end();
    }
    if (req.method === 'POST' && p === '/api/speak') {
      const { text = '', voice } = await readBody(req);
      try { const audio = await synthesise(String(text), voice); return send(res, 200, audio, 'audio/mpeg'); }
      catch (e) { return json(res, { error: e.message }, 503); }
    }
    if (p === '/api/telemetry') return json(res, actions.telemetry());
    if (p === '/api/brain') {
      const m = await brain.ollamaModels(url.searchParams.has('refresh'));
      const pref = url.searchParams.get('model') || 'auto';
      return json(res, { ...m, active: await brain.chooseModel(pref), recommended: brain.FAST_MODEL });
    }
    if (req.method === 'POST' && p === '/api/brain/pull') {
      const { model } = await readBody(req);
      res.writeHead(200, { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-store' });
      try { await brain.pullModel(model || brain.FAST_MODEL, d => res.write(JSON.stringify(d) + '\n')); res.write(JSON.stringify({ status: 'success' }) + '\n'); }
      catch (e) { res.write(JSON.stringify({ error: e.message }) + '\n'); }
      return res.end();
    }
    if (p === '/api/weather') { try { return json(res, await web.weather(url.searchParams.get('place') || '')); } catch (e) { return json(res, { error: e.message }, 502); } }
    if (p === '/api/news') { try { return json(res, await web.news(url.searchParams.get('topic') || '', 12)); } catch (e) { return json(res, { error: e.message }, 502); } }
    if (req.method === 'POST' && p === '/api/open') {
      const { url: target } = await readBody(req);
      try { return json(res, { url: actions.openUrl(target) }); } catch (e) { return json(res, { error: e.message }, 400); }
    }

    // static files (explicit allow-list)
    const file = p === '/' ? '/index.html' : decodeURIComponent(p);
    if (!PUBLIC.has(file)) return send(res, 404, 'Not found', 'text/plain');
    const target = path.join(root, file);
    if (!fs.existsSync(target)) return send(res, 404, 'Not found', 'text/plain');
    send(res, 200, fs.readFileSync(target), mime[path.extname(target)] || 'application/octet-stream');
  })().catch(e => { try { json(res, { error: e.message }, 500); } catch (_) {} });
}

// Starts on the first free port from 4317 and resolves with that port.
function startServer(host = '127.0.0.1', dataDir) {
  if (dataDir) brain.setDataDir(dataDir); else brain.setDataDir(path.join(root, 'data'));
  return new Promise((resolve, reject) => {
    let port = 4317;
    const server = http.createServer(handler);
    server.on('error', e => { if (e.code === 'EADDRINUSE' && port < 4340) server.listen(++port, host); else reject(e); });
    server.on('listening', () => { console.log(`JARVIS online at http://${host}:${port}`); brain.warmUp(); resolve(port); });
    server.listen(port, host);
  });
}

if (require.main === module) startServer();
module.exports = { startServer };
