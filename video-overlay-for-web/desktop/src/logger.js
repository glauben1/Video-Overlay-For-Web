'use strict';

const fs = require('fs');
const path = require('path');

/** Minimal file logger (rotates at 512 KB). Also prints when OVERLAY_DEBUG is set. */
function createLogger(dir) {
  const file = path.join(dir, 'overlay.log');
  try {
    fs.mkdirSync(dir, { recursive: true });
    if (fs.existsSync(file) && fs.statSync(file).size > 512 * 1024) fs.renameSync(file, `${file}.old`);
  } catch (_) {
    /* logging must never crash the app */
  }
  const write = (level, args) => {
    const text = args
      .map((a) => (a instanceof Error ? a.stack || a.message : typeof a === 'string' ? a : JSON.stringify(a)))
      .join(' ');
    const line = `${new Date().toISOString()} [${level}] ${text}\n`;
    try {
      fs.appendFileSync(file, line);
    } catch (_) {
      /* ignore */
    }
    if (process.env.OVERLAY_DEBUG) process.stdout.write(line);
  };
  return {
    file,
    info: (...a) => write('info', a),
    warn: (...a) => write('warn', a),
    error: (...a) => write('error', a),
  };
}

module.exports = { createLogger };
