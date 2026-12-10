'use strict';

const { Tray, Menu, app } = require('electron');

/** Tray icon: a second way into the settings if the global hotkey is taken. */
function createTray({ controller, icon }) {
  const tray = new Tray(icon);
  tray.setToolTip('Video Overlay (Ctrl+Shift+F8 opens settings)');
  let lastKey = '';

  const build = () => {
    const s = controller.store.get();
    return Menu.buildFromTemplate([
      { label: 'Settings', accelerator: 'Ctrl+Shift+F8', registerAccelerator: false, click: () => controller.toggleSettings() },
      { type: 'separator' },
      { label: 'Show overlay', type: 'checkbox', checked: s.visible, click: (i) => controller.patch({ visible: i.checked }) },
      { label: 'Mouse click-through', type: 'checkbox', checked: s.clickThrough, click: (i) => controller.patch({ clickThrough: i.checked }) },
      { label: 'Always on top', type: 'checkbox', checked: s.alwaysOnTop, click: (i) => controller.patch({ alwaysOnTop: i.checked }) },
      { label: 'Cinematic lighting', type: 'checkbox', checked: s.ambient, click: (i) => controller.patch({ ambient: i.checked }) },
      { type: 'separator' },
      { label: 'Quit', click: () => app.quit() },
    ]);
  };

  const refresh = (s) => {
    const key = [s.visible, s.clickThrough, s.alwaysOnTop, s.ambient].join();
    if (key === lastKey) return;
    lastKey = key;
    tray.setContextMenu(build());
  };
  refresh(controller.store.get());
  controller.on('change', refresh);
  tray.on('click', () => controller.toggleSettings());
  return tray;
}

module.exports = { createTray };
