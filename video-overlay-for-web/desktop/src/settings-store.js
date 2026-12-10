'use strict';

const fs = require('fs');
const path = require('path');
const { LIMITS } = require('./limits');

/** Cinematic lighting (`ambient`) and click-through are OFF by default. */
const DEFAULTS = Object.freeze({
  x: 100,
  y: 100,
  width: 480,
  height: 270,
  aspectLock: true,
  aspectRatio: 16 / 9,
  visible: true,
  alwaysOnTop: true,
  borderless: false,
  clickThrough: false,
  opacity: 1,
  ambient: false,
  ambientIntensity: 0.55,
  ambientSize: 1,
  cropToVideo: true,
  volume: 1,
  muted: false,
  launchAtLogin: false,
});

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

function number(v, lo, hi, fallback) {
  if (typeof v === 'string' && v.trim() === '') return fallback;
  if (v === null || typeof v === 'boolean') return fallback;
  const n = Number(v);
  return Number.isFinite(n) ? clamp(n, lo, hi) : fallback;
}

function boolean(v, fallback) {
  return typeof v === 'boolean' ? v : fallback;
}

/** Returns a complete, valid settings object. Unknown keys are dropped. */
function sanitize(input, base = DEFAULTS) {
  const o = input && typeof input === 'object' ? input : {};
  return {
    x: Math.round(number(o.x, LIMITS.coordMin, LIMITS.coordMax, base.x)),
    y: Math.round(number(o.y, LIMITS.coordMin, LIMITS.coordMax, base.y)),
    width: Math.round(number(o.width, LIMITS.minW, LIMITS.maxSize, base.width)),
    height: Math.round(number(o.height, LIMITS.minH, LIMITS.maxSize, base.height)),
    aspectLock: boolean(o.aspectLock, base.aspectLock),
    aspectRatio: number(o.aspectRatio, LIMITS.minRatio, LIMITS.maxRatio, base.aspectRatio),
    visible: boolean(o.visible, base.visible),
    alwaysOnTop: boolean(o.alwaysOnTop, base.alwaysOnTop),
    borderless: boolean(o.borderless, base.borderless),
    clickThrough: boolean(o.clickThrough, base.clickThrough),
    opacity: number(o.opacity, 0.1, 1, base.opacity),
    ambient: boolean(o.ambient, base.ambient),
    ambientIntensity: number(o.ambientIntensity, 0.05, 1, base.ambientIntensity),
    ambientSize: number(o.ambientSize, 0.4, 1.6, base.ambientSize),
    cropToVideo: boolean(o.cropToVideo, base.cropToVideo),
    volume: number(o.volume, 0, 1, base.volume),
    muted: boolean(o.muted, base.muted),
    launchAtLogin: boolean(o.launchAtLogin, base.launchAtLogin),
  };
}

/** JSON settings file with debounced, atomic writes. */
class SettingsStore {
  constructor(file, { debounceMs = 300 } = {}) {
    this.file = file;
    this.debounceMs = debounceMs;
    this.timer = null;
    this.lastError = null;
    this.existedOnDisk = false;
    this.data = this._load();
  }

  _load() {
    try {
      const raw = fs.readFileSync(this.file, 'utf8');
      const parsed = JSON.parse(raw);
      this.existedOnDisk = true;
      return sanitize(parsed, DEFAULTS);
    } catch (err) {
      if (err && err.code !== 'ENOENT') {
        // Corrupt or unreadable: keep a copy for inspection and start fresh.
        try {
          fs.renameSync(this.file, `${this.file}.corrupt`);
        } catch (_) {
          /* ignore */
        }
        this.lastError = err;
      }
      return { ...DEFAULTS };
    }
  }

  get() {
    return { ...this.data };
  }

  set(patch) {
    this.data = sanitize({ ...this.data, ...patch }, this.data);
    this._schedule();
    return this.get();
  }

  replace(full) {
    this.data = sanitize(full, DEFAULTS);
    this._schedule();
    return this.get();
  }

  _schedule() {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.flush(), this.debounceMs);
    if (this.timer.unref) this.timer.unref();
  }

  flush() {
    clearTimeout(this.timer);
    this.timer = null;
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      const tmp = `${this.file}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2), 'utf8');
      fs.renameSync(tmp, this.file);
      this.lastError = null;
      return true;
    } catch (err) {
      this.lastError = err;
      return false;
    }
  }
}

module.exports = { SettingsStore, DEFAULTS, sanitize };
