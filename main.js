const { app, BrowserWindow, session, ipcMain, shell } = require('electron');
const path = require('path');
const { startServer } = require('./server');

if (!app.requestSingleInstanceLock()) app.quit();

let win, origin;
function createWindow() {
  win = new BrowserWindow({
    width: 1480, height: 920, minWidth: 980, minHeight: 640,
    title: 'J.A.R.V.I.S.', backgroundColor: '#01050a', frame: false, show: false,
    icon: path.join(__dirname, 'icon.png'),
    webPreferences: { contextIsolation: true, nodeIntegration: false, preload: path.join(__dirname, 'preload.js'), autoplayPolicy: 'no-user-gesture-required', backgroundThrottling: false }
  });
  win.once('ready-to-show', () => win.show());
  win.loadURL(origin);
  // Links clicked inside the HUD open in the user's normal browser.
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:\/\//.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith(origin)) { e.preventDefault(); if (/^https?:\/\//.test(url)) shell.openExternal(url); } });
}

app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });

app.whenReady().then(async () => {
  const port = await startServer('127.0.0.1', path.join(app.getPath('userData'), 'core-data'));
  origin = `http://127.0.0.1:${port}`;
  // Microphone access is granted only to JARVIS's own local interface.
  session.defaultSession.setPermissionRequestHandler((wc, permission, cb) => cb(wc.getURL().startsWith(origin) && (permission === 'media' || permission === 'audioCapture')));
  session.defaultSession.setPermissionCheckHandler((wc, permission, requestingOrigin) => requestingOrigin?.startsWith(origin) && (permission === 'media' || permission === 'audioCapture'));
  ipcMain.on('jarvis-window', (_, cmd) => {
    if (!win) return;
    if (cmd === 'minimize') win.minimize();
    else if (cmd === 'maximize') win.isMaximized() ? win.unmaximize() : win.maximize();
    else if (cmd === 'close') win.close();
  });
  createWindow();
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});
app.on('window-all-closed', () => app.quit());
