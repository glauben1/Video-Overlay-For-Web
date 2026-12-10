'use strict';

const { BrowserWindow, screen } = require('electron');

/** The settings menu. Hidden instead of closed, so the hotkey can reopen it instantly. */
class SettingsWindow {
  constructor({ preload, html, icon, logger }) {
    this.preload = preload;
    this.html = html;
    this.icon = icon;
    this.logger = logger;
    this.win = null;
    this.quitting = false;
  }

  get webContents() {
    return this.win && !this.win.isDestroyed() ? this.win.webContents : null;
  }

  create() {
    this.win = new BrowserWindow({
      width: 460,
      height: 800,
      minWidth: 420,
      minHeight: 520,
      show: false,
      title: 'Video Overlay settings',
      backgroundColor: '#14171f',
      autoHideMenuBar: true,
      maximizable: false,
      fullscreenable: false,
      alwaysOnTop: true,
      icon: this.icon,
      webPreferences: {
        preload: this.preload,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        spellcheck: false,
      },
    });
    this.win.setMenu(null);
    const wc = this.win.webContents;
    wc.setWindowOpenHandler(() => ({ action: 'deny' }));
    wc.on('will-navigate', (e) => e.preventDefault());
    this.win.on('close', (e) => {
      if (!this.quitting) {
        e.preventDefault();
        this.win.hide();
      }
    });
    this.win.loadFile(this.html).catch((err) => this.logger.error('settings load failed', err));
    return this.win;
  }

  isVisible() {
    return !!this.win && !this.win.isDestroyed() && this.win.isVisible();
  }

  /** Opens on the monitor the mouse is on, so it appears where the player is looking. */
  show() {
    const win = this.win;
    if (!win || win.isDestroyed()) return;
    const display = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
    const wa = display.workArea;
    const width = Math.min(460, wa.width);
    const height = Math.min(800, wa.height - 24);
    win.setBounds({
      x: Math.round(wa.x + (wa.width - width) / 2),
      y: Math.round(wa.y + (wa.height - height) / 2),
      width,
      height,
    });
    win.setAlwaysOnTop(true, 'screen-saver');
    win.show();
    win.focus();
    win.moveTop();
  }

  hide() {
    if (this.win && !this.win.isDestroyed()) this.win.hide();
  }

  toggle() {
    if (this.isVisible()) this.hide();
    else this.show();
  }

  send(channel, payload) {
    const wc = this.webContents;
    if (wc && !wc.isLoading()) wc.send(channel, payload);
  }

  destroy() {
    this.quitting = true;
    if (this.win && !this.win.isDestroyed()) this.win.destroy();
  }
}

module.exports = { SettingsWindow };
