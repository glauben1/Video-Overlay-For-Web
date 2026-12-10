'use strict';

const { LIMITS } = require('./limits');

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/**
 * Extra transparent space around the video that is reserved for the ambient
 * glow. Zero when ambient lighting is off, so the window then matches the
 * video rectangle exactly.
 */
function overlayMargin(width, height, ambient, size = 1) {
  if (!ambient) return 0;
  const s = clamp(Number(size) || 1, 0.4, 1.6);
  return Math.round(clamp(0.2 * Math.max(width, height), 48, 240) * s);
}

/** Window bounds = video rectangle inflated by the margin. */
function windowBounds(rect, margin) {
  return {
    x: Math.round(rect.x - margin),
    y: Math.round(rect.y - margin),
    width: Math.round(rect.width + margin * 2),
    height: Math.round(rect.height + margin * 2),
  };
}

/**
 * Applies a partial change (x, y, width and/or height) to the current video
 * rectangle, honouring the aspect-ratio lock and the size limits.
 * Width wins when both width and height change with the lock on.
 */
function resolveRect(cur, patch, lock, ratio) {
  let { x, y, width, height } = cur;
  if ('x' in patch) x = patch.x;
  if ('y' in patch) y = patch.y;
  const widthChanged = 'width' in patch;
  const heightChanged = 'height' in patch;
  if (widthChanged) width = patch.width;
  if (heightChanged) height = patch.height;

  const r = clamp(Number(ratio) || 16 / 9, LIMITS.minRatio, LIMITS.maxRatio);

  if (lock && (widthChanged || heightChanged)) {
    if (heightChanged && !widthChanged) width = height * r;
    else height = width / r;

    const minWidth = Math.max(LIMITS.minW, LIMITS.minH * r);
    width = clamp(width, minWidth, LIMITS.maxSize);
    height = width / r;
    if (height > LIMITS.maxSize) {
      height = LIMITS.maxSize;
      width = height * r;
    }
  } else {
    width = clamp(width, LIMITS.minW, LIMITS.maxSize);
    height = clamp(height, LIMITS.minH, LIMITS.maxSize);
  }

  return {
    x: Math.round(clamp(x, LIMITS.coordMin, LIMITS.coordMax)),
    y: Math.round(clamp(y, LIMITS.coordMin, LIMITS.coordMax)),
    width: Math.round(width),
    height: Math.round(height),
  };
}

/** True when enough of the rectangle overlaps at least one display to grab it. */
function rectOnAnyDisplay(rect, boundsList) {
  const needW = Math.min(rect.width, 48);
  const needH = Math.min(rect.height, 27);
  return boundsList.some((b) => {
    const w = Math.min(rect.x + rect.width, b.x + b.width) - Math.max(rect.x, b.x);
    const h = Math.min(rect.y + rect.height, b.y + b.height) - Math.max(rect.y, b.y);
    return w >= needW && h >= needH;
  });
}

/** Bottom-right corner of a work area, with a small gap. */
function defaultRect(workArea, width, height, gap = 24) {
  return {
    x: Math.round(workArea.x + workArea.width - width - gap),
    y: Math.round(workArea.y + workArea.height - height - gap),
    width,
    height,
  };
}

function centerOn(bounds, width, height) {
  return {
    x: Math.round(bounds.x + (bounds.width - width) / 2),
    y: Math.round(bounds.y + (bounds.height - height) / 2),
  };
}

module.exports = { clamp, overlayMargin, windowBounds, resolveRect, rectOnAnyDisplay, defaultRect, centerOn };
