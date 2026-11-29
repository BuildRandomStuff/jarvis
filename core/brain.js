// ──────────────────────────────────────────────────────────────────────────────
// JARVIS Core — a hybrid intelligence that runs entirely on this PC.
//
//  1. Skill engine   — instant, offline-capable handling of commands
//                      (time, maths, units, timers, apps, sites, media, memory…)
//  2. Research engine — searches the web, reads pages and Wikipedia, and
//                      extracts the most relevant sentences to answer a question.
//  3. Neural core    — if a local language model is installed through Ollama,
//                      it writes the final answer from what the research found.
//                      Nothing is sent to OpenAI or any paid API.
// ──────────────────────────────────────────────────────────────────────────────
const fs = require('fs');
const path = require('path');
const web = require('./web');
const act = require('./actions');

const OLLAMA = 'http://127.0.0.1:11434';
const FAST_MODEL = 'llama3.2:3b';

// ─── persistent memory ───────────────────────────────────────────────────────
let dataDir = path.join(__dirname, '..', 'data');
let mem = { notes: [], name: '' };
function setDataDir(dir) { dataDir = dir; try { mem = { ...mem, ...JSON.parse(fs.readFileSync(path.join(dataDir, 'memory.json'), 'utf8')) }; } catch (_) {} }
function saveMem() { try { fs.mkdirSync(dataDir, { recursive: true }); fs.writeFileSync(path.join(dataDir, 'memory.json'), JSON.stringify(mem, null, 2)); } catch (_) {} }

let lastResults = []; // for "open the first result"

const pick = a => a[Math.floor(Math.random() * a.length)];
const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
const clean = s => s.replace(/^(hey |ok(ay)? |hi |hello )?(jarvis)[,.!]?\s*/i, '').replace(/\s*(please|for me|jarvis)[.!?]*$/i, '').trim();

// ─── neural core (Ollama) ────────────────────────────────────────────────────
let modelsCache = { at: 0, list: [], online: false };
async function ollamaModels(force) {
  if (!force && Date.now() - modelsCache.at < 15000) return modelsCache;
  try {
    const ctrl = new AbortController(); const t = setTimeout(() => ctrl.abort(), 1500);
    const r = await fetch(`${OLLAMA}/api/tags`, { signal: ctrl.signal }); clearTimeout(t);
    const d = await r.json();
    modelsCache = { at: Date.now(), online: true, list: (d.models || []).map(m => ({ name: m.name, size: m.size, params: m.details?.parameter_size || '' })) };
  } catch (_) { modelsCache = { at: Date.now(), online: false, list: [] }; }
  return modelsCache;
}
// "auto" = smallest installed model under ~6 GB (anything larger is too slow to converse with on most laptops).
async function chooseModel(pref) {
  const { online, list } = await ollamaModels();
  if (!online || pref === 'off') return null;
  if (pref && pref !== 'auto') return list.find(m => m.name === pref) ? pref : null;
  const fast = list.filter(m => m.size < 6e9 && !/embed/i.test(m.name)).sort((a, b) => a.size - b.size).reverse();
  return fast[0]?.name || null;
}

function persona(ctx) {
  const now = new Date();
  return `You are JARVIS, a highly capable personal AI running locally on the user's computer. You speak with polished British-English phrasing, calm confidence and a dry, understated wit. Address the user as "${ctx.address}" occasionally — not in every sentence.${mem.name ? ` The user's name is ${mem.name}.` : ''}
Rules:
- Answer the substance first, in one to four sentences unless detail is requested. Your replies are read aloud, so avoid lists, markdown, URLs and emoji.
- When WEB RESEARCH is provided, it is fresh and trustworthy: answer directly from it, especially the MOST RELEVANT FINDINGS, even if it concerns events after your training. If the research does not explicitly state the answer, say you couldn't confirm it — never guess names, numbers, scores or dates.
- The only things you can actually do are: search the web, check weather and news, open apps and websites, play music on YouTube or Spotify, control volume and media, lock the PC, set timers and reminders, and remember notes. Never offer anything else (no ordering, booking, emailing or purchasing).
- Never open with "Certainly" or "How can I help". Never claim to have done something you have not done.
- Do not claim to be from any film or company, and do not imitate any actor.
Current local time: ${now.toLocaleString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' })}.${mem.notes.length ? `\nThings the user asked you to remember: ${mem.notes.map(n => n.text).join('; ')}.` : ''}`;
}

async function neural(model, ctx, message, research, emit) {
  const messages = [{ role: 'system', content: persona(ctx) }, ...ctx.history.slice(-8)];
  messages.push({ role: 'user', content: research ? `WEB RESEARCH (retrieved just now):\n${research}\n\nUSER: ${message}` : message });
  const r = await fetch(`${OLLAMA}/api/chat`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ model, messages, stream: true, think: false, keep_alive: '60m', options: { temperature: research ? 0.2 : 0.6, num_ctx: 2048, num_predict: 180 } }) });
  if (!r.ok) throw new Error(`Neural core error ${r.status}`);
  let full = '', buf = '';
  const dec = new TextDecoder();
  for await (const chunk of r.body) {
    buf += dec.decode(chunk, { stream: true });
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
      if (!line) continue;
      const d = JSON.parse(line);
      if (d.error) throw new Error(d.error);
      const piece = d.message?.content || '';
      if (piece) { full += piece; emit({ type: 'token', text: piece }); }
    }
  }
  return full.trim();
}

// ─── maths ───────────────────────────────────────────────────────────────────
function evaluate(expr) {
  const s = expr.toLowerCase()
    .replace(/,(?=\d{3})/g, '')
    .replace(/\bsquare root of\b/g, 'sqrt ').replace(/\bcube root of\b/g, 'cbrt ')
    .replace(/\bmultiplied by\b|\btimes\b|×|\bx\b(?=\s*[\d(])/g, '*').replace(/\bdivided by\b|\bover\b|÷/g, '/')
    .replace(/\bplus\b|\band\b/g, '+').replace(/\bminus\b|\bless\b/g, '-').replace(/\bto the power of\b|\braised to\b/g, '^')
    .replace(/\bsquared\b/g, '^2').replace(/\bcubed\b/g, '^3').replace(/\bmod(ulo)?\b/g, '%').replace(/\bthe\b/g, '').replace(/[?=]/g, '').trim();
  const tokens = s.match(/\d*\.?\d+(e[+-]?\d+)?|[a-z]+|[-+*/^%()]/g);
  if (!tokens || tokens.join('').length < s.replace(/\s+/g, '').length) throw new Error('unparsable');
  let i = 0;
  const F = { sqrt: Math.sqrt, cbrt: Math.cbrt, sin: x => Math.sin(x * Math.PI / 180), cos: x => Math.cos(x * Math.PI / 180), tan: x => Math.tan(x * Math.PI / 180), log: Math.log10, ln: Math.log, abs: Math.abs, round: Math.round, floor: Math.floor, ceil: Math.ceil };
  const C = { pi: Math.PI, e: Math.E };
  const peek = () => tokens[i], next = () => tokens[i++];
  function prim() {
    const t = next();
    if (t === undefined) throw new Error('end');
    if (t === '(') { const v = add(); if (next() !== ')') throw new Error(')'); return v; }
    if (t === '-') return -pow();
    if (t === '+') return pow();
    if (/^\d|^\./.test(t)) return parseFloat(t);
    if (F[t]) return F[t](pow());
    if (t in C) return C[t];
    throw new Error('token ' + t);
  }
  function pow() { let b = prim(); if (peek() === '^') { next(); b = Math.pow(b, pow()); } return b; }
  function mul() { let v = pow(); while (['*', '/', '%'].includes(peek())) { const o = next(), r = pow(); v = o === '*' ? v * r : o === '/' ? v / r : v % r; } return v; }
  function add() { let v = mul(); while (['+', '-'].includes(peek())) { const o = next(), r = mul(); v = o === '+' ? v + r : v - r; } return v; }
  const v = add();
  if (i < tokens.length || !isFinite(v)) throw new Error('bad');
  return v;
}
const fmt = n => Math.abs(n) >= 1e15 || (Math.abs(n) < 1e-6 && n !== 0) ? n.toExponential(4) : (+n.toFixed(6)).toLocaleString('en-GB', { maximumFractionDigits: 6 });

// ─── unit conversion ─────────────────────────────────────────────────────────
const UNITS = {
  length: { mm: .001, millimetre: .001, millimeter: .001, cm: .01, centimetre: .01, centimeter: .01, m: 1, metre: 1, meter: 1, km: 1000, kilometre: 1000, kilometer: 1000, in: .0254, inch: .0254, inches: .0254, ft: .3048, foot: .3048, feet: .3048, yd: .9144, yard: .9144, mi: 1609.344, mile: 1609.344, 'nautical mile': 1852 },
  mass: { mg: 1e-6, g: .001, gram: .001, kg: 1, kilogram: 1, kilo: 1, lb: .45359237, lbs: .45359237, pound: .45359237, oz: .0283495, ounce: .0283495, stone: 6.35029, st: 6.35029, ton: 907.185, tonne: 1000 },
  volume: { ml: .001, millilitre: .001, milliliter: .001, l: 1, litre: 1, liter: 1, gallon: 3.78541, 'uk gallon': 4.54609, 'imperial gallon': 4.54609, quart: .946353, pint: .473176, 'uk pint': .568261, cup: .24, 'fl oz': .0295735, 'fluid ounce': .0295735, tablespoon: .0147868, teaspoon: .00492892 },
  speed: { mph: .44704, 'miles per hour': .44704, kph: 1 / 3.6, 'km/h': 1 / 3.6, kmh: 1 / 3.6, 'kilometres per hour': 1 / 3.6, 'kilometers per hour': 1 / 3.6, 'm/s': 1, 'metres per second': 1, knot: .514444, knots: .514444 },
  data: { byte: 1, bytes: 1, kb: 1e3, kilobyte: 1e3, mb: 1e6, megabyte: 1e6, gb: 1e9, gigabyte: 1e9, tb: 1e12, terabyte: 1e12 }
};
const TEMP = { c: 'C', celsius: 'C', centigrade: 'C', f: 'F', fahrenheit: 'F', k: 'K', kelvin: 'K' };
function unitKey(u) { u = u.toLowerCase().replace(/^degrees?\s+/, '').trim(); return u.replace(/(es|s)$/, '') in TEMP || u in TEMP ? u : u; }
function convert(val, from, to) {
  const f = unitKey(from), t = unitKey(to);
  const tf = TEMP[f] || TEMP[f.replace(/s$/, '')], tt = TEMP[t] || TEMP[t.replace(/s$/, '')];
  if (tf && tt) {
    const c = tf === 'C' ? val : tf === 'F' ? (val - 32) * 5 / 9 : val - 273.15;
    return tt === 'C' ? c : tt === 'F' ? c * 9 / 5 + 32 : c + 273.15;
  }
  for (const table of Object.values(UNITS)) {
    const a = table[f] ?? table[f.replace(/s$/, '')] ?? table[f.replace(/es$/, '')];
    const b = table[t] ?? table[t.replace(/s$/, '')] ?? table[t.replace(/es$/, '')];
    if (a && b) return val * a / b;
  }
  return null;
}

// ─── durations ───────────────────────────────────────────────────────────────
const WORDNUM = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, fifteen: 15, twenty: 20, thirty: 30, forty: 40, 'forty-five': 45, fifty: 50, sixty: 60, ninety: 90, half: .5 };
function duration(text) {
  let secs = 0, found = false;
  const re = /(\d+(?:\.\d+)?|a|an|one|two|three|four|five|six|seven|eight|nine|ten|fifteen|twenty|thirty|forty-five|forty|fifty|sixty|ninety|half an?)\s*(seconds?|secs?|s\b|minutes?|mins?|m\b|hours?|hrs?|h\b)/gi;
  for (const m of text.matchAll(re)) {
    const n = /^half/i.test(m[1]) ? .5 : WORDNUM[m[1].toLowerCase()] ?? parseFloat(m[1]);
    const u = m[2].toLowerCase()[0];
    secs += n * (u === 's' ? 1 : u === 'm' ? 60 : 3600); found = true;
  }
  if (/half an hour/i.test(text) && !found) { secs = 1800; found = true; }
  return found ? Math.round(secs) : null;
}
const sayDuration = s => { const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), x = s % 60; return [h && `${h} hour${h > 1 ? 's' : ''}`, m && `${m} minute${m > 1 ? 's' : ''}`, x && `${x} second${x > 1 ? 's' : ''}`].filter(Boolean).join(' and '); };

// ─── extractive research (works with no language model at all) ──────────────
const STOP = new Set('a an the is are was were be been of to in on at for by with about from as and or but what who whom whose which when where why how do does did can could should would will i you me my your it its this that these those tell please there their them they he she his her much many long old jarvis give find out know any some'.split(' '));
const IRREG = { sank: 'sink', sunk: 'sink', born: 'bear', died: 'die', built: 'build', won: 'win', wrote: 'write', written: 'write', invented: 'invent', made: 'make', began: 'begin', ran: 'run', went: 'go', found: 'find', founded: 'found', tallest: 'tall', taller: 'tall', height: 'tall', high: 'tall', highest: 'tall' };
const stem = w => IRREG[w] || (w.length > 5 ? w.replace(/(ing|edly|ed|ies|es|s)$/, '') : w.length > 3 ? w.replace(/s$/, '') : w);
const terms = s => (s.toLowerCase().match(/[a-z0-9]+/g) || []).filter(w => !STOP.has(w) && w.length > 1).map(stem);
function extract(question, docs, n = 3) {
  const q = new Set(terms(question));
  const ql = question.toLowerCase();
  const wantsNumber = /\b(how (many|much|old|tall|far|long|big|high|heavy|fast)|when|what year|population|price|cost|height)\b/.test(ql);
  const bonus = /^when|what year/.test(ql) ? /\b(1[0-9]{3}|20[0-9]{2})\b|\b(january|february|march|april|may|june|july|august|september|october|november|december)\b/i
    : /how (tall|high|big|long|far)/.test(ql) ? /\d[\d,.]*\s*(m|metres?|meters?|ft|feet|km|kilometres?|kilometers?|miles?|inches)\b/i
    : /how (old)/.test(ql) ? /\b\d+\s*(years?|yrs?)\b|\bborn\b/i
    : /how (heavy)|weigh/.test(ql) ? /\d[\d,.]*\s*(kg|tonnes?|tons?|pounds?|lbs?)\b/i
    : /how (much|many)|population|price|cost/.test(ql) ? /\d/ : null;
  const cands = [];
  docs.forEach((d, di) => (d.text.match(/[^.!?\n]+[.!?]/g) || []).forEach((s, si) => {
    s = s.trim();
    s = s.replace(/^.*?(From Wikipedia, the free encyclopedia|Skip to (main )?content)\s*/i, '').replace(/^\d+\s+/, '').replace(/\s*…\s*Read more$/i, '').trim();
    if (s.length < 30 || s.length > 320 || /cookie|subscribe|sign up|javascript|click here|all rights reserved|disambiguation|our expert|affiliate|newsletter|advertis/i.test(s)) return;
    const w = terms(s); if (!w.length) return;
    let hit = 0; const seen = new Set();
    for (const t of w) if (q.has(t) && !seen.has(t)) { hit++; seen.add(t); }
    let score = hit / Math.sqrt(q.size || 1) + (bonus && bonus.test(s) ? 1 : wantsNumber && /\d/.test(s) ? .3 : 0) + (d.weight || 0) * .5 - Math.min(si, 20) * .01 - di * .03;
    if (wantsNumber && bonus && !bonus.test(s)) score -= .5;
    if (hit) cands.push({ s, score, di, si });
  }));
  cands.sort((a, b) => b.score - a.score);
  const out = [];
  for (const c of cands) {
    if (out.length && c.score < out[0].score * .8) break;
    const ct = terms(c.s);
    if (out.some(o => o.s === c.s || terms(o.s).filter(t => ct.includes(t)).length > ct.length * .5)) continue;
    out.push(c); if (out.length >= n) break;
  }
  return out.map(o => o.s.replace(/\[\d+\]|\[[a-z]\]/g, '').replace(/\s+'s\b/g, "'s").trim()).join(' ');
}

async function research(question, emit, { deep = true } = {}) {
  const q = question.replace(/\?+$/, '');
  const subject = (q.match(/^(?:who|what)\s+(?:is|was|are|were)\s+(?:a |an |the )?(.{2,60})$/i) || q.match(/^(?:tell me (?:about|more about)|explain|what do you know about)\s+(.{2,60})$/i) || [])[1];
  emit({ type: 'status', text: `Searching the web — “${q.slice(0, 70)}”` });
  let [results, wiki] = await Promise.all([
    web.search(q).catch(() => []),
    subject ? web.wikipedia(subject).catch(() => null) : Promise.resolve(null)
  ]);
  lastResults = results;
  let wikiHit = wiki;
  if (!wikiHit && results.length < 3) wikiHit = await web.wikipedia(q).catch(() => null);
  wiki = wikiHit;
  const docs = [];
  if (wiki) docs.push({ text: wiki.extract, weight: 1.2, title: wiki.title, url: wiki.url });
  results.forEach(r => r.snippet && docs.push({ text: r.snippet.replace(/^\w{3} \d{1,2}, \d{4} [-—·] /, ''), weight: .35, title: r.title, url: r.url }));
  if (wiki && results.length < 3) {
    emit({ type: 'status', text: `Reading Wikipedia — ${wiki.title}` });
    const full = await web.readPage(wiki.url, 9000).catch(() => '');
    if (full) docs.push({ text: full, weight: .6, title: wiki.title, url: wiki.url });
  }
  if (deep && results.length) {
    const top = results.filter(r => !/youtube\.com|reddit\.com|facebook\.com|instagram\.com|tiktok\.com|x\.com|twitter\.com/.test(r.url)).slice(0, 2);
    if (top.length) emit({ type: 'status', text: `Reading ${top.map(r => new URL(r.url).hostname.replace(/^www\./, '')).join(' and ')}` });
    const pages = await Promise.all(top.map(r => web.readPage(r.url).then(text => ({ text, weight: 0, title: r.title, url: r.url })).catch(() => null)));
    pages.filter(Boolean).forEach(p => docs.push(p));
  }
  const sources = [], seen = new Set();
  const norm = u => u.replace(/^https?:\/\/(www\.)?/, '').replace(/[#?].*$/, '').replace(/\/$/, '').toLowerCase();
  if (wiki) { sources.push({ title: `Wikipedia — ${wiki.title}`, url: wiki.url }); seen.add(norm(wiki.url)); }
  results.forEach(r => { if (sources.length < 5 && !seen.has(norm(r.url))) { seen.add(norm(r.url)); sources.push({ title: r.title, url: r.url }); } });
  return { docs, sources, wiki, results };
}

// ─── personality bank (used when no neural core is installed) ───────────────
const LINES = {
  greet: a => [`Good ${partOfDay()}, ${a}. All systems are running smoothly.`, `Hello, ${a}. Ready when you are.`, `At your service, ${a}.`, `Good ${partOfDay()}. I trust things are going well, ${a}.`],
  howAreYou: a => [`Running at full capacity, ${a}. Thank you for asking.`, `All systems nominal. Slightly bored, if I'm honest.`, `Quite well, ${a}. No fires to put out yet.`],
  thanks: a => [`You're welcome, ${a}.`, `My pleasure.`, `Always, ${a}.`, `Happy to help.`],
  identity: a => [`I'm JARVIS, your personal assistant. I run locally on this machine: I can search the web, check the weather and news, open apps and websites, control media, set timers and remember things for you.`],
  joke: () => ['I would tell you a UDP joke, but you might not get it.', 'There are ten kinds of people in the world: those who understand binary and those who don’t.', 'I asked the cloud for a joke. It timed out.', 'Why did the robot go on holiday? To recharge its batteries. I apologise for that one.', 'A SQL query walks into a bar, approaches two tables and asks: may I join you?', 'I’d make a joke about my processor, but it’s a little single-threaded.'],
  unsure: a => [`I'm not entirely sure how to help with that one, ${a}. Try asking me a question, or tell me to search the web for it.`, `That's outside what I can manage on my own, ${a}. I can look it up if you say “search for” followed by the topic.`]
};
function partOfDay() { const h = new Date().getHours(); return h < 12 ? 'morning' : h < 18 ? 'afternoon' : 'evening'; }

// ─── main entry ──────────────────────────────────────────────────────────────
async function handle(raw, ctx, emit) {
  ctx = { address: 'sir', homeCity: '', model: 'auto', history: [], ...ctx };
  const a = ctx.address || 'sir';
  const text = clean(raw.trim());
  const t = text.toLowerCase().replace(/[’]/g, "'");
  const say = (msg, extra = {}) => ({ text: msg, ...extra });
  let m;

  if (!t) return say(pick(LINES.greet(a)));

  // ── memory ──
  if ((m = t.match(/^(?:call me|my name is)\s+([a-z][a-z' -]{0,30})$/i))) { mem.name = cap(text.slice(text.length - m[1].length)); saveMem(); return say(`Very good. I'll remember that, ${mem.name}.`); }
  if ((m = text.match(/^(?:remember|note|make a note|take a note)(?: that| to)?[:,]?\s+(.{3,})$/i))) { mem.notes.push({ text: m[1].replace(/[.]$/, ''), at: Date.now() }); saveMem(); return say(pick([`Noted, ${a}.`, `Committed to memory.`, `I'll remember that.`])); }
  if (/^(what do you remember|what did i (tell|ask) you to remember|read (me )?my notes|my notes|what are my notes)/.test(t)) return say(mem.notes.length ? `You asked me to remember: ${mem.notes.map(n => n.text).join('; ')}.` : `My notes are empty, ${a}.`);
  if (/^(forget everything|clear (your|my) (memory|notes)|delete (all )?(my )?notes)/.test(t)) { mem.notes = []; saveMem(); return say(`Memory wiped, ${a}. Clean slate.`); }
  if (/^(what'?s|what is) my name/.test(t)) return say(mem.name ? `You're ${mem.name}, of course.` : `You haven't told me yet. Say “my name is” and I'll remember.`);

  // ── timers & reminders ──
  if (/\b(timer|remind me|alarm|countdown)\b/.test(t) && !/\b(cancel|stop|clear)\b/.test(t)) {
    const secs = duration(t);
    if (secs) {
      const what = (text.match(/remind me (?:to|about) (.+?)(?: in \d| in an?| in half|$)/i) || text.match(/remind me in .+? to (.+)$/i) || [])[1];
      return say(what ? `Reminder set. I'll remind you to ${what.replace(/[.!]$/, '')} in ${sayDuration(secs)}.` : `Timer set for ${sayDuration(secs)}.`, { actions: [{ kind: 'timer', seconds: secs, label: what || `${sayDuration(secs)} timer` }] });
    }
  }
  if (/^(cancel|stop|clear) (the |all |my )?(timers?|reminders?|alarms?)/.test(t)) return say('All timers cancelled.', { actions: [{ kind: 'cancelTimers' }] });

  // ── time / date ──
  if (/^(what'?s |what is |tell me )?(the )?(current )?time( is it)?( now)?\??$|^what time is it/.test(t)) return say(`It's ${new Date().toLocaleTimeString('en-GB', { hour: 'numeric', minute: '2-digit', hour12: true })}, ${a}.`);
  if (/^(what'?s |what is )?(today'?s |the )?(date|day)( today| is it( today)?)?\??$|^what day is (it|today)/.test(t)) return say(`Today is ${new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}.`);

  // ── media / system ──
  if (/^(mute|unmute)( the)?( volume| sound| audio)?$/.test(t)) { act.mediaKey('mute'); return say(t.startsWith('un') ? 'Sound restored.' : 'Muted.'); }
  if ((m = t.match(/^(?:turn (?:the )?(?:volume|sound|it) (up|down)|(?:volume|sound) (up|down)|(increase|raise|lower|decrease|reduce) (?:the )?(?:volume|sound))(?: by (\d+))?/))) {
    const up = /up|increase|raise/.test(m[1] || m[2] || m[3]); act.mediaKey(up ? 'volume up' : 'volume down', m[4] ? Math.ceil(+m[4] / 2) : 5);
    return say(up ? 'Turning it up.' : 'Bringing it down.');
  }
  if (/^(pause|resume|play)( the)?( music| song| track| video| media)?$/.test(t)) { act.mediaKey('playpause'); return say(t.startsWith('pause') ? 'Paused.' : 'Playing.'); }
  if (/^(next|skip)( the)?( song| track)?$/.test(t)) { act.mediaKey('next'); return say('Skipping ahead.'); }
  if (/^(previous|last|go back)( song| track)$/.test(t)) { act.mediaKey('previous'); return say('Going back.'); }
  if (/^lock (the |my )?(computer|pc|screen|workstation)$/.test(t)) { act.lockScreen(); return say(`Locking the workstation, ${a}.`); }
  if (/(system (status|diagnostics|report|check)|run (a )?diagnostics|how'?s (my|the) (computer|pc|system)|cpu (usage|load)|memory usage|ram usage)/.test(t)) {
    const s = act.telemetry(); act.telemetry();
    const up = sayDuration(Math.floor(s.uptime / 60) * 60) || 'under a minute';
    return say(`Diagnostics complete. Processor load is ${s.cpu}% across ${s.cores} threads, memory is at ${s.mem}% — ${s.memUsed} of ${s.memTotal} gigabytes — and the network is ${s.network.toLowerCase()}. The system has been up for ${up}.${s.mem > 85 ? ` Memory is running rather tight, ${a}.` : ''}`);
  }

  // ── open / play ──
  if ((m = text.match(/^(?:play|put on)\s+(.+?)(?:\s+on\s+(youtube|spotify))?$/i)) && !/^(a |some )?(game|joke)/i.test(m[1])) {
    const q = m[1], where = (m[2] || 'youtube').toLowerCase();
    if (where === 'spotify') { act.openUrl(`https://open.spotify.com/search/${encodeURIComponent(q)}`); return say(`Searching Spotify for ${q}.`); }
    act.openUrl(`https://www.youtube.com/results?search_query=${encodeURIComponent(q)}`); return say(`Pulling up ${q} on YouTube.`);
  }
  if ((m = text.match(/^(?:open|launch|start|run|bring up|pull up|go to|navigate to|show me)\s+(.+)$/i))) {
    const target = m[1].replace(/[.!?]+$/, '');
    if (/^(the )?(first|top|second|third|1st|2nd|3rd) (result|link|one)|^(it|that|that link)$/i.test(target)) {
      const idx = /second|2nd/i.test(target) ? 1 : /third|3rd/i.test(target) ? 2 : 0;
      if (!lastResults[idx]) return say(`There's nothing to open yet, ${a}. Ask me to search for something first.`);
      act.openUrl(lastResults[idx].url); return say(`Opening ${lastResults[idx].title}.`);
    }
    try { const app = act.openApp(target); if (app) return say(pick([`Opening ${app}.`, `${cap(app)}, coming up.`, `Launching ${app}.`])); } catch (e) { return say(e.message); }
    const site = act.resolveSite(target);
    if (site) { const url = act.openUrl(site); return say(`Opening ${target.replace(/^the /i, '')}.`, { sources: [{ title: target, url }] }); }
    if (/^(the )?(weather|news)/i.test(target)) { /* fall through to weather/news skills */ }
    else {
      emit({ type: 'status', text: `Locating “${target}”` });
      const r = (await web.search(target).catch(() => []))[0];
      if (r) { act.openUrl(r.url); return say(`Opening ${r.title}.`, { sources: [{ title: r.title, url: r.url }] }); }
      return say(`I couldn't find ${target}, ${a}.`);
    }
  }

  // ── daily briefing ──
  if (/\b(daily briefing|morning briefing|my briefing|brief me|briefing|morning report|status report)\b/.test(t)) {
    emit({ type: 'status', text: 'Compiling briefing — weather, headlines, schedule' });
    const [w, items] = await Promise.all([web.weather(ctx.homeCity || '').catch(() => null), web.news('', 5).catch(() => [])]);
    const now = new Date();
    let msg = `Good ${partOfDay()}, ${a}. It's ${now.toLocaleTimeString('en-GB', { hour: 'numeric', minute: '2-digit', hour12: true })} on ${now.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}.`;
    if (w) msg += ` In ${w.short} it's ${w.temp} degrees with ${w.condition}, heading for a high of ${w.days[0].max}${w.days[0].rain >= 40 ? `, and a ${w.days[0].rain}% chance of rain` : ''}.`;
    if (items.length) msg += ` In the headlines: ${items.slice(0, 3).map(i => i.title).join('. ')}.`;
    if (mem.notes.length) msg += ` You also asked me to remember: ${mem.notes.slice(-2).map(n => n.text).join('; ')}.`;
    if (items.length) lastResults = items;
    return say(msg, { cards: [...(w ? [{ kind: 'weather', data: w }] : []), ...(items.length ? [{ kind: 'news', data: items }] : [])] });
  }

  // ── weather ──
  if (/\b(weather|forecast|temperature outside|rain(ing)?|snow(ing)?|umbrella|how (hot|cold|warm) is it|is it (hot|cold|warm|sunny))\b/.test(t) && !/\b(history|science|climate change|why does)\b/.test(t)) {
    const place = (text.match(/\b(?:in|for|at)\s+([A-Za-z][A-Za-z .'-]{1,40}?)(?:\s+(?:today|tomorrow|this week|right now|now|tonight))?\??$/i) || [])[1] || ctx.homeCity || '';
    emit({ type: 'status', text: `Contacting weather satellites${place ? ` — ${place}` : ''}` });
    try {
      const w = await web.weather(place);
      const tomorrow = /tomorrow/.test(t), d = w.days[tomorrow ? 1 : 0];
      let msg = tomorrow
        ? `Tomorrow in ${w.short}: ${d.condition}, a high of ${d.max} and a low of ${d.min} degrees, with a ${d.rain}% chance of rain.`
        : `It's currently ${w.temp} degrees in ${w.short} with ${w.condition}${w.feels !== w.temp ? `, feeling like ${w.feels}` : ''}. Today's high is ${d.max} with a ${d.rain}% chance of rain.`;
      if (/umbrella|rain/.test(t)) msg += d.rain >= 50 ? ` I'd take an umbrella, ${a}.` : d.rain >= 25 ? ' An umbrella wouldn’t hurt.' : ' You should stay dry.';
      return say(msg, { cards: [{ kind: 'weather', data: w }] });
    } catch (e) { return say(`I couldn't reach the weather service: ${e.message}`); }
  }

  // ── news ──
  if (/\b(news|headlines|what'?s happening( in the world)?|latest on)\b/.test(t) && !/\bnewspaper|news anchor\b/.test(t)) {
    const topic = (text.match(/\b(?:news|headlines)\s+(?:about|on|for|regarding|from)\s+(.+?)\??$/i) || text.match(/\blatest on\s+(.+?)\??$/i) || text.match(/^(?:what'?s the )?(?:latest )?(.+?)\s+news\??$/i) || [])[1];
    const tp = topic && !/^(the|today'?s|latest|top|world|some|any)$/i.test(topic) ? topic.replace(/^the /i, '') : '';
    emit({ type: 'status', text: `Scanning news feeds${tp ? ` — ${tp}` : ''}` });
    try {
      const items = await web.news(tp, 6);
      if (!items.length) return say(`Nothing turned up${tp ? ` on ${tp}` : ''}, ${a}.`);
      lastResults = items.map(i => ({ title: i.title, url: i.url }));
      return say(`Here are the top ${tp ? `${tp} ` : ''}headlines. ${items.slice(0, 3).map(i => i.title + (i.source ? `, from ${i.source}` : '')).join('. ')}.`, { cards: [{ kind: 'news', data: items }], speak: `Top headlines${tp ? ` on ${tp}` : ''}. ${items.slice(0, 3).map(i => i.title).join('. ')}.` });
    } catch (e) { return say(`The news feeds aren't responding: ${e.message}`); }
  }

  // ── definitions ──
  if ((m = t.match(/^(?:define|definition of|what does (?:the word )?["']?([a-z-]+)["']? mean|meaning of)\s*["']?([a-z-]+)?["']?\??$/))) {
    const word = m[1] || m[2];
    if (word) { const d = await web.define(word).catch(() => null); if (d) return say(`${cap(d.word)}${d.senses[0].pos ? `, ${d.senses[0].pos}` : ''}: ${d.senses[0].def}${d.senses[1] ? ` As a ${d.senses[1].pos}: ${d.senses[1].def}` : ''}`); }
  }

  // ── maths & units ──
  if ((m = t.match(/(?:convert\s+)?(-?\d+(?:\.\d+)?)\s*(?:degrees?\s+)?([a-z/ ]+?)\s+(?:to|in|into)\s+(?:degrees?\s+)?([a-z/ ]+?)\??$/))) {
    const r = convert(+m[1], m[2].trim(), m[3].trim());
    if (r !== null) return say(`${fmt(+m[1])} ${m[2].trim()} is ${fmt(r)} ${m[3].trim()}.`);
  }
  if ((m = t.match(/(\d+(?:\.\d+)?)\s*(?:%|percent) of\s+(\d+(?:\.\d+)?)/))) return say(`${fmt(+m[1])}% of ${fmt(+m[2])} is ${fmt(m[1] * m[2] / 100)}.`);
  {
    const expr = t.replace(/^(what'?s|what is|calculate|compute|work out|solve|how much is)\s+/, '').replace(/\?$/, '');
    if (/\d/.test(expr) && /^[\d\s.,+\-*/^%()x×÷a-z]+$/.test(expr) && /[+\-*/^%x×÷]|plus|minus|times|divided|over|power|squared|cubed|root|sqrt|sin|cos|tan|log/.test(expr)) {
      try { return say(`That comes to ${fmt(evaluate(expr))}.`); } catch (_) {}
    }
  }

  // ── fun ──
  if (/\b(tell me a joke|make me laugh|say something funny|another joke)\b/.test(t)) return say(pick(LINES.joke()));
  if (/^(flip|toss) a coin/.test(t)) return say(`It's ${pick(['heads', 'tails'])}.`);
  if ((m = t.match(/^roll (?:a |the )?(?:(\d+)[- ]sided )?(?:die|dice)/))) return say(`You rolled a ${1 + Math.floor(Math.random() * (+m[1] || 6))}.`);

  // ── explicit web search ──
  const searchMatch = text.match(/^(?:search(?: the web| online| google)?(?: for)?|google|look up|find(?: me)?|look for)\s+(.+)$/i);

  // ── decide: chat vs research ──
  const model = await chooseModel(ctx.model);
  const isSmallTalk = /^(hi|hello|hey|yo|good (morning|afternoon|evening|night)|sup|what'?s up|how are you|how'?s it going|how are things|thanks?( you)?|thank you|cheers|nice|cool|great|awesome|ok(ay)?|lol|haha|who are you|what are you|what can you do|help|are you there|you there|wake up|i'?m (back|home)|bye|goodbye|good night)\b/.test(t) && t.split(' ').length <= 7;
  const isQuestion = /^(who|what|when|where|why|how|which|is|are|was|were|does|do|did|can|could|should|will|tell me|explain|describe|give me|list|compare)\b/.test(t) || t.endsWith('?');

  if (!searchMatch && (isSmallTalk || (!isQuestion && model))) {
    if (model) { emit({ type: 'status', text: `Neural core engaged · ${model}` }); const out = await neural(model, ctx, text, null, emit); return say(out, { streamed: true }); }
    if (/^(hi|hello|hey|yo|good (morning|afternoon|evening)|sup|wake up|i'?m (back|home))/.test(t)) return say(pick(LINES.greet(a)) + (mem.name ? '' : ''));
    if (/how are you|how'?s it going|how are things/.test(t)) return say(pick(LINES.howAreYou(a)));
    if (/thank|cheers/.test(t)) return say(pick(LINES.thanks(a)));
    if (/bye|good night/.test(t)) return say(pick([`Goodbye, ${a}.`, `I'll be here.`, `Good night, ${a}.`]));
    if (/who are you|what are you|what can you do|help/.test(t)) return say(LINES.identity(a)[0]);
    return say(pick([`Understood, ${a}.`, `Very good.`, `Noted.`]));
  }
  if (!searchMatch && !isQuestion && !model && t.split(' ').length < 4) return say(pick(LINES.unsure(a)));

  // ── research ──
  const query = searchMatch ? searchMatch[1] : text;
  const R = await research(query, emit, { deep: true });
  if (!R.docs.length) return say(`I wasn't able to reach anything useful on that, ${a}. The connection may be down.`);

  if (model) {
    emit({ type: 'status', text: `Synthesising with neural core · ${model}` });
    // Lead with the most relevant sentences so a small model can't miss them.
    const key = extract(query, R.docs, 4);
    const snippets = R.docs.filter(d => d.text.length < 600 || d.weight > 1).map(d => `- ${d.text.slice(0, 400)}`).join('\n');
    const brief = `MOST RELEVANT FINDINGS: ${key}\n\nOTHER SNIPPETS:\n${snippets}`.slice(0, 2600);
    try { const out = await neural(model, ctx, query, brief, emit); return say(out, { streamed: true, sources: R.sources }); }
    catch (e) { emit({ type: 'status', text: `Neural core unavailable — using extraction` }); }
  }

  emit({ type: 'status', text: 'Analysing sources' });
  let answer = '';
  if (R.wiki && !/^(when|how|what year|where|why)/.test(query.toLowerCase())) answer = (R.wiki.extract.match(/[^.!?]+[.!?](?=\s+[A-Z]|$)/g) || [R.wiki.extract]).slice(0, 2).join(' ').trim();
  if (!answer) answer = extract(query, R.docs, 2);
  if (!answer) answer = R.results[0]?.snippet || '';
  if (!answer) return say(`I searched, but nothing conclusive came back on that, ${a}.`, { sources: R.sources, cards: [{ kind: 'results', data: R.results }] });
  const lead = searchMatch ? `Here's what I found. ` : pick(['', '', 'From what I can gather, ', 'According to my sources, ']);
  answer = answer.replace(/\s+/g, ' ').trim();
  if (lead.endsWith(', ') && !/^[A-Z]{2}|^I\b/.test(answer)) answer = answer.charAt(0).toLowerCase() + answer.slice(1);
  return say(lead + answer, { sources: R.sources, cards: searchMatch ? [{ kind: 'results', data: R.results }] : [] });
}

// Load the model into memory ahead of time so the first reply isn't slow.
async function warmUp(pref = 'auto') {
  const model = await chooseModel(pref).catch(() => null);
  if (model) fetch(`${OLLAMA}/api/generate`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ model, prompt: '', keep_alive: '60m' }) }).catch(() => {});
  return model;
}

async function pullModel(name, onProgress) {
  const r = await fetch(`${OLLAMA}/api/pull`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ model: name || FAST_MODEL, stream: true }) });
  if (!r.ok) throw new Error(`Ollama returned ${r.status}`);
  const dec = new TextDecoder(); let buf = '';
  for await (const chunk of r.body) {
    buf += dec.decode(chunk, { stream: true }); let i;
    while ((i = buf.indexOf('\n')) >= 0) { const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1); if (line) { const d = JSON.parse(line); if (d.error) throw new Error(d.error); onProgress(d); } }
  }
  modelsCache.at = 0;
}

module.exports = { handle, ollamaModels, chooseModel, pullModel, warmUp, setDataDir, FAST_MODEL, evaluate, convert, duration, extract };
