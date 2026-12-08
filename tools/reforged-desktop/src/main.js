// The game is the live site: assets (3.6 GB) stream from it and stay in Chromium's cache.
const { app, BrowserWindow, shell } = require('electron');

const SITE = 'https://1942reforged.com';

// Game audio starts before the first click, as it does once the browser has seen a gesture.
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

app.whenReady().then(() => {
  const win = new BrowserWindow({ width: 1600, height: 900, autoHideMenuBar: true, backgroundColor: '#000' });
  win.maximize();
  // Links off the site (GitHub, credits) open in the system browser.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (!url.startsWith(SITE)) { shell.openExternal(url); return { action: 'deny' }; }
    return { action: 'allow' };
  });
  win.webContents.on('before-input-event', (e, input) => {
    if (input.type === 'keyDown' && input.key === 'F11') win.setFullScreen(!win.isFullScreen());
  });
  win.loadURL(`${SITE}/play/index.html`);
});

app.on('window-all-closed', () => app.quit());
