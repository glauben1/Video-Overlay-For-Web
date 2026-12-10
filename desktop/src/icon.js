'use strict';

const { nativeImage } = require('electron');

/** Draws the app icon (rounded square with a play triangle) without needing an image file. */
function makeIcon(size = 32) {
  const buf = Buffer.alloc(size * size * 4, 0);
  const radius = size * 0.22;
  const inRounded = (x, y) => {
    const cx = Math.min(Math.max(x, radius), size - 1 - radius);
    const cy = Math.min(Math.max(y, radius), size - 1 - radius);
    return (x - cx) ** 2 + (y - cy) ** 2 <= radius * radius;
  };
  const inTriangle = (x, y) => {
    const x0 = size * 0.38;
    const x1 = size * 0.7;
    const yMid = size / 2;
    const half = size * 0.22;
    if (x < x0 || x > x1) return false;
    const t = (x - x0) / (x1 - x0);
    return Math.abs(y - yMid) <= half * (1 - t);
  };
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4;
      if (!inRounded(x, y)) continue;
      const white = inTriangle(x, y);
      // BGRA
      buf[i] = white ? 255 : 255;
      buf[i + 1] = white ? 255 : 163;
      buf[i + 2] = white ? 255 : 74;
      buf[i + 3] = 255;
    }
  }
  return nativeImage.createFromBitmap(buf, { width: size, height: size });
}

module.exports = { makeIcon };
