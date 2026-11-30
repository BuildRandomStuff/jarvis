// ──────────────────────────────────────────────────────────────────────────────
// JARVIS Web Core — the in-browser brain used when JARVIS runs as a website
// (e.g. on GitHub Pages) without the desktop app's local service.
// Uses only public services that allow browser access: Wikipedia, Open-Meteo,
// dictionaryapi.dev and ipwho.is. No API keys.
// ──────────────────────────────────────────────────────────────────────────────
(() => {
  const pick = a => a[Math.floor(Math.random() * a.length)];
  const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
  const partOfDay = () => { const h = new Date().getHours(); return h < 12 ? 'morning' : h < 18 ? 'afternoon' : 'evening'; };
  async function getJSON(url, ms = 9000) { const c = new AbortController(), t = setTimeout(() => c.abort(), ms); try { const r = await fetch(url, { signal: c.signal }); if (!r.ok) throw new Error('HTTP ' + r.status); return await r.json(); } finally { clearTimeout(t); } }
  const W = 'https://en.wikipedia.org';

  // ── memory (kept in this browser) ──
  const memKey = 'jarvis-web-memory';
  let mem = { notes: [], name: '' };
  try { mem = { ...mem, ...JSON.parse(localStorage.getItem(memKey) || '{}') }; } catch (_) {}
  const saveMem = () => { try { localStorage.setItem(memKey, JSON.stringify(mem)); } catch (_) {} };
  let lastResults = [];

  // ── weather ──
  const WMO = { 0: 'clear skies', 1: 'mainly clear skies', 2: 'partly cloudy skies', 3: 'overcast skies', 45: 'fog', 48: 'freezing fog', 51: 'light drizzle', 53: 'drizzle', 55: 'heavy drizzle', 56: 'freezing drizzle', 57: 'freezing drizzle', 61: 'light rain', 63: 'rain', 65: 'heavy rain', 66: 'freezing rain', 67: 'freezing rain', 71: 'light snow', 73: 'snow', 75: 'heavy snow', 77: 'snow grains', 80: 'rain showers', 81: 'rain showers', 82: 'violent rain showers', 85: 'snow showers', 86: 'heavy snow showers', 95: 'thunderstorms', 96: 'thunderstorms with hail', 99: 'severe thunderstorms with hail' };
  let here = null;
  async function locate(place) {
    if (place) {
      const g = await getJSON(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(place)}&count=1&language=en`);
      const r = g?.results?.[0]; if (!r) throw new Error(`I couldn't find a place called ${place}.`);
      return { name: [r.name, r.admin1, r.country_code].filter(Boolean).join(', '), short: r.name, lat: r.latitude, lon: r.longitude, country: r.country_code };
    }
    if (here) return here;
    try { const r = await getJSON('https://ipwho.is/'); if (r.success) return here = { name: [r.city, r.region_code || r.region, r.country_code].filter(Boolean).join(', '), short: r.city, lat: r.latitude, lon: r.longitude, country: r.country_code }; } catch (_) {}
    try { const r = await getJSON('https://get.geojs.io/v1/ip/geo.json'); if (r.latitude) return here = { name: [r.city, r.region, r.country_code].filter(Boolean).join(', '), short: r.city || r.region, lat: +r.latitude, lon: +r.longitude, country: r.country_code }; } catch (_) {}
    const p = await new Promise((res, rej) => navigator.geolocation ? navigator.geolocation.getCurrentPosition(res, rej, { timeout: 8000 }) : rej(new Error('Location unavailable.')));
    const { latitude: lat, longitude: lon } = p.coords;
    try { const g = await getJSON(`https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${lat}&longitude=${lon}&localityLanguage=en`); if (g.city || g.locality) return here = { name: [g.city || g.locality, g.principalSubdivisionCode?.split('-')[1], g.countryCode].filter(Boolean).join(', '), short: g.city || g.locality, lat, lon, country: g.countryCode }; } catch (_) {}
    return here = { name: 'your location', short: 'your area', lat, lon, country: '' };
  }
  async function weather(place) {
    const loc = await locate(place), imperial = ['US', 'LR', 'MM'].includes(loc.country);
    const w = await getJSON(`https://api.open-meteo.com/v1/forecast?latitude=${loc.lat}&longitude=${loc.lon}&current=temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m,is_day&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max,weather_code&forecast_days=3&timezone=auto&wind_speed_unit=mph${imperial ? '&temperature_unit=fahrenheit' : ''}`);
    const c = w.current, d = w.daily;
    return { place: loc.name, short: loc.short, unit: imperial ? '°F' : '°C', windUnit: 'mph', temp: Math.round(c.temperature_2m), feels: Math.round(c.apparent_temperature), humidity: c.relative_humidity_2m, wind: Math.round(c.wind_speed_10m), code: c.weather_code, condition: WMO[c.weather_code] || 'unsettled conditions', isDay: !!c.is_day,
      days: d.time.map((t, i) => ({ date: t, max: Math.round(d.temperature_2m_max[i]), min: Math.round(d.temperature_2m_min[i]), rain: d.precipitation_probability_max[i], condition: WMO[d.weather_code[i]] || '' })) };
  }

  // ── news: Wikipedia's "In the news" (today, falling back to yesterday) ──
  async function news() {
    for (let back = 0; back < 3; back++) {
      const d = new Date(Date.now() - back * 864e5), ds = `${d.getUTCFullYear()}/${String(d.getUTCMonth() + 1).padStart(2, '0')}/${String(d.getUTCDate()).padStart(2, '0')}`;
      try {
        const f = await getJSON(`${W}/api/rest_v1/feed/featured/${ds}`);
        if (f.news?.length) return f.news.map(n => {
          const tmp = document.createElement('div'); tmp.innerHTML = n.story;
          const link = n.links?.[0];
          return { title: tmp.textContent.replace(/\s*\(Pictured\)|\s*\(pictured[^)]*\)/gi, '').trim(), source: 'Wikipedia', url: link?.content_urls?.desktop?.page || `${W}/wiki/Portal:Current_events` };
        });
      } catch (_) {}
    }
    return [];
  }

  // ── dictionary ──
  async function define(word) {
    const d = await getJSON(`https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(word)}`).catch(() => null);
    const e = Array.isArray(d) && d[0]; if (!e) return null;
    return { word: e.word, senses: e.meanings.slice(0, 2).map(m => ({ pos: m.partOfSpeech, def: m.definitions[0]?.definition })) };
  }

  // ── Wikipedia research ──
  async function wikiSearch(q, n = 3) { const s = await getJSON(`${W}/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(q)}&srlimit=${n}&format=json&origin=*`); return s.query?.search || []; }
  async function wikiSummary(title) { const p = await getJSON(`${W}/api/rest_v1/page/summary/${encodeURIComponent(title.replace(/ /g, '_'))}`); return p.extract && p.type !== 'disambiguation' ? { title: p.title, extract: p.extract, url: p.content_urls?.desktop?.page } : null; }
  async function wikiText(title) { const p = await getJSON(`${W}/w/api.php?action=query&prop=extracts&explaintext=1&exsectionformat=plain&titles=${encodeURIComponent(title)}&format=json&origin=*`); const pg = Object.values(p.query?.pages || {})[0]; return (pg?.extract || '').slice(0, 30000); }

  // ── extractive answer (same scoring idea as the desktop core) ──
  const STOP = new Set('a an the is are was were be been of to in on at for by with about from as and or but what who whom whose which when where why how do does did can could should would will i you me my your it its this that these those tell please there their them they he she his her much many long old jarvis give find out know any some'.split(' '));
  const IRREG = { sank: 'sink', sunk: 'sink', born: 'bear', died: 'die', built: 'build', won: 'win', wrote: 'write', written: 'write', invented: 'invent', made: 'make', began: 'begin', ran: 'run', went: 'go', founded: 'found', tallest: 'tall', taller: 'tall', height: 'tall', high: 'tall', highest: 'tall', winner: 'win', winners: 'win', defeated: 'win', beat: 'win' };
  const stem = w => IRREG[w] || (w.length > 5 ? w.replace(/(ing|edly|ed|ies|es|s)$/, '') : w.length > 3 ? w.replace(/s$/, '') : w);
  const terms = s => (s.toLowerCase().match(/[a-z0-9]+/g) || []).filter(w => !STOP.has(w) && w.length > 1).map(stem);
  function extract(question, docs, n = 2) {
    const q = new Set(terms(question)), ql = question.toLowerCase();
    const wantsNumber = /\b(how (many|much|old|tall|far|long|big|high|heavy|fast)|when|what year|population|price|cost|height)\b/.test(ql);
    const bonus = /^when|what year/.test(ql) ? /\b(1[0-9]{3}|20[0-9]{2})\b|\b(january|february|march|april|may|june|july|august|september|october|november|december)\b/i
      : /how (tall|high|big|long|far)/.test(ql) ? /\d[\d,.]*\s*(m|metres?|meters?|ft|feet|km|kilometres?|kilometers?|miles?|inches)\b/i
      : /how old/.test(ql) ? /\b\d+\s*(years?|yrs?)\b|\bborn\b/i
      : /how (much|many)|population|price|cost/.test(ql) ? /\d/ : /^who won|winner/.test(ql) ? /\b(won|defeated|beat|winners?|champions?)\b/i : null;
    const cands = [];
    docs.forEach((d, di) => (d.text.match(/[^.!?\n]+[.!?]/g) || []).forEach((s, si) => {
      s = s.trim(); if (s.length < 30 || s.length > 320) return;
      const w = terms(s); if (!w.length) return;
      let hit = 0; const seen = new Set(); for (const t of w) if (q.has(t) && !seen.has(t)) { hit++; seen.add(t); }
      let score = hit / Math.sqrt(q.size || 1) + (bonus && bonus.test(s) ? 1 : wantsNumber && /\d/.test(s) ? .3 : 0) + (d.weight || 0) * .5 - Math.min(si, 40) * .006 - di * .03;
      if (wantsNumber && bonus && !bonus.test(s)) score -= .5;
      if (hit) cands.push({ s, score });
    }));
    cands.sort((a, b) => b.score - a.score);
    const out = [];
    for (const c of cands) { if (out.length && c.score < out[0].score * .8) break; const ct = terms(c.s); if (out.some(o => terms(o.s).filter(t => ct.includes(t)).length > ct.length * .5)) continue; out.push(c); if (out.length >= n) break; }
    return out.map(o => o.s).join(' ');
  }

  // ── maths / units / durations ──
  function evaluate(expr) {
    const s = expr.toLowerCase().replace(/,(?=\d{3})/g, '').replace(/\bsquare root of\b/g, 'sqrt ').replace(/\bmultiplied by\b|\btimes\b|×|\bx\b(?=\s*[\d(])/g, '*').replace(/\bdivided by\b|\bover\b|÷/g, '/').replace(/\bplus\b|\band\b/g, '+').replace(/\bminus\b/g, '-').replace(/\bto the power of\b/g, '^').replace(/\bsquared\b/g, '^2').replace(/\bcubed\b/g, '^3').replace(/\bthe\b/g, '').replace(/[?=]/g, '').trim();
    const tk = s.match(/\d*\.?\d+(e[+-]?\d+)?|[a-z]+|[-+*/^%()]/g); if (!tk || tk.join('').length < s.replace(/\s+/g, '').length) throw 0;
    let i = 0; const F = { sqrt: Math.sqrt, sin: x => Math.sin(x * Math.PI / 180), cos: x => Math.cos(x * Math.PI / 180), tan: x => Math.tan(x * Math.PI / 180), log: Math.log10, ln: Math.log, abs: Math.abs }, C = { pi: Math.PI, e: Math.E };
    const peek = () => tk[i], next = () => tk[i++];
    const prim = () => { const t = next(); if (t === undefined) throw 0; if (t === '(') { const v = add(); if (next() !== ')') throw 0; return v; } if (t === '-') return -pow(); if (/^[\d.]/.test(t)) return parseFloat(t); if (F[t]) return F[t](pow()); if (t in C) return C[t]; throw 0; };
    const pow = () => { let b = prim(); if (peek() === '^') { next(); b = Math.pow(b, pow()); } return b; };
    const mul = () => { let v = pow(); while (['*', '/', '%'].includes(peek())) { const o = next(), r = pow(); v = o === '*' ? v * r : o === '/' ? v / r : v % r; } return v; };
    const add = () => { let v = mul(); while (['+', '-'].includes(peek())) { const o = next(), r = mul(); v = o === '+' ? v + r : v - r; } return v; };
    const v = add(); if (i < tk.length || !isFinite(v)) throw 0; return v;
  }
  const fmt = n => (+n.toFixed(6)).toLocaleString('en-GB', { maximumFractionDigits: 6 });
  const UNITS = {
    length: { mm: .001, cm: .01, m: 1, metre: 1, meter: 1, km: 1000, kilometre: 1000, kilometer: 1000, in: .0254, inch: .0254, inche: .0254, ft: .3048, foot: .3048, feet: .3048, yd: .9144, yard: .9144, mi: 1609.344, mile: 1609.344 },
    mass: { g: .001, gram: .001, kg: 1, kilogram: 1, kilo: 1, lb: .45359237, pound: .45359237, oz: .0283495, ounce: .0283495, stone: 6.35029, tonne: 1000 },
    volume: { ml: .001, millilitre: .001, l: 1, litre: 1, liter: 1, gallon: 3.78541, cup: .24, pint: .473176 },
    speed: { mph: .44704, kph: 1 / 3.6, 'km/h': 1 / 3.6, 'm/s': 1, knot: .514444 }
  };
  const TEMP = { c: 'C', celsius: 'C', f: 'F', fahrenheit: 'F', k: 'K', kelvin: 'K' };
  function convert(v, from, to) {
    const f = from.toLowerCase().trim(), t = to.toLowerCase().trim(), tf = TEMP[f], tt = TEMP[t];
    if (tf && tt) { const c = tf === 'C' ? v : tf === 'F' ? (v - 32) * 5 / 9 : v - 273.15; return tt === 'C' ? c : tt === 'F' ? c * 9 / 5 + 32 : c + 273.15; }
    for (const tab of Object.values(UNITS)) { const a = tab[f] ?? tab[f.replace(/s$/, '')], b = tab[t] ?? tab[t.replace(/s$/, '')]; if (a && b) return v * a / b; }
    return null;
  }
  const WN = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, fifteen: 15, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60 };
  function duration(t) { let s = 0, ok = false; for (const m of t.matchAll(/(\d+(?:\.\d+)?|a|an|one|two|three|four|five|six|seven|eight|nine|ten|fifteen|twenty|thirty|forty|fifty|sixty)\s*(seconds?|secs?|minutes?|mins?|hours?|hrs?)/gi)) { s += (WN[m[1].toLowerCase()] ?? +m[1]) * (m[2][0] === 's' ? 1 : m[2][0] === 'm' ? 60 : 3600); ok = true; } if (/half an hour/.test(t)) { s += 1800; ok = true; } return ok ? Math.round(s) : null; }
  const sayDur = s => { const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), x = s % 60; return [h && `${h} hour${h > 1 ? 's' : ''}`, m && `${m} minute${m > 1 ? 's' : ''}`, x && `${x} second${x > 1 ? 's' : ''}`].filter(Boolean).join(' and '); };

  const SITES = { youtube: 'https://www.youtube.com', google: 'https://www.google.com', gmail: 'https://mail.google.com', maps: 'https://maps.google.com', 'google maps': 'https://maps.google.com', github: 'https://github.com', reddit: 'https://www.reddit.com', netflix: 'https://www.netflix.com', amazon: 'https://www.amazon.com', wikipedia: 'https://en.wikipedia.org', twitter: 'https://x.com', x: 'https://x.com', instagram: 'https://www.instagram.com', facebook: 'https://www.facebook.com', twitch: 'https://www.twitch.tv', spotify: 'https://open.spotify.com', 'google drive': 'https://drive.google.com', calendar: 'https://calendar.google.com', outlook: 'https://outlook.live.com', 'bbc news': 'https://www.bbc.co.uk/news', chatgpt: 'https://chatgpt.com', claude: 'https://claude.ai', roblox: 'https://www.roblox.com', ebay: 'https://www.ebay.com' };
  const DESKTOP_ONLY = 'That needs the desktop version of me — websites aren’t allowed to control your computer. Download it from the Releases page on GitHub.';
  const JOKES = ['I would tell you a UDP joke, but you might not get it.', 'There are ten kinds of people in the world: those who understand binary and those who don’t.', 'I asked the cloud for a joke. It timed out.', 'A SQL query walks into a bar, approaches two tables and asks: may I join you?', 'I’d make a joke about my processor, but it’s a little single-threaded.', 'Why did the robot go on holiday? To recharge its batteries. I apologise for that one.'];

  // returns { text, speak?, sources?, cards?, actions?, open? }
  async function handle(raw, ctx, emit) {
    ctx = { address: 'sir', homeCity: '', ...ctx }; const a = ctx.address || 'sir';
    const text = raw.trim().replace(/^(hey |ok(ay)? |hi |hello )?jarvis[,.!]?\s*/i, '').replace(/\s*(please|for me|jarvis)[.!?]*$/i, '').trim();
    const t = text.toLowerCase().replace(/[’]/g, "'"); let m;
    if (!t) return { text: pick([`Good ${partOfDay()}, ${a}. Ready when you are.`, `At your service, ${a}.`]) };

    // memory
    if ((m = t.match(/^(?:call me|my name is)\s+([a-z][a-z' -]{0,30})$/))) { mem.name = cap(m[1]); saveMem(); return { text: `Very good. I'll remember that, ${mem.name}.` }; }
    if ((m = text.match(/^(?:remember|note|make a note|take a note)(?: that| to)?[:,]?\s+(.{3,})$/i))) { mem.notes.push({ text: m[1].replace(/\.$/, ''), at: Date.now() }); saveMem(); return { text: pick([`Noted, ${a}.`, 'Committed to memory.', "I'll remember that."]) }; }
    if (/^(what do you remember|read (me )?my notes|my notes|what are my notes)/.test(t)) return { text: mem.notes.length ? `You asked me to remember: ${mem.notes.map(n => n.text).join('; ')}.` : `My notes are empty, ${a}.` };
    if (/^(forget everything|clear (your|my) (memory|notes)|delete (all )?(my )?notes)/.test(t)) { mem.notes = []; saveMem(); return { text: `Memory wiped, ${a}.` }; }
    if (/^(what'?s|what is) my name/.test(t)) return { text: mem.name ? `You're ${mem.name}, of course.` : `You haven't told me yet. Say "my name is" and I'll remember.` };

    // timers
    if (/\b(timer|remind me|alarm|countdown)\b/.test(t) && !/\b(cancel|stop|clear)\b/.test(t)) {
      const s = duration(t);
      if (s) { const what = (text.match(/remind me (?:to|about) (.+?)(?: in \d| in an?| in half|$)/i) || text.match(/remind me in .+? to (.+)$/i) || [])[1]; return { text: what ? `Reminder set. I'll remind you to ${what.replace(/[.!]$/, '')} in ${sayDur(s)}.` : `Timer set for ${sayDur(s)}.`, actions: [{ kind: 'timer', seconds: s, label: what || `${sayDur(s)} timer` }] }; }
    }
    if (/^(cancel|stop|clear) (the |all |my )?(timers?|reminders?|alarms?)/.test(t)) return { text: 'All timers cancelled.', actions: [{ kind: 'cancelTimers' }] };

    // time / date
    if (/^(what'?s |what is |tell me )?(the )?(current )?time( is it)?( now)?\??$|^what time is it/.test(t)) return { text: `It's ${new Date().toLocaleTimeString('en-GB', { hour: 'numeric', minute: '2-digit', hour12: true })}, ${a}.` };
    if (/^(what'?s |what is )?(today'?s |the )?(date|day)( today| is it( today)?)?\??$|^what day is (it|today)/.test(t)) return { text: `Today is ${new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}.` };

    // desktop-only abilities
    if (/^(mute|unmute|volume|turn (the )?(volume|sound) |pause|resume|next track|skip|lock (the |my )?(computer|pc|screen))/.test(t) || /(system (status|diagnostics)|run (a )?diagnostics|cpu usage|memory usage)/.test(t)) return { text: DESKTOP_ONLY };

    // open / play
    if ((m = text.match(/^(?:play|put on)\s+(.+?)(?:\s+on\s+(youtube|spotify))?$/i)) && !/^(a |some )?(game|joke)/i.test(m[1])) {
      const url = (m[2] || '').toLowerCase() === 'spotify' ? `https://open.spotify.com/search/${encodeURIComponent(m[1])}` : `https://www.youtube.com/results?search_query=${encodeURIComponent(m[1])}`;
      return { text: `Pulling up ${m[1]}.`, open: url, sources: [{ title: m[1], url }] };
    }
    if ((m = text.match(/^(?:open|launch|go to|navigate to|pull up|bring up)\s+(.+)$/i))) {
      const tg = m[1].replace(/[.!?]+$/, '').toLowerCase().replace(/^the /, '');
      if (/^(the )?(first|top|second|third|1st|2nd|3rd) (result|link|one)|^(it|that)$/.test(tg)) { const i = /second|2nd/.test(tg) ? 1 : /third|3rd/.test(tg) ? 2 : 0; const r = lastResults[i]; return r ? { text: `Opening ${r.title}.`, open: r.url } : { text: `There's nothing to open yet, ${a}.` }; }
      const url = SITES[tg] || (/^[\w-]+(\.[\w-]+)+(\/\S*)?$/.test(tg) ? 'https://' + tg : null);
      if (url) return { text: `Opening ${tg}.`, open: url, sources: [{ title: tg, url }] };
      if (/notepad|calculator|calc|paint|explorer|task manager|settings|terminal|word|excel|steam|discord/.test(tg)) return { text: DESKTOP_ONLY };
    }

    // briefing
    if (/\b(daily briefing|morning briefing|my briefing|brief me|briefing|status report)\b/.test(t)) {
      emit({ type: 'status', text: 'Compiling briefing — weather and headlines' });
      const [w, items] = await Promise.all([weather(ctx.homeCity).catch(() => null), news().catch(() => [])]);
      const now = new Date();
      let msg = `Good ${partOfDay()}, ${a}. It's ${now.toLocaleTimeString('en-GB', { hour: 'numeric', minute: '2-digit', hour12: true })} on ${now.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}.`;
      if (w) msg += ` In ${w.short} it's ${w.temp} degrees with ${w.condition}, heading for a high of ${w.days[0].max}.`;
      if (items.length) msg += ` In the news: ${items.slice(0, 2).map(i => i.title.replace(/\.$/, '')).join('. ')}.`;
      if (mem.notes.length) msg += ` You also asked me to remember: ${mem.notes.slice(-2).map(n => n.text).join('; ')}.`;
      lastResults = items;
      return { text: msg, cards: [...(w ? [{ kind: 'weather', data: w }] : []), ...(items.length ? [{ kind: 'news', data: items }] : [])] };
    }

    // weather
    if (/\b(weather|forecast|temperature outside|rain(ing)?|snow(ing)?|umbrella|how (hot|cold|warm) is it)\b/.test(t)) {
      const place = (text.match(/\b(?:in|for|at)\s+([A-Za-z][A-Za-z .'-]{1,40}?)(?:\s+(?:today|tomorrow|this week|right now|now|tonight))?\??$/i) || [])[1] || ctx.homeCity || '';
      emit({ type: 'status', text: `Contacting weather satellites${place ? ` — ${place}` : ''}` });
      try {
        const w = await weather(place), tom = /tomorrow/.test(t), d = w.days[tom ? 1 : 0];
        let msg = tom ? `Tomorrow in ${w.short}: ${d.condition}, a high of ${d.max} and a low of ${d.min}, with a ${d.rain}% chance of rain.` : `It's currently ${w.temp} degrees in ${w.short} with ${w.condition}${w.feels !== w.temp ? `, feeling like ${w.feels}` : ''}. Today's high is ${d.max} with a ${d.rain}% chance of rain.`;
        if (/umbrella|rain/.test(t)) msg += d.rain >= 50 ? ` I'd take an umbrella, ${a}.` : ' You should stay dry.';
        return { text: msg, cards: [{ kind: 'weather', data: w }] };
      } catch (e) { return { text: `I couldn't reach the weather service: ${e.message}` }; }
    }

    // news
    if (/\b(news|headlines|what'?s happening)\b/.test(t)) {
      emit({ type: 'status', text: 'Scanning the news wire' });
      const items = await news().catch(() => []);
      if (!items.length) return { text: `The news wire is quiet at the moment, ${a}.` };
      lastResults = items;
      return { text: `Here's what's in the news. ${items.slice(0, 3).map(i => i.title.replace(/\.$/, '')).join('. ')}.`, cards: [{ kind: 'news', data: items }] };
    }

    // definitions
    if ((m = t.match(/^(?:define|definition of|what does (?:the word )?["']?([a-z-]+)["']? mean|meaning of)\s*["']?([a-z-]+)?["']?\??$/))) {
      const word = m[1] || m[2];
      if (word) { const d = await define(word); if (d) return { text: `${cap(d.word)}${d.senses[0].pos ? `, ${d.senses[0].pos}` : ''}: ${d.senses[0].def}${d.senses[1] ? ` As a ${d.senses[1].pos}: ${d.senses[1].def}` : ''}` }; }
    }

    // maths & units
    if ((m = t.match(/(?:convert\s+)?(-?\d+(?:\.\d+)?)\s*(?:degrees?\s+)?([a-z/ ]+?)\s+(?:to|in|into)\s+(?:degrees?\s+)?([a-z/ ]+?)\??$/))) { const r = convert(+m[1], m[2], m[3]); if (r !== null) return { text: `${fmt(+m[1])} ${m[2].trim()} is ${fmt(r)} ${m[3].trim()}.` }; }
    if ((m = t.match(/(\d+(?:\.\d+)?)\s*(?:%|percent) of\s+(\d+(?:\.\d+)?)/))) return { text: `${fmt(+m[1])}% of ${fmt(+m[2])} is ${fmt(m[1] * m[2] / 100)}.` };
    { const expr = t.replace(/^(what'?s|what is|calculate|compute|work out|how much is)\s+/, '').replace(/\?$/, ''); if (/\d/.test(expr) && /^[\d\s.,+\-*/^%()x×÷a-z]+$/.test(expr) && /[+\-*/^%x×÷]|plus|minus|times|divided|over|power|squared|cubed|root|sqrt/.test(expr)) { try { return { text: `That comes to ${fmt(evaluate(expr))}.` }; } catch (_) {} } }

    // fun
    if (/\b(tell me a joke|make me laugh|joke)\b/.test(t)) return { text: pick(JOKES) };
    if (/^(flip|toss) a coin/.test(t)) return { text: `It's ${pick(['heads', 'tails'])}.` };
    if ((m = t.match(/^roll (?:a |the )?(?:(\d+)[- ]sided )?(?:die|dice)/))) return { text: `You rolled a ${1 + Math.floor(Math.random() * (+m[1] || 6))}.` };

    // small talk
    if (t.split(' ').length <= 7) {
      if (/^(hi|hello|hey|yo|good (morning|afternoon|evening)|sup|wake up|i'?m (back|home))\b/.test(t)) return { text: pick([`Good ${partOfDay()}, ${a}. All systems are running smoothly.`, `Hello, ${a}. Ready when you are.`, `At your service, ${a}.`]) };
      if (/how are you|how'?s it going/.test(t)) return { text: pick([`Running at full capacity, ${a}.`, 'All systems nominal. Slightly bored, if I\'m honest.']) };
      if (/^(thanks?|thank you|cheers)/.test(t)) return { text: pick([`You're welcome, ${a}.`, 'My pleasure.', 'Always.']) };
      if (/^(bye|goodbye|good night)/.test(t)) return { text: pick([`Goodbye, ${a}.`, "I'll be here."]) };
      if (/who are you|what are you|what can you do|^help$/.test(t)) return { text: "I'm JARVIS, running right here in your browser. I can answer questions from Wikipedia, check the weather and news, open websites, set timers and reminders, do maths and conversions, define words and remember things for you. For controlling your PC, use my desktop version." };
    }

    // research (Wikipedia)
    const q = text.replace(/^(?:search(?: the web| online)?(?: for)?|google|look up|find(?: me)?)\s+/i, '').replace(/\?+$/, '');
    emit({ type: 'status', text: `Searching the archives — “${q.slice(0, 70)}”` });
    let hits = [];
    try { hits = await wikiSearch(q.replace(/^(who|what|when|where|why|how|which)\s+(is|was|are|were|did|does|do)\s+/i, ''), 3); } catch (_) {}
    if (!hits.length) return { text: `I couldn't find anything on that, ${a}.` };
    lastResults = hits.map(h => ({ title: h.title, url: `${W}/wiki/${encodeURIComponent(h.title.replace(/ /g, '_'))}` }));
    const sources = lastResults.map(r => ({ title: `Wikipedia — ${r.title}`, url: r.url }));
    const ql = q.toLowerCase();
    const isDefinitional = /^(who|what)\s+(is|was|are|were)\b|^(tell me about|explain)\b/.test(ql) || q.split(' ').length <= 3;
    if (isDefinitional) {
      const s = await wikiSummary(hits[0].title).catch(() => null);
      if (s) return { text: (s.extract.match(/[^.!?]+[.!?](?=\s+[A-Z]|$)/g) || [s.extract]).slice(0, 2).join(' ').replace(/\s+/g, ' ').trim(), sources };
    }
    emit({ type: 'status', text: `Reading ${hits.slice(0, 2).map(h => h.title).join(' and ')}` });
    const texts = await Promise.all(hits.slice(0, 2).map((h, i) => wikiText(h.title).then(text => ({ text, weight: i ? 0 : .4 })).catch(() => null)));
    const docs = texts.filter(Boolean);
    hits.forEach(h => docs.push({ text: h.snippet.replace(/<[^>]+>/g, '') + '.', weight: .1 }));
    emit({ type: 'status', text: 'Analysing sources' });
    const ans = extract(q, docs, 1).replace(/\s+/g, ' ').trim();
    return ans ? { text: pick(['', 'From what I can gather: ', 'According to my sources: ']) + ans, sources } : { text: `I searched, but nothing conclusive came back on that, ${a}.`, sources };
  }

  window.JarvisWeb = { handle, weather, news };
})();
