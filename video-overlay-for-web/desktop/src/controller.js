'use strict';

const { EventEmitter } = require('events');
const { screen } = require('electron');
const { DEFAULTS } = require('./settings-store');
const { LIMITS } = require('./limits');
const { resolveRect, overlayMargin, rectOnAnyDisplay, defaultRect, centerOn, clamp } = require('./geometry');

const NUMERIC = ['x', 'y', 'width', 'height', 'opacity', 'volume', 'aspectRatio', 'ambientIntensity', 'ambientSize'];
const GEO = ['x', 'y', 'width', 'height'];

/** Single source of truth: validates every change, applies it to the windows, saves it. */
class Controller extends EventEmitter {
  constructor({ store, overlay, settingsWindow, logger }) {
    super();
    this.store = store;
    this.overlay = overlay;
    this.settingsWindow = settingsWindow;
    this.logger = logger;
    this.overlayReady = false;
    this.drag = null;
    this.hotkeys = [];
    this.errors = new Map();
    this.status = { sourceConnected: false, streaming: false, videoAspect: null };
    this.topTimer = null;
  }

  // ---- state shared with the windows ------------------------------------

  displays() {
    const primaryId = screen.getPrimaryDisplay().id;
    return screen.getAllDisplays().map((d, i) => ({
      id: d.id,
      primary: d.id === primaryId,
      bounds: d.bounds,
      label: `Display ${i + 1}${d.id === primaryId ? ' (primary)' : ''}: ${d.bounds.width}×${d.bounds.height} at ${d.bounds.x}, ${d.bounds.y}`,
    }));
  }

  fullState() {
    return {
      settings: this.store.get(),
      status: { ...this.status },
      displays: this.displays(),
      hotkeys: this.hotkeys,
      errors: [...this.errors.values()],
      saveError: this.store.lastError ? String(this.store.lastError.message || this.store.lastError) : null,
    };
  }

  overlayState(s) {
    return {
      width: s.width,
      height: s.height,
      margin: overlayMargin(s.width, s.height, s.ambient, s.ambientSize),
      opacity: s.opacity,
      borderless: s.borderless,
      clickThrough: s.clickThrough,
      ambient: s.ambient,
      ambientIntensity: s.ambientIntensity,
      cropToVideo: s.cropToVideo,
      volume: s.volume,
      muted: s.muted,
    };
  }

  broadcast() {
    const s = this.store.get();
    this.settingsWindow.send('state', this.fullState());
    if (this.overlayReady) this.overlay.send('state', this.overlayState(s));
    this.emit('change', s);
  }

  apply() {
    this.overlay.apply(this.store.get());
    this.broadcast();
  }

  setOverlayReady() {
    this.overlayReady = true;
    this.apply();
  }

  // ---- changes -----------------------------------------------------------

  patch(raw) {
    if (!raw || typeof raw !== 'object') return;
    const cur = this.store.get();
    const p = {};
    for (const k of Object.keys(DEFAULTS)) if (k in raw) p[k] = raw[k];
    for (const k of NUMERIC) {
      if (!(k in p)) continue;
      const n = Number(p[k]);
      if (typeof p[k] === 'boolean' || p[k] === null || !Number.isFinite(n)) delete p[k];
      else p[k] = n;
    }

    const lock = 'aspectLock' in p ? !!p.aspectLock : cur.aspectLock;
    if (p.aspectLock === true && !cur.aspectLock && !('aspectRatio' in p)) {
      p.aspectRatio = cur.width / cur.height; // lock to the current shape
    }
    if ('aspectRatio' in p) p.aspectRatio = clamp(p.aspectRatio, LIMITS.minRatio, LIMITS.maxRatio);
    const ratio = 'aspectRatio' in p ? p.aspectRatio : cur.aspectRatio;

    if ('aspectRatio' in p && lock && !('width' in p) && !('height' in p)) p.width = cur.width; // re-fit height

    if (GEO.some((k) => k in p)) Object.assign(p, resolveRect(cur, p, lock, ratio));

    this.store.set(p);
    this.apply();
  }

  reset() {
    const wa = screen.getPrimaryDisplay().workArea;
    const r = defaultRect(wa, DEFAULTS.width, DEFAULTS.height);
    this.store.replace({ ...DEFAULTS, x: r.x, y: r.y });
    this.apply();
  }

  placeDefault() {
    const s = this.store.get();
    const r = defaultRect(screen.getPrimaryDisplay().workArea, s.width, s.height);
    this.patch({ x: r.x, y: r.y });
  }

  /** Brings the overlay back if its monitor was unplugged or the resolution changed. */
  ensureOnScreen() {
    const s = this.store.get();
    const list = screen.getAllDisplays().map((d) => d.bounds);
    if (!rectOnAnyDisplay(s, list)) this.placeDefault();
    else this.broadcast();
  }

  moveToDisplay(id) {
    const d = screen.getAllDisplays().find((x) => x.id === Number(id));
    if (!d) return;
    const s = this.store.get();
    this.patch(centerOn(d.bounds, s.width, s.height));
  }

  fitVideoAspect() {
    const a = this.status.videoAspect;
    if (!a) return;
    const s = this.store.get();
    this.patch({ aspectRatio: a, width: s.width, height: Math.round(s.width / a) });
  }

  toggleSettings() {
    this.settingsWindow.toggle();
    this.keepOnTop();
    this.broadcast();
  }

  toggleClickThrough() {
    this.patch({ clickThrough: !this.store.get().clickThrough });
  }

  toggleOverlay() {
    this.patch({ visible: !this.store.get().visible });
  }

  // ---- dragging / resizing (driven by the overlay when interaction is on) --

  onDrag({ phase, mode }) {
    const s = this.store.get();
    if (phase === 'start') {
      if (s.clickThrough) return;
      this.drag = {
        mode: mode === 'resize' ? 'resize' : 'move',
        cursor: screen.getCursorScreenPoint(),
        rect: { x: s.x, y: s.y, width: s.width, height: s.height },
      };
    } else if (phase === 'move' && this.drag) {
      if (s.clickThrough) {
        this.drag = null;
        return;
      }
      const c = screen.getCursorScreenPoint();
      const dx = c.x - this.drag.cursor.x;
      const dy = c.y - this.drag.cursor.y;
      const r = this.drag.rect;
      if (this.drag.mode === 'move') this.patch({ x: r.x + dx, y: r.y + dy });
      else if (s.aspectLock) this.patch({ width: r.width + dx });
      else this.patch({ width: r.width + dx, height: r.height + dy });
    } else if (phase === 'end') {
      this.drag = null;
      this.store.flush();
    }
  }

  setHit(hit) {
    this.overlay.setHit(hit, this.store.get());
  }

  // ---- status -------------------------------------------------------------

  setSourceStatus({ sourceConnected }) {
    this.status.sourceConnected = !!sourceConnected;
    if (!sourceConnected) this.status.streaming = false;
    this.broadcast();
  }

  onStream({ streaming, aspect }) {
    this.status.streaming = !!streaming;
    const a = Number(aspect);
    this.status.videoAspect = Number.isFinite(a) && a > 0.2 && a < 10 ? a : this.status.videoAspect;
    this.logger.info(`stream: streaming=${this.status.streaming} aspect=${this.status.videoAspect}`);
    const s = this.store.get();
    if (streaming && s.aspectLock && this.status.videoAspect && Math.abs(this.status.videoAspect / s.aspectRatio - 1) > 0.01) {
      this.patch({ aspectRatio: this.status.videoAspect }); // keeps the lock and re-fits height
    } else {
      this.broadcast();
    }
  }

  setHotkeys(list) {
    this.hotkeys = list;
    for (const h of list) {
      if (!h.ok) this.addError(`hotkey:${h.accelerator}`, `${h.accelerator} is used by another program and could not be registered.`);
    }
    this.broadcast();
  }

  addError(key, message) {
    this.errors.set(key, message);
    this.broadcast();
  }

  // ---- keep the overlay above games ----------------------------------------

  keepOnTop() {
    if (this.settingsWindow.isVisible()) return;
    this.overlay.raise(this.store.get());
  }

  startTopKeeper() {
    this.topTimer = setInterval(() => this.keepOnTop(), 1500);
    if (this.topTimer.unref) this.topTimer.unref();
  }

  stop() {
    clearInterval(this.topTimer);
    this.store.flush();
  }
}

module.exports = { Controller };
