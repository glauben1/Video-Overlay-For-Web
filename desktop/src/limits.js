'use strict';

/** Shared numeric limits for overlay geometry and persisted settings. */
const LIMITS = Object.freeze({
  minW: 64,
  minH: 36,
  maxSize: 16384,
  coordMin: -32768,
  coordMax: 32768,
  minRatio: 0.2,
  maxRatio: 10,
});

module.exports = { LIMITS };
