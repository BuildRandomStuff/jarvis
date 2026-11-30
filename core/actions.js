// JARVIS Core — things he can do on this PC.
// Every action is on a fixed allow-list: no free-form commands ever reach the system.
const { execFile } = require('child_process');
const os = require('os');

let electronShell = null;
try { electronShell = require('electron').shell; } catch (_) { /* running without Electron */ }

const SITES = {
  'youtube': 'https://www.youtube.com',
  'google': 'https://www.google.com',
  'gmail': 'https://mail.google.com',
  'google maps': 'https://maps.google.com',
  'maps': 'https://maps.google.com',
  'github': 'https://github.com',
  'reddit': 'https://www.reddit.com',
  'netflix': 'https://www.netflix.com',
  'amazon': 'https://www.amazon.com',
  'wikipedia': 'https://en.wikipedia.org',
  'twitter': 'https://x.com',
  'x': 'https://x.com',
  'instagram': 'https://www.instagram.com',
  'facebook': 'https://www.facebook.com',
  'linkedin': 'https://www.linkedin.com',
  'twitch': 'https://www.twitch.tv',
  'google drive': 'https://drive.google.com',
  'drive': 'https://drive.google.com',
  'google calendar': 'https://calendar.google.com',
  'calendar': 'https://calendar.google.com',
  'chatgpt': 'https://chatgpt.com',
  'claude': 'https://claude.ai',
  'outlook': 'https://outlook.live.com',
  'bbc news': 'https://www.bbc.co.uk/news',
  'news': 'https://news.google.com',
  'weather': 'https://weather.com',
  'stack overflow': 'https://stackoverflow.com',
  'stackoverflow': 'https://stackoverflow.com',
  'ebay': 'https://www.ebay.com',
  'disney plus': 'https://www.disneyplus.com',
  'hulu': 'https://www.hulu.com',
  'roblox': 'https://www.roblox.com'
};

// Apps are opened through their registered Windows link handlers (the same thing
// that happens when you click such a link), or by their standard program name.
const APPS = {
  'notepad': { program: 'notepad.exe' },
  'calculator': { link: 'ms-calculator:' },
  'calc': { link: 'ms-calculator:' },
  'paint': { link: 'ms-paint:' },
  'file explorer': { program: 'explorer.exe' },
  'explorer': { program: 'explorer.exe' },
  'files': { program: 'explorer.exe' },
  'task manager': { program: 'taskmgr.exe' },
  'settings': { link: 'ms-settings:' },
  'sound settings': { link: 'ms-settings:sound' },
  'wifi settings': { link: 'ms-settings:network-wifi' },
  'bluetooth settings': { link: 'ms-settings:bluetooth' },
  'display settings': { link: 'ms-settings:display' },
  'spotify': { link: 'spotify:' },
  'discord': { link: 'discord:' },
  'steam': { link: 'steam:' },
  'microsoft store': { link: 'ms-windows-store:' },
  'store': { link: 'ms-windows-store:' },
  'edge': { link: 'microsoft-edge:https://www.bing.com' },
  'microsoft edge': { link: 'microsoft-edge:https://www.bing.com' },
  'camera': { link: 'microsoft.windows.camera:' },
  'clock': { link: 'ms-clock:' },
  'alarms': { link: 'ms-clock:' },
  'photos': { link: 'ms-photos:' },
  'snipping tool': { link: 'ms-screenclip:' },
  'screen snip': { link: 'ms-screenclip:' }
};

function openWithShell(target) {
  if (electronShell) return electronShell.openExternal(target);
  // Outside Electron (e.g. `npm run server`), let Windows Explorer open it.
  execFile('explorer.exe', [target], () => {});
}

function openUrl(raw) {
  let url = String(raw).trim();
  if (!/^https?:\/\//i.test(url)) url = 'https://' + url;
  const parsed = new URL(url); // throws if invalid
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') throw new Error('Only web addresses can be opened.');
  openWithShell(parsed.href);
  return parsed.href;
}

function resolveSite(name) {
  const n = name.toLowerCase().trim().replace(/^the\s+/, '').replace(/[.!?]+$/, '');
  if (SITES[n]) return SITES[n];
  if (/^(https?:\/\/)?[\w-]+(\.[\w-]+)+(\/\S*)?$/i.test(n)) return n;
  return null;
}

function openApp(name) {
  const n = name.toLowerCase().trim().replace(/^(the|my)\s+/, '').replace(/\s+app$/, '').replace(/[.!?]+$/, '');
  const app = APPS[n];
  if (!app) return null;
  if (process.platform !== 'win32') throw new Error('App launching is set up for Windows.');
  if (app.link) openWithShell(app.link);
  else execFile(app.program, [], () => {});
  return n;
}

// Media and volume keys. Windows exposes these as virtual key codes; the standard
// Windows Script Host "SendKeys" method presses them, exactly like the keyboard keys.
const MEDIA_KEY_CODES = { 'mute': 173, 'volume down': 174, 'volume up': 175, 'next': 176, 'previous': 177, 'stop': 178, 'playpause': 179 };
function mediaKey(which, times = 1) {
  const code = MEDIA_KEY_CODES[which];
  if (!code || process.platform !== 'win32') return false;
  const presses = Math.max(1, Math.min(25, Math.floor(times)));
  const script = [
    '$shell = New-Object -ComObject WScript.Shell',
    `for ($i = 0; $i -lt ${presses}; $i++) { $shell.SendKeys([char]${code}) }`
  ].join('; ');
  execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { windowsHide: true }, () => {});
  return true;
}

// Locks the PC (same as pressing Windows + L).
function lockScreen() {
  if (process.platform !== 'win32') return;
  execFile('rundll32.exe', ['user32.dll,LockWorkStation'], () => {});
}

// ---- System telemetry ----
let lastCpu = os.cpus();
function cpuLoad() {
  const now = os.cpus();
  let idle = 0, total = 0;
  now.forEach((c, i) => {
    const prev = lastCpu[i] || c;
    for (const k in c.times) total += c.times[k] - prev.times[k];
    idle += c.times.idle - prev.times.idle;
  });
  lastCpu = now;
  return total > 0 ? Math.round((1 - idle / total) * 100) : 0;
}

function telemetry() {
  const total = os.totalmem(), free = os.freemem();
  const nets = Object.values(os.networkInterfaces()).flat().filter(n => n && !n.internal && n.family === 'IPv4');
  return {
    cpu: cpuLoad(),
    cores: os.cpus().length,
    cpuModel: (os.cpus()[0]?.model || '').replace(/\s+/g, ' ').trim(),
    memUsed: Math.round((total - free) / 1073741824 * 10) / 10,
    memTotal: Math.round(total / 1073741824 * 10) / 10,
    mem: Math.round((1 - free / total) * 100),
    uptime: os.uptime(),
    host: os.hostname(),
    platform: `${os.type()} ${os.release()}`,
    network: nets.length ? 'ONLINE' : 'OFFLINE'
  };
}

module.exports = { SITES, APPS, openUrl, resolveSite, openApp, mediaKey, lockScreen, telemetry };
