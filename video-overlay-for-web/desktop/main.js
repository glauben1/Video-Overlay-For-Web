'use strict';

const path = require('path');
const { app, ipcMain, screen, session } = require('electron');

if (process.env.OVERLAY_USER_DATA) app.setPath('userData', process.env.OVERLAY_USER_DATA);

const { createLogger } = require('./src/logger');
const { SettingsStore } = require('./src/settings-store');
const { SignalingServer } = require('./src/signaling-server');
const { OverlayWindow } = require('./src/overlay-window');
const { SettingsWindow } = require('./src/settings-window');
const { Controller } = require('./src/controller');
const { registerHotkeys, unregisterHotkeys } = require('./src/hotkeys');
const { createTray } = require('./src/tray');
const { makeIcon } = require('./src/icon');
const { rectOnAnyDisplay, defaultRect } = require('./src/geometry');

const SIGNALING_PORT = 47615; // must match extension/offscreen.js

// Keep video flowing while other windows (a game) cover or surround ours.
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('disable-background-timer-throttling');
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  let controller = null;
  let logger = console;

  process.on('uncaughtException', (err) => logger.error('uncaughtException', err));
  process.on('unhandledRejection', (err) => logger.error('unhandledRejection', err));

  app.on('second-instance', () => controller && controller.settingsWindow.show());
  app.on('window-all-closed', () => {}); // lives in the tray

  app.whenReady().then(async () => {
    logger = createLogger(app.getPath('userData'));
    logger.info('starting', app.getVersion());

    session.defaultSession.setPermissionRequestHandler((_wc, _perm, cb) => cb(false));
    session.defaultSession.setPermissionCheckHandler(() => false);

    const store = new SettingsStore(path.join(app.getPath('userData'), 'settings.json'));
    const firstRun = !store.existedOnDisk;
    const icon = makeIcon(32);

    const overlay = new OverlayWindow({
      preload: path.join(__dirname, 'preload', 'overlay.js'),
      html: path.join(__dirname, 'renderer', 'overlay.html'),
      icon,
      logger,
    });
    const settingsWindow = new SettingsWindow({
      preload: path.join(__dirname, 'preload', 'settings.js'),
      html: path.join(__dirname, 'renderer', 'settings.html'),
      icon,
      logger,
    });
    controller = new Controller({ store, overlay, settingsWindow, logger });

    // Background app: no Dock icon on macOS, optional start at login (installed app only).
    if (process.platform === 'darwin' && app.dock) app.dock.hide();
    let lastLogin = null;
    const syncLogin = (s) => {
      if (s.launchAtLogin === lastLogin) return;
      lastLogin = s.launchAtLogin;
      if (!app.isPackaged) return; // with `npm start` this would register the bare Electron binary
      try {
        app.setLoginItemSettings({ openAtLogin: s.launchAtLogin, openAsHidden: true });
      } catch (err) {
        logger.error('could not change start-at-login', err);
      }
    };
    controller.on('change', syncLogin);

    // Valid starting position (first run, or monitor layout changed since last time).
    const cur = store.get();
    if (firstRun || !rectOnAnyDisplay(cur, screen.getAllDisplays().map((d) => d.bounds))) {
      const r = defaultRect(screen.getPrimaryDisplay().workArea, cur.width, cur.height);
      store.set({ x: r.x, y: r.y });
    }
    if (store.lastError) controller.addError('settings-load', `Settings file was unreadable and was reset: ${store.lastError.message}`);

    // Local signalling server for the Chrome extension.
    const server = new SignalingServer({ port: SIGNALING_PORT });
    server.on('status', (st) => controller.setSourceStatus(st));
    server.on('error', (err) => logger.error('signalling server', err));
    try {
      await server.start();
      logger.info('signalling server listening on', SIGNALING_PORT);
    } catch (err) {
      logger.error('signalling server failed', err);
      controller.addError(
        'server',
        `Port ${SIGNALING_PORT} is busy (${err.code || err.message}). Close the other program or another copy of this app, then restart.`,
      );
    }

    overlay.create(store.get(), SIGNALING_PORT);
    settingsWindow.create();

    // --- IPC (every handler verifies which window sent the message) ---
    const fromOverlay = (e) => overlay.webContents && e.sender === overlay.webContents;
    const fromSettings = (e) => settingsWindow.webContents && e.sender === settingsWindow.webContents;

    ipcMain.on('overlay:ready', (e) => fromOverlay(e) && controller.setOverlayReady());
    ipcMain.on('overlay:hit', (e, hit) => fromOverlay(e) && controller.setHit(hit));
    ipcMain.on('overlay:drag', (e, d) => fromOverlay(e) && d && controller.onDrag(d));
    ipcMain.on('overlay:stream', (e, info) => fromOverlay(e) && info && controller.onStream(info));
    ipcMain.on('overlay:hide', (e) => fromOverlay(e) && controller.patch({ visible: false }));

    ipcMain.handle('settings:get', (e) => (fromSettings(e) ? controller.fullState() : null));
    ipcMain.on('settings:patch', (e, p) => fromSettings(e) && controller.patch(p));
    ipcMain.on('settings:reset', (e) => fromSettings(e) && controller.reset());
    ipcMain.on('settings:fit-video', (e) => fromSettings(e) && controller.fitVideoAspect());
    ipcMain.on('settings:move-display', (e, id) => fromSettings(e) && controller.moveToDisplay(id));
    ipcMain.on('settings:close', (e) => fromSettings(e) && settingsWindow.hide());
    ipcMain.on('app:quit', (e) => fromSettings(e) && app.quit());

    // --- hotkeys (global: work while a game has focus) ---
    controller.setHotkeys(
      registerHotkeys(
        [
          { accelerator: 'Control+Shift+F8', label: 'Open or close settings', action: () => controller.toggleSettings() },
          { accelerator: 'Control+Shift+F9', label: 'Turn click-through on or off', action: () => controller.toggleClickThrough() },
          { accelerator: 'Control+Shift+F10', label: 'Show or hide the overlay', action: () => controller.toggleOverlay() },
        ],
        logger,
      ),
    );

    syncLogin(store.get());
    createTray({ controller, icon });
    controller.startTopKeeper();

    for (const ev of ['display-added', 'display-removed', 'display-metrics-changed']) {
      screen.on(ev, () => controller.ensureOnScreen());
    }

    if (process.env.OVERLAY_SNAPSHOT) {
      // Test hook: save a picture of the overlay window, then exit.
      setTimeout(async () => {
        const img = await overlay.webContents.capturePage();
        require('fs').writeFileSync(process.env.OVERLAY_SNAPSHOT, img.toPNG());
        app.quit();
      }, Number(process.env.OVERLAY_SNAPSHOT_DELAY) || 14000);
    }

    if (firstRun) settingsWindow.win.once('ready-to-show', () => settingsWindow.show());
  });

  app.on('before-quit', () => {
    if (controller) {
      controller.stop();
      controller.settingsWindow.destroy();
      controller.overlay.destroy();
    }
    unregisterHotkeys();
  });
}
