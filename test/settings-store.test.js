'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { SettingsStore, DEFAULTS, sanitize } = require('../desktop/src/settings-store');

const tmp = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ovl-')), 'settings.json');

test('defaults: ambient lighting and click-through are off', () => {
  assert.strictEqual(DEFAULTS.ambient, false);
  assert.strictEqual(DEFAULTS.clickThrough, false);
  assert.ok(DEFAULTS.ambientIntensity < 1 && DEFAULTS.ambientSize === 1);
  assert.strictEqual(new SettingsStore(tmp()).get().ambient, false);
});
test('persists and reloads', () => {
  const f = tmp();
  const a = new SettingsStore(f);
  a.set({ x: -300, width: 640, ambient: true, opacity: 0.5 });
  assert.ok(a.flush());
  const b = new SettingsStore(f);
  assert.ok(b.existedOnDisk);
  assert.deepStrictEqual([b.get().x, b.get().width, b.get().ambient, b.get().opacity], [-300, 640, true, 0.5]);
});
test('rejects garbage values', () => {
  const s = sanitize({ x: 'abc', width: -5, opacity: 99, ambient: 'yes', evil: 1 });
  assert.strictEqual(s.x, DEFAULTS.x);
  assert.strictEqual(s.width, 64);
  assert.strictEqual(s.opacity, 1);
  assert.strictEqual(s.ambient, false);
  assert.ok(!('evil' in s));
});
test('corrupt file falls back to defaults and is kept aside', () => {
  const f = tmp();
  fs.writeFileSync(f, '{not json');
  const s = new SettingsStore(f);
  assert.deepStrictEqual(s.get(), { ...DEFAULTS });
  assert.ok(fs.existsSync(f + '.corrupt'));
});
test('glow sliders are clamped', () => {
  const s = sanitize({ ambientIntensity: 5, ambientSize: -1 });
  assert.strictEqual(s.ambientIntensity, 1);
  assert.strictEqual(s.ambientSize, 0.4);
});
