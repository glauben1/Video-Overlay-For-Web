'use strict';

const { globalShortcut } = require('electron');

/**
 * Registers global hotkeys. Returns one entry per hotkey with `ok=false`
 * when another application already owns the combination.
 * Repeated triggers within `debounceMs` are ignored (key auto-repeat).
 */
function registerHotkeys(defs, logger, debounceMs = 300) {
  const results = [];
  for (const def of defs) {
    let last = 0;
    let ok = false;
    try {
      ok = globalShortcut.register(def.accelerator, () => {
        const now = Date.now();
        if (now - last < debounceMs) return;
        last = now;
        try {
          def.action();
        } catch (err) {
          logger.error('hotkey action failed', def.accelerator, err);
        }
      });
      ok = ok && globalShortcut.isRegistered(def.accelerator);
    } catch (err) {
      logger.error('hotkey registration threw', def.accelerator, err);
    }
    if (!ok) logger.warn('hotkey could not be registered', def.accelerator);
    results.push({ accelerator: def.accelerator, label: def.label, ok });
  }
  return results;
}

function unregisterHotkeys() {
  globalShortcut.unregisterAll();
}

module.exports = { registerHotkeys, unregisterHotkeys };
