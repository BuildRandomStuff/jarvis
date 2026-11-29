// JARVIS Core — things he can actually do on this PC. Everything is whitelisted:
// no free-form shell commands ever reach the system.
const { spawn } = require('child_process');
const os = require('os');

const SITES = {
  youtube: 'https://www.youtube.com', google: 'https://www.google.com', gmail: 'https://mail.google.com', 'google maps': 'https://maps.google.com', maps: 'https://maps.google.com',
  github: 'https://github.com', reddit: 'https://www.reddit.com', netflix: 'https://www.netflix.com', amazon: 'https://www.amazon.com', wikipedia: 'https://en.wikipedia.org',
  twitter: 'https://x.com', x: 'https://x.com', instagram: 'https://www.instagram.com', facebook: 'https://www.facebook.com', linkedin: 'https://www.linkedin.com',
  twitch: 'https://www.twitch.tv', 'google drive': 'https://drive.google.com', drive: 'https://drive.google.com', 'google calendar': 'https://calendar.google.com', calendar: 'https://calendar.google.com',
  chatgpt: 'https://chatgpt.com', claude: 'https://claude.ai', outlook: 'https://outlook.live.com', 'bbc news': 'https://www.bbc.co.uk/news', news: 'https://news.google.com', weather: 'https://weather.com',
  'stack overflow': 'https://stackoverflow.com', stackoverflow: 'https://stackoverflow.com', ebay: 'https://www.ebay.com', 'disney plus': 'https://www.disneyplus.com', hulu: 'https://www.hulu.com', roblox: 'https://www.roblox.com'
};

// app name -> how to launch it. "proto" = URI handler, "exe" = program on PATH / App Paths.
const APPS = {
  notepad: { exe: 'notepad.exe' }, calculator: { exe: 'calc.exe' }, calc: { exe: 'calc.exe' }, paint: { exe: 'mspaint.exe' },
  'file explorer': { exe: 'explorer.exe' }, explorer: { exe: 'explorer.exe' }, files: { exe: 'explorer.exe' },
  'task manager': { exe: 'taskmgr.exe' }, settings: { proto: 'ms-settings:' }, 'control panel': { exe: 'control.exe' },
  terminal: { exe: 'wt.exe' }, 'command prompt': { exe: 'cmd.exe' }, powershell: { exe: 'powershell.exe' },
  spotify: { proto: 'spotify:' }, discord: { proto: 'discord:' }, steam: { proto: 'steam:' }, 'microsoft store': { proto: 'ms-windows-store:' }, store: { proto: 'ms-windows-store:' },
  edge: { proto: 'microsoft-edge:https://www.bing.com' }, 'microsoft edge': { proto: 'microsoft-edge:https://www.bing.com' }, chrome: { exe: 'chrome.exe' }, 'google chrome': { exe: 'chrome.exe' }, firefox: { exe: 'firefox.exe' },
  word: { exe: 'winword.exe' }, excel: { exe: 'excel.exe' }, powerpoint: { exe: 'powerpnt.exe' }, outlook: { exe: 'outlook.exe' },
  'vs code': { exe: 'code' }, vscode: { exe: 'code' }, 'visual studio code': { exe: 'code' },
  camera: { proto: 'microsoft.windows.camera:' }, clock: { proto: 'ms-clock:' }, alarms: { proto: 'ms-clock:' }, photos: { proto: 'ms-photos:' }, mail: { proto: 'outlookmail:' },
  'snipping tool': { proto: 'ms-screenclip:' }, 'screen snip': { proto: 'ms-screenclip:' }, 'sound settings': { proto: 'ms-settings:sound' }, 'wifi settings': { proto: 'ms-settings:network-wifi' },
  'bluetooth settings': { proto: 'ms-settings:bluetooth' }, 'display settings': { proto: 'ms-settings:display' }
};

function detached(cmd, args) {
  const p = spawn(cmd, args, { detached: true, stdio: 'ignore', windowsHide: true });
  p.on('error', () => {}); p.unref();
}

function openUrl(raw) {
  let url = String(raw).trim();
  if (!/^https?:\/\//i.test(url)) url = 'https://' + url;
  const u = new URL(url); // throws if invalid
  if (!/^https?:$/.test(u.protocol)) throw new Error('Only web addresses can be opened.');
  try { require('electron').shell.openExternal(u.href); }
  catch (_) { detached('rundll32.exe', ['url.dll,FileProtocolHandler', u.href]); }
  return u.href;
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
  if (app.proto) { try { require('electron').shell.openExternal(app.proto); } catch (_) { detached('cmd.exe', ['/c', 'start', '', app.proto]); } }
  else detached('cmd.exe', ['/c', 'start', '', app.exe]);
  return n;
}

// Media / volume keys via WScript.Shell (virtual key codes 173-179).
const KEYS = { mute: 173, 'volume down': 174, 'volume up': 175, next: 176, previous: 177, stop: 178, playpause: 179 };
function mediaKey(which, times = 1) {
  const code = KEYS[which];
  if (!code || process.platform !== 'win32') return false;
  const n = Math.max(1, Math.min(25, times | 0));
  detached('powershell.exe', ['-NoProfile', '-WindowStyle', 'Hidden', '-Command', `$w=New-Object -ComObject WScript.Shell; 1..${n} | % { $w.SendKeys([char]${code}) }`]);
  return true;
}

function lockScreen() { if (process.platform === 'win32') detached('rundll32.exe', ['user32.dll,LockWorkStation']); }

// ---- System telemetry ----
let lastCpu = os.cpus();
function cpuLoad() {
  const now = os.cpus();
  let idle = 0, total = 0;
  now.forEach((c, i) => {
    const p = lastCpu[i] || c;
    for (const k in c.times) total += c.times[k] - p.times[k];
    idle += c.times.idle - p.times.idle;
  });
  lastCpu = now;
  return total > 0 ? Math.round((1 - idle / total) * 100) : 0;
}
function telemetry() {
  const total = os.totalmem(), free = os.freemem();
  const nets = Object.values(os.networkInterfaces()).flat().filter(n => n && !n.internal && n.family === 'IPv4');
  return {
    cpu: cpuLoad(), cores: os.cpus().length, cpuModel: (os.cpus()[0]?.model || '').replace(/\s+/g, ' ').trim(),
    memUsed: Math.round((total - free) / 1073741824 * 10) / 10, memTotal: Math.round(total / 1073741824 * 10) / 10, mem: Math.round((1 - free / total) * 100),
    uptime: os.uptime(), host: os.hostname(), platform: `${os.type()} ${os.release()}`, network: nets.length ? 'ONLINE' : 'OFFLINE'
  };
}

module.exports = { SITES, APPS, openUrl, resolveSite, openApp, mediaKey, lockScreen, telemetry };
