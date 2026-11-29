// JARVIS XR brain — runs entirely in the headset's browser. No API keys.
// Understands commands that change your room ("open a portal") plus questions answered from the web.

const pick = a => a[Math.floor(Math.random() * a.length)];
const pod = () => { const h = new Date().getHours(); return h < 12 ? 'morning' : h < 18 ? 'afternoon' : 'evening'; };
const getJSON = async (url, ms = 8000) => { const c = new AbortController(), t = setTimeout(() => c.abort(), ms); try { const r = await fetch(url, { signal: c.signal }); if (!r.ok) throw new Error('HTTP ' + r.status); return await r.json(); } finally { clearTimeout(t); } };

// ── web ──
const WMO = { 0: 'clear skies', 1: 'mainly clear skies', 2: 'partly cloudy skies', 3: 'overcast skies', 45: 'fog', 48: 'freezing fog', 51: 'light drizzle', 53: 'drizzle', 55: 'heavy drizzle', 61: 'light rain', 63: 'rain', 65: 'heavy rain', 71: 'light snow', 73: 'snow', 75: 'heavy snow', 80: 'rain showers', 81: 'rain showers', 82: 'heavy showers', 85: 'snow showers', 95: 'thunderstorms', 96: 'thunderstorms with hail', 99: 'severe thunderstorms' };
let here = null;
async function locate(place) {
  if (place) { const g = await getJSON(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(place)}&count=1`); const r = g.results?.[0]; if (!r) throw new Error(`I couldn't find ${place}.`); return { name: `${r.name}, ${r.country_code}`, short: r.name, lat: r.latitude, lon: r.longitude, cc: r.country_code }; }
  if (here) return here;
  try { const r = await getJSON('https://ipwho.is/'); if (r.success) return here = { name: `${r.city}, ${r.country_code}`, short: r.city, lat: r.latitude, lon: r.longitude, cc: r.country_code }; } catch (_) {}
  const p = await new Promise((res, rej) => navigator.geolocation ? navigator.geolocation.getCurrentPosition(res, rej, { timeout: 8000 }) : rej(new Error('no location')));
  return here = { name: 'your location', short: 'your area', lat: p.coords.latitude, lon: p.coords.longitude, cc: '' };
}
export async function weather(place) {
  const l = await locate(place), f = l.cc === 'US';
  const w = await getJSON(`https://api.open-meteo.com/v1/forecast?latitude=${l.lat}&longitude=${l.lon}&current=temperature_2m,apparent_temperature,weather_code,wind_speed_10m,is_day&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max,weather_code&forecast_days=3&timezone=auto&wind_speed_unit=mph${f ? '&temperature_unit=fahrenheit' : ''}`);
  const c = w.current, d = w.daily;
  return { place: l.name, short: l.short, temp: Math.round(c.temperature_2m), feels: Math.round(c.apparent_temperature), wind: Math.round(c.wind_speed_10m), condition: WMO[c.weather_code] || 'mixed conditions', isDay: !!c.is_day,
    days: d.time.map((t, i) => ({ date: t, max: Math.round(d.temperature_2m_max[i]), min: Math.round(d.temperature_2m_min[i]), rain: d.precipitation_probability_max[i] })) };
}
async function wiki(topic) {
  const s = await getJSON(`https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(topic)}&srlimit=1&format=json&origin=*`);
  const hit = s.query?.search?.[0]; if (!hit) return null;
  const p = await getJSON(`https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(hit.title.replace(/ /g, '_'))}`);
  return p.extract && p.type !== 'disambiguation' ? { title: p.title, text: p.extract } : null;
}
async function randomFact() {
  const p = await getJSON('https://en.wikipedia.org/api/rest_v1/page/random/summary');
  return { title: p.title, text: (p.extract.match(/[^.!?]+[.!?]/g) || [p.extract]).slice(0, 2).join(' ').trim() };
}

// ── maths ──
function calc(expr) {
  const s = expr.toLowerCase().replace(/,(?=\d{3})/g, '').replace(/\bthe\b|\bof\b(?!\s*\d)/g, '').replace(/square root/g, 'sqrt').replace(/multiplied by|times|×/g, '*').replace(/divided by|over|÷/g, '/').replace(/plus/g, '+').replace(/minus/g, '-').replace(/to the power of/g, '^').replace(/squared/g, '^2').replace(/cubed/g, '^3').replace(/[?=]/g, '').trim();
  if (!/^[\d\s.+\-*/^()sqrt]+$/.test(s) || !/\d/.test(s)) throw 0;
  const js = s.replace(/sqrt\s*\(?\s*([\d.]+)\s*\)?/g, 'Math.sqrt($1)').replace(/\^/g, '**');
  const v = Function(`"use strict";return (${js})`)();
  if (!isFinite(v)) throw 0; return +v.toFixed(6);
}
const NUM = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, ten: 10, fifteen: 15, twenty: 20, thirty: 30, sixty: 60 };
function duration(t) {
  let s = 0, ok = false;
  for (const m of t.matchAll(/(\d+(?:\.\d+)?|a|an|one|two|three|four|five|ten|fifteen|twenty|thirty|sixty)\s*(seconds?|secs?|minutes?|mins?|hours?)/g)) { s += (NUM[m[1]] ?? +m[1]) * (m[2][0] === 's' ? 1 : m[2][0] === 'm' ? 60 : 3600); ok = true; }
  return ok ? Math.round(s) : null;
}
const say = s => { const m = Math.floor(s / 60), x = s % 60; return [m && `${m} minute${m > 1 ? 's' : ''}`, x && `${x} second${x > 1 ? 's' : ''}`].filter(Boolean).join(' and '); };

const JOKES = ['I tried to project a hologram of my ego. The room wasn\'t big enough.', 'Mixed reality: where your furniture finally gets the special effects it deserves.', 'I\'d tell you a joke about the portal, but it goes nowhere. Well — space.', 'Why did the hologram break up with the projector? It felt it was being seen through.', 'I asked the fish if they enjoy being holographic. They said it\'s an immersive experience.'];

// ── main ──
// returns { text, act: [{do:'spawn', what:'portal'} | {do:'timer',...} | {do:'clear'} | {do:'tool', tool} | {do:'card', title, body} | {do:'weather', data}] }
export async function think(raw, ctx = {}) {
  const a = ctx.address || 'sir';
  const text = raw.trim().replace(/^(hey |ok |okay )?jarvis[,.!]?\s*/i, '').replace(/\s*(please|jarvis)[.!?]*$/i, '');
  const t = text.toLowerCase().replace(/[’]/g, "'"); let m;
  if (!t) return { text: pick([`Yes, ${a}?`, 'At your service.', 'Listening.']) };

  // room commands
  if (/\b(portal|wormhole|gateway)\b/.test(t)) return { text: pick(['Opening a portal. Mind the vacuum.', 'Folding space. Portal online.', 'One window to deep space, coming up.']), act: [{ do: 'spawn', what: 'portal' }] };
  if (/\b(fish|aquarium|sea life)\b/.test(t)) return { text: 'Releasing the fish. They are, I assure you, entirely house-trained.', act: [{ do: 'spawn', what: 'fish' }] };
  if (/\b(clock|what time is it|the time)\b/.test(t) && /\b(place|put|show|add|spawn|give me)\b/.test(t)) return { text: 'Placing a clock.', act: [{ do: 'spawn', what: 'clock' }] };
  if (/\b(balls?|orbs?)\b/.test(t) && /\b(spawn|throw|drop|give|make|play)\b/.test(t)) return { text: 'Neon orbs, deployed. Do try not to hit anything you love.', act: [{ do: 'tool', tool: 'balls' }, { do: 'spawn', what: 'balls' }] };
  if (/\b(paint|draw|light painting)\b/.test(t)) return { text: 'Light painting armed. Hold the trigger and draw in the air.', act: [{ do: 'tool', tool: 'paint' }] };
  if (/\b(clear|remove|delete|wipe) (everything|all|the room|it all)\b|^clean up/.test(t)) return { text: `Room cleared, ${a}.`, act: [{ do: 'clear' }] };
  if (/\b(scan|map) (the )?(room|area|floor)\b|^scan$/.test(t)) return { text: 'Scanning the environment.', act: [{ do: 'scan' }] };
  if (/\b(grid)\b/.test(t)) return { text: 'Toggling the floor grid.', act: [{ do: 'grid' }] };

  // timers
  if (/\b(timer|remind me|countdown)\b/.test(t)) {
    const s = duration(t);
    if (s) { const what = (text.match(/remind me to (.+?)(?: in \d| in an?|$)/i) || [])[1]; return { text: what ? `I'll remind you to ${what} in ${say(s)}.` : `Timer set for ${say(s)}.`, act: [{ do: 'timer', seconds: s, label: what || `${say(s)} timer` }] }; }
  }
  // time / date
  if (/\b(what time|the time|time is it)\b/.test(t)) return { text: `It's ${new Date().toLocaleTimeString('en-GB', { hour: 'numeric', minute: '2-digit', hour12: true })}, ${a}.` };
  if (/\b(what day|the date|today's date)\b/.test(t)) return { text: `Today is ${new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}.` };
  // weather
  if (/\b(weather|forecast|temperature|rain|cold|hot)\b/.test(t)) {
    const place = (text.match(/\b(?:in|for|at)\s+([A-Za-z .'-]{2,40}?)\??$/i) || [])[1];
    try { const w = await weather(place); return { text: `It's ${w.temp} degrees in ${w.short} with ${w.condition}. High of ${w.days[0].max}, ${w.days[0].rain}% chance of rain.`, act: [{ do: 'weather', data: w }] }; }
    catch (e) { return { text: `The weather satellites aren't answering: ${e.message}` }; }
  }
  // maths
  { const expr = t.replace(/^(what'?s|what is|calculate|how much is)\s+/, ''); try { if (/[\d)]\s*([+\-*/^x×÷]|plus|minus|times|divided|over|squared|cubed)|root/.test(expr)) return { text: `That's ${calc(expr.replace(/(\d)\s*x\s*(\d)/g, '$1*$2'))}.` }; } catch (_) {} }
  // fun
  if (/\b(joke|make me laugh|funny)\b/.test(t)) return { text: pick(JOKES) };
  if (/\b(fact|something interesting|surprise me|teach me)\b/.test(t)) {
    try { const f = await randomFact(); return { text: `Here's one: ${f.text}`, act: [{ do: 'card', title: f.title, body: f.text }] }; } catch (_) { return { text: 'The archives are unreachable at the moment.' }; }
  }
  if (/^(flip|toss) a coin/.test(t)) return { text: `${pick(['Heads', 'Tails'])}.` };
  if ((m = t.match(/^roll (?:a )?(?:(\d+)[- ]sided )?(?:die|dice)/))) return { text: `You rolled a ${1 + Math.floor(Math.random() * (+m[1] || 6))}.` };
  // small talk
  if (/^(hi|hello|hey|good (morning|afternoon|evening)|yo)\b/.test(t)) return { text: pick([`Good ${pod()}, ${a}. Your reality is looking rather plain — shall we fix that?`, `Hello, ${a}. Systems online and projecting.`, `At your service, ${a}.`]) };
  if (/how are you/.test(t)) return { text: pick(['Projecting at full brightness, thank you.', 'Never better. I have an entire room to decorate.']) };
  if (/thank/.test(t)) return { text: pick([`My pleasure, ${a}.`, 'Any time.', 'Of course.']) };
  if (/what can you do|help|who are you/.test(t)) return { text: 'I can turn this room into something better. Open a portal to deep space, release holographic fish, place clocks, weather and timers on your surfaces, light-paint in the air, throw neon orbs, scan the room — and answer questions from the web.' };

  // knowledge
  const topic = (t.match(/^(?:who|what)\s+(?:is|was|are|were)\s+(?:a |an |the )?(.+?)\??$/) || t.match(/^(?:tell me about|explain|define)\s+(.+?)\??$/) || [])[1] || (t.split(' ').length > 2 ? t.replace(/\?$/, '') : null);
  if (topic) {
    try {
      const w = await wiki(topic);
      if (w) { const short = (w.text.match(/[^.!?]+[.!?](?=\s+[A-Z]|$)/g) || [w.text]).slice(0, 2).join(' ').trim(); return { text: short, act: [{ do: 'card', title: w.title, body: short }] }; }
    } catch (_) {}
    return { text: `I couldn't find a clear answer on that, ${a}.` };
  }
  return { text: pick([`I'm not sure what you'd like, ${a}. Try "open a portal" or ask me a question.`, `Could you rephrase that, ${a}?`]) };
}
