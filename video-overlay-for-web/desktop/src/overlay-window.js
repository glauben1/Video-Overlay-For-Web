'use strict';

const { BrowserWindow } = require('electron');
const { overlayMargin, windowBounds } = require('./geometry');

/**
 * The transparent, frameless, always-on-top window that shows the video.
 *
 * Click-through relies on Electron's setIgnoreMouseEvents(true), which sets the
 * Win32 extended styles WS_EX_LAYERED | WS_EX_TRANSPARENT. Windows then routes
 * every mouse message to the window underneath, so this is real input
 * passthrough and not just visual transparency. `focusable: false` adds
 * WS_EX_NOACTIVATE so the overlay can never take keyboard focus.
 */
class OverlayWindow {
  constructor({ preload, html, icon, logger }) {
    this.preload = preload;
    this.html = html;
    this.icon = icon;
    this.logger = logger;
    this.win = null;
    this.hit = false; // pointer is over an interactive part (only used when click-through is off)
    this._mouseKey = '';
    this._topKey = '';
  }

  get webContents() {
    return this.win && !this.win.isDestroyed() ? this.win.webContents : null;
  }

  create(settings, port) {
    const margin = overlayMargin(settings.width, settings.height, settings.ambient, settings.ambientSize);
    const b = windowBounds(settings, margin);
    this.win = new BrowserWindow({
      ...b,
      show: false,
      frame: false,
      transparent: true,
      backgroundColor: '#00000000',
      hasShadow: false,
      resizable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      thickFrame: false,
      skipTaskbar: true,
      focusable: false,
      enableLargerThanScreen: true,
      alwaysOnTop: settings.alwaysOnTop,
      icon: this.icon,
      title: 'Video Overlay',
      webPreferences: {
        preload: this.preload,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        spellcheck: false,
        backgroundThrottling: false,
        autoplayPolicy: 'no-user-gesture-required',
      },
    });
    const wc = this.win.webContents;
    wc.setWindowOpenHandler(() => ({ action: 'deny' }));
    wc.on('will-navigate', (e) => e.preventDefault());
    wc.on('console-message', (_e, level, message, line, source) => {
      if (level >= 2) this.logger.warn('overlay console:', message, `${source}:${line}`);
    });
    this.win.on('closed', () => {
      this.win = null;
    });
    this.win.loadFile(this.html, { query: { port: String(port) } }).catch((err) => this.logger.error('overlay load failed', err));
    return this.win;
  }

  /** Pushes the current settings to the native window. Cheap and idempotent. */
  apply(s) {
    const win = this.win;
    if (!win || win.isDestroyed()) return;

    const margin = overlayMargin(s.width, s.height, s.ambient, s.ambientSize);
    const b = windowBounds(s, margin);
    const cur = win.getBounds();
    if (cur.x !== b.x || cur.y !== b.y || cur.width !== b.width || cur.height !== b.height) {
      win.setBounds(b, false);
    }

    const topKey = String(s.alwaysOnTop);
    if (topKey !== this._topKey) {
      this._topKey = topKey;
      win.setAlwaysOnTop(s.alwaysOnTop, 'screen-saver');
      if (s.alwaysOnTop && win.isVisible()) win.moveTop();
    }

    this._applyMouse(s);

    if (s.visible && !win.isVisible()) {
      win.showInactive(); // never activates, so the game keeps focus
      if (s.alwaysOnTop) win.moveTop();
    } else if (!s.visible && win.isVisible()) {
      win.hide();
    }
  }

  _applyMouse(s) {
    const win = this.win;
    const ignore = s.clickThrough || !this.hit;
    const key = `${s.clickThrough}|${ignore}`;
    if (key === this._mouseKey) return;
    this._mouseKey = key;
    if (s.clickThrough) {
      // Complete passthrough: no forwarding, the window never sees the mouse.
      win.setIgnoreMouseEvents(true);
    } else {
      // Interactive mode: transparent areas pass clicks through, the video area does not.
      win.setIgnoreMouseEvents(ignore, { forward: true });
    }
  }

  setHit(hit, settings) {
    this.hit = !!hit;
    if (this.win && !this.win.isDestroyed()) this._applyMouse(settings);
  }

  /** Re-asserts the topmost position (games in borderless mode can push other topmost windows down). */
  raise(s) {
    const win = this.win;
    if (win && !win.isDestroyed() && s.visible && s.alwaysOnTop && win.isVisible()) win.moveTop();
  }

  send(channel, payload) {
    const wc = this.webContents;
    if (wc && !wc.isLoading()) wc.send(channel, payload);
  }

  destroy() {
    if (this.win && !this.win.isDestroyed()) this.win.destroy();
  }
}

module.exports = { OverlayWindow };
