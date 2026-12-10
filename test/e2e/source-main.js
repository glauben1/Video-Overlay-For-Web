'use strict';
// Stand-in for Chrome: streams an animated canvas through the real extension bridge.js.
const path = require('path');
const os = require('os');
const { app, BrowserWindow } = require('electron');
app.setPath('userData', path.join(os.tmpdir(), 'ovl-e2e-source'));
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.whenReady().then(() => {
  const win = new BrowserWindow({ show: false, webPreferences: { backgroundThrottling: false } });
  win.loadFile(path.join(__dirname, 'source.html'));
  win.webContents.on('console-message', (_e, _l, msg) => console.log('[source]', msg));
});
