'use strict';
const test = require('node:test');
const assert = require('node:assert');
const g = require('../desktop/src/geometry');

const cur = { x: 10, y: 20, width: 480, height: 270 };

test('width change with lock keeps ratio', () => {
  const r = g.resolveRect(cur, { width: 960 }, true, 16 / 9);
  assert.deepStrictEqual(r, { x: 10, y: 20, width: 960, height: 540 });
});
test('height change with lock drives width', () => {
  const r = g.resolveRect(cur, { height: 540 }, true, 16 / 9);
  assert.strictEqual(r.width, 960);
});
test('no lock: independent sizes and clamping', () => {
  const r = g.resolveRect(cur, { width: 1, height: 99999 }, false, 16 / 9);
  assert.strictEqual(r.width, 64);
  assert.strictEqual(r.height, 16384);
});
test('moving with lock does not resize', () => {
  const r = g.resolveRect({ ...cur, width: 481, height: 270 }, { x: -1920 }, true, 16 / 9);
  assert.deepStrictEqual([r.x, r.width, r.height], [-1920, 481, 270]);
});
test('negative coordinates (left monitor) are allowed', () => {
  assert.strictEqual(g.resolveRect(cur, { x: -2500, y: -300 }, false, 1).x, -2500);
});
test('margin is zero without ambient, bounded with it', () => {
  assert.strictEqual(g.overlayMargin(1920, 1080, false), 0);
  assert.strictEqual(g.overlayMargin(100, 50, true), 48);
  assert.strictEqual(g.overlayMargin(8000, 4000, true), 240);
  assert.strictEqual(g.overlayMargin(1000, 500, true, 1.5), 300);
  assert.strictEqual(g.overlayMargin(1000, 500, true, 0.5), 100);
  assert.strictEqual(g.overlayMargin(1000, 500, false, 1.5), 0);
});
test('window bounds inflate by margin', () => {
  assert.deepStrictEqual(g.windowBounds(cur, 30), { x: -20, y: -10, width: 540, height: 330 });
});
test('rectOnAnyDisplay', () => {
  const d = [{ x: 0, y: 0, width: 1920, height: 1080 }];
  assert.ok(g.rectOnAnyDisplay(cur, d));
  assert.ok(!g.rectOnAnyDisplay({ ...cur, x: 5000 }, d));
  assert.ok(!g.rectOnAnyDisplay({ ...cur, x: 1915, width: 400 }, d));
});
