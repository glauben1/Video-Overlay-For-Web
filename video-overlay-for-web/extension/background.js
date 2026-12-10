'use strict';

const OFFSCREEN_URL = 'offscreen.html';
const BADGES = {
  live: { text: 'LIVE', color: '#2e9e5b' },
  waiting: { text: 'WAIT', color: '#c98a1b' },
  offline: { text: 'OFF', color: '#b3413f' },
  error: { text: 'ERR', color: '#b3413f' },
};

async function getTabId() {
  const { tabId } = await chrome.storage.session.get('tabId');
  return tabId ?? null;
}
const setTabId = (tabId) => (tabId == null ? chrome.storage.session.remove('tabId') : chrome.storage.session.set({ tabId }));

function badge(kind) {
  const b = BADGES[kind];
  chrome.action.setBadgeText({ text: b ? b.text : '' });
  if (b) chrome.action.setBadgeBackgroundColor({ color: b.color });
}

async function hasOffscreen() {
  const ctx = await chrome.runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT'] });
  return ctx.length > 0;
}

async function ensureOffscreen() {
  if (await hasOffscreen()) return;
  await chrome.offscreen.createDocument({
    url: OFFSCREEN_URL,
    reasons: ['USER_MEDIA'],
    justification: 'Capture the current tab and stream it to the Video Overlay desktop app.',
  });
}

async function inject(tabId) {
  try {
    await chrome.scripting.executeScript({ target: { tabId }, files: ['content.js'] });
  } catch (err) {
    console.warn('content script not injected (cropping disabled for this tab):', err);
  }
}

async function stopCapture() {
  const tabId = await getTabId();
  await setTabId(null);
  if (await hasOffscreen()) {
    await chrome.runtime.sendMessage({ target: 'offscreen', type: 'stop' }).catch(() => {});
    await chrome.offscreen.closeDocument().catch(() => {});
  }
  if (tabId != null) chrome.tabs.sendMessage(tabId, { type: 'vob-stop' }).catch(() => {});
  badge(null);
}

async function startCapture(tab) {
  if (!tab || tab.id == null || /^(chrome|edge|about|chrome-extension|devtools):/.test(tab.url || '')) {
    badge('error');
    return;
  }
  try {
    await stopCapture();
    await ensureOffscreen();
    // Must run inside the click / shortcut that granted activeTab.
    const streamId = await chrome.tabCapture.getMediaStreamId({ targetTabId: tab.id });
    const res = await chrome.runtime.sendMessage({ target: 'offscreen', type: 'start', streamId, tabId: tab.id });
    if (!res || !res.ok) throw new Error((res && res.error) || 'capture failed');
    await setTabId(tab.id);
    badge('waiting');
    await inject(tab.id);
  } catch (err) {
    console.error('start failed', err);
    await stopCapture();
    badge('error');
  }
}

chrome.action.onClicked.addListener(async (tab) => {
  if ((await getTabId()) === tab.id) await stopCapture();
  else await startCapture(tab);
});

chrome.runtime.onMessage.addListener((msg) => {
  if (!msg || msg.target !== 'background') return;
  if (msg.type === 'status') badge(msg.state);
  else if (msg.type === 'ended') stopCapture();
});

// Page reloaded or navigated: the capture keeps running, the content script must be re-added.
chrome.tabs.onUpdated.addListener(async (tabId, info) => {
  if (info.status === 'complete' && (await getTabId()) === tabId) inject(tabId);
});
chrome.tabs.onRemoved.addListener(async (tabId) => {
  if ((await getTabId()) === tabId) await stopCapture();
});
chrome.runtime.onStartup.addListener(() => stopCapture());
