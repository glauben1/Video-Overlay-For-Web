'use strict';

// Must match SIGNALING_PORT in desktop/main.js.
const WS_URL = 'ws://127.0.0.1:47615';

let bridge = null;
let activeTab = null;

function report(type, extra) {
  chrome.runtime.sendMessage(Object.assign({ target: 'background', type, tabId: activeTab }, extra)).catch(() => {});
}

async function start(streamId, tabId) {
  stop();
  activeTab = tabId;
  const source = (extra) => ({ mandatory: Object.assign({ chromeMediaSource: 'tab', chromeMediaSourceId: streamId }, extra) });
  const videoConstraints = source({ maxWidth: 2560, maxHeight: 1440, maxFrameRate: 60 });

  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: source({}), video: videoConstraints });
  } catch (err) {
    // Some pages expose no capturable audio; still send the picture.
    stream = await navigator.mediaDevices.getUserMedia({ video: videoConstraints });
  }

  bridge = new OverlayBridge({
    wsUrl: WS_URL,
    onStatus: (state) => report('status', { state }),
    onEnded: () => report('ended'),
  });
  bridge.start(stream);
}

function stop() {
  if (bridge) {
    bridge.stop();
    bridge = null;
  }
  activeTab = null;
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (!msg || msg.target !== 'offscreen') return false;
  if (msg.type === 'start') {
    start(msg.streamId, msg.tabId).then(
      () => sendResponse({ ok: true }),
      (err) => sendResponse({ ok: false, error: String((err && err.message) || err) }),
    );
    return true; // async response
  }
  if (msg.type === 'stop') {
    stop();
    sendResponse({ ok: true });
  } else if (msg.type === 'rect' && bridge) {
    bridge.setRect(msg.payload);
  }
  return false;
});
