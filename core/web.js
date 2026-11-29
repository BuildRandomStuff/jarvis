// JARVIS Core — internet access layer. No API keys: uses public, keyless endpoints.
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36';
const BOT_UA = 'JARVIS-Desktop-Assistant/2.0 (personal desktop assistant; Node.js)';

async function get(url, { json = false, timeout = 9000, headers = {} } = {}) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeout);
  try {
    // Wikimedia asks automated clients to identify themselves rather than pose as a browser.
    const ua = /wikipedia\.org|wikimedia\.org|dictionaryapi\.dev/.test(url) ? BOT_UA : UA;
    const r = await fetch(url, { headers: { 'User-Agent': ua, Accept: json ? 'application/json' : 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8', 'Accept-Language': 'en-GB,en;q=0.9', ...headers }, signal: ctrl.signal, redirect: 'follow' });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return json ? await r.json() : await r.text();
  } finally { clearTimeout(t); }
}

const decode = s => String(s || '')
  .replace(/<[^>]+>/g, '')
  .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
  .replace(/&#x27;|&#39;|&apos;/g, "'").replace(/&nbsp;/g, ' ')
  .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n)).replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCharCode(parseInt(n, 16)))
  .replace(/\s+/g, ' ').trim();

// ---- Web search: Bing first, DuckDuckGo as backup (both keyless HTML pages) ----
// Bing occasionally serves unrelated filler to automated requests, so every result is
// checked against the query's key words; junk triggers a retry or a switch of engine.
const SW = new Set('a an the is are was were be of to in on at for by with about from and or what who whom which when where why how do does did can tell me please'.split(' '));
const keyTerms = q => [...new Set((q.toLowerCase().match(/[a-z0-9]+/g) || []).filter(w => !SW.has(w) && w.length > 1))];
function relevant(results, query) {
  const k = keyTerms(query); if (!k.length) return results;
  const need = Math.max(1, Math.ceil(k.length * .5));
  return results.filter(r => { const h = (r.title + ' ' + r.snippet + ' ' + r.url).toLowerCase(); return k.filter(t => h.includes(t)).length >= need; });
}
let ddgCooldown = 0;
async function search(query, max = 6) {
  let results = [];
  for (let attempt = 0; attempt < 2 && results.length < 2; attempt++) {
    const got = relevant(await bing(query, max, attempt).catch(() => []), query);
    results = [...results, ...got.filter(g => !results.some(r => r.url === g.url))];
  }
  if (results.length < 2) {
    const short = keyTerms(query).filter(w => !/^(won|win|is|was)$/.test(w)).join(' ');
    if (short && short !== query.toLowerCase()) {
      const got = relevant(await bing(short, max).catch(() => []), short);
      results = [...results, ...got.filter(g => !results.some(r => r.url === g.url))];
    }
  }
  if (results.length < 2 && Date.now() > ddgCooldown) {
    const raw = await ddg(query, max).catch(() => []);
    if (!raw.length) ddgCooldown = Date.now() + 60000;
    const more = relevant(raw, query);
    results = [...results, ...more.filter(m => !results.some(r => r.url === m.url))];
  }
  return results.slice(0, max);
}

async function bing(query, max, attempt = 0) {
  const html = await get(`https://www.bing.com/search?q=${encodeURIComponent(query)}${attempt ? '&form=QBLH&setlang=en-US' : '&setlang=en-GB'}`);
  const results = [];
  for (const b of html.split(/class="b_algo"/).slice(1)) {
    const a = b.match(/<h2[^>]*><a[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a><\/h2>/);
    if (!a) continue;
    let url = a[1].replace(/&amp;/g, '&');
    const u = url.match(/[?&]u=a1([^&]+)/);
    if (u) { try { url = Buffer.from(u[1].replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'); } catch (_) {} }
    if (!/^https?:\/\//.test(url) || /bing\.com\//.test(url)) continue;
    const sn = b.match(/<div class="b_caption"[^>]*>[\s\S]*?<p[^>]*>([\s\S]*?)<\/p>/) || b.match(/<p class="b_lineclamp[^"]*"[^>]*>([\s\S]*?)<\/p>/);
    const snippet = decode((sn && sn[1] || '').replace(/<span class="news_dt">[\s\S]*?<\/span>/, '')).replace(/^[·\s]+/, '').replace(/\s*…?\s*Read more$/i, '…');
    results.push({ title: decode(a[2]), url, snippet });
    if (results.length >= max) break;
  }
  return results;
}

async function ddg(query, max) {
  const html = await get(`https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}&kl=uk-en`);
  const results = [];
  const blocks = html.split(/class="result results_links/).slice(1);
  for (const b of blocks) {
    if (/result--ad/.test(b.slice(0, 200))) continue;
    const a = b.match(/class="result__a"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/);
    const sn = b.match(/class="result__snippet"[^>]*>([\s\S]*?)<\/a>/);
    if (!a) continue;
    let url = a[1].replace(/&amp;/g, '&');
    const m = url.match(/[?&]uddg=([^&]+)/);
    if (m) url = decodeURIComponent(m[1]);
    if (url.startsWith('//')) url = 'https:' + url;
    if (/duckduckgo\.com\/y\.js/.test(url)) continue;
    results.push({ title: decode(a[2]), url, snippet: decode(sn && sn[1]) });
    if (results.length >= max) break;
  }
  return results;
}

// ---- Page reader: pull readable text out of a web page ----
async function readPage(url, maxChars = 6000) {
  const html = await get(url, { timeout: 8000 });
  let body = html.replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<(nav|header|footer|aside|form|noscript|svg)[\s\S]*?<\/\1>/gi, ' ');
  const paras = [...body.matchAll(/<(p|li|h[1-3])[^>]*>([\s\S]*?)<\/\1>/gi)].map(m => decode(m[2])).filter(t => t.length > 40);
  return paras.join('\n').slice(0, maxChars);
}

// ---- Wikipedia ----
async function wikipedia(topic) {
  const q = await get(`https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(topic)}&srlimit=1&format=json&origin=*`, { json: true });
  const hit = q?.query?.search?.[0];
  if (!hit) return null;
  const s = await get(`https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(hit.title.replace(/ /g, '_'))}`, { json: true });
  if (!s?.extract || s.type === 'disambiguation') return null;
  return { title: s.title, extract: s.extract, url: s.content_urls?.desktop?.page || `https://en.wikipedia.org/wiki/${encodeURIComponent(hit.title)}`, description: s.description || '' };
}

// ---- Weather (Open-Meteo) ----
const WMO = { 0: 'clear skies', 1: 'mainly clear skies', 2: 'partly cloudy skies', 3: 'overcast skies', 45: 'fog', 48: 'freezing fog', 51: 'light drizzle', 53: 'drizzle', 55: 'heavy drizzle', 56: 'freezing drizzle', 57: 'freezing drizzle', 61: 'light rain', 63: 'rain', 65: 'heavy rain', 66: 'freezing rain', 67: 'freezing rain', 71: 'light snow', 73: 'snow', 75: 'heavy snow', 77: 'snow grains', 80: 'rain showers', 81: 'rain showers', 82: 'violent rain showers', 85: 'snow showers', 86: 'heavy snow showers', 95: 'thunderstorms', 96: 'thunderstorms with hail', 99: 'severe thunderstorms with hail' };
let ipLocation = null;
async function locate(place) {
  if (place) {
    const g = await get(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(place)}&count=1&language=en`, { json: true });
    const r = g?.results?.[0];
    if (!r) throw new Error(`I couldn't find a place called ${place}.`);
    return { name: [r.name, r.admin1, r.country_code].filter(Boolean).join(', '), short: r.name, lat: r.latitude, lon: r.longitude, country: r.country_code };
  }
  if (!ipLocation) {
    const r = await get('https://ipwho.is/', { json: true });
    if (!r?.success) throw new Error('Location unavailable.');
    ipLocation = { name: [r.city, r.region_code || r.region, r.country_code].filter(Boolean).join(', '), short: r.city, lat: r.latitude, lon: r.longitude, country: r.country_code };
  }
  return ipLocation;
}
async function weather(place) {
  const loc = await locate(place);
  const imperial = loc.country === 'US' || loc.country === 'LR' || loc.country === 'MM';
  const u = imperial ? '&temperature_unit=fahrenheit&wind_speed_unit=mph' : '&wind_speed_unit=mph';
  const w = await get(`https://api.open-meteo.com/v1/forecast?latitude=${loc.lat}&longitude=${loc.lon}&current=temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m,is_day&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max,weather_code&forecast_days=3&timezone=auto${u}`, { json: true });
  const c = w.current, d = w.daily;
  return {
    place: loc.name, short: loc.short, unit: imperial ? '°F' : '°C', windUnit: 'mph',
    temp: Math.round(c.temperature_2m), feels: Math.round(c.apparent_temperature), humidity: c.relative_humidity_2m,
    wind: Math.round(c.wind_speed_10m), code: c.weather_code, condition: WMO[c.weather_code] || 'unsettled conditions', isDay: !!c.is_day,
    days: d.time.map((t, i) => ({ date: t, max: Math.round(d.temperature_2m_max[i]), min: Math.round(d.temperature_2m_min[i]), rain: d.precipitation_probability_max[i], condition: WMO[d.weather_code[i]] || '' }))
  };
}

// ---- News (Google News RSS) ----
async function news(topic, max = 8) {
  const url = topic ? `https://news.google.com/rss/search?q=${encodeURIComponent(topic)}&hl=en-GB&gl=GB&ceid=GB:en` : 'https://news.google.com/rss?hl=en-GB&gl=GB&ceid=GB:en';
  const xml = await get(url);
  return [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].slice(0, max).map(m => {
    const it = m[1];
    const pick = tag => decode((it.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`)) || [])[1]?.replace(/<!\[CDATA\[|\]\]>/g, ''));
    const title = pick('title'), source = pick('source');
    return { title: source && title.endsWith(' - ' + source) ? title.slice(0, -(source.length + 3)) : title, source, url: pick('link') };
  });
}

// ---- Dictionary ----
async function define(word) {
  const d = await get(`https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(word)}`, { json: true }).catch(() => null);
  const e = Array.isArray(d) && d[0];
  if (!e) return null;
  const senses = e.meanings.slice(0, 2).map(m => ({ pos: m.partOfSpeech, def: m.definitions[0]?.definition }));
  return { word: e.word, phonetic: e.phonetic || '', senses };
}

module.exports = { get, search, readPage, wikipedia, weather, news, define, locate, decode };
