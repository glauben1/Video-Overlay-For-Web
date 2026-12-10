/*
 * Injected into the captured tab. Finds the main <video> and reports where it is
 * on screen, so the overlay can crop the tab capture down to just the player.
 * It reads layout only: it never changes the page and never touches the video data.
 */
(() => {
  'use strict';
  if (window.__videoOverlayBridge) window.__videoOverlayBridge.stop();

  const POLL_MS = 400;
  let timer = null;
  let lastJson = '';
  let failures = 0;
  let scheduled = 0;

  function visible(v) {
    const r = v.getBoundingClientRect();
    if (r.width < 80 || r.height < 45) return false;
    const cs = getComputedStyle(v);
    return cs.visibility !== 'hidden' && cs.display !== 'none' && r.bottom > 0 && r.right > 0 && r.top < innerHeight && r.left < innerWidth;
  }

  function pickVideo() {
    let best = null;
    let bestScore = 0;
    for (const v of document.querySelectorAll('video')) {
      if (!visible(v)) continue;
      const r = v.getBoundingClientRect();
      const score = r.width * r.height * (v.paused ? 1 : 1000);
      if (score > bestScore) { best = v; bestScore = score; }
    }
    return best;
  }

  // The part of the element that really shows picture (excludes letterbox bars).
  function pictureRect(v) {
    const r = v.getBoundingClientRect();
    const vw = v.videoWidth;
    const vh = v.videoHeight;
    const fit = getComputedStyle(v).objectFit;
    if (!vw || !vh || fit === 'fill' || fit === 'cover' || fit === 'none') return r;
    const s = Math.min(r.width / vw, r.height / vh);
    const w = vw * s;
    const h = vh * s;
    return { left: r.left + (r.width - w) / 2, top: r.top + (r.height - h) / 2, width: w, height: h };
  }

  function report() {
    const v = pickVideo();
    const pr = v ? pictureRect(v) : null;
    const payload = {
      vp: { w: innerWidth, h: innerHeight },
      rect: pr ? { x: pr.left, y: pr.top, w: pr.width, h: pr.height } : null,
    };
    const json = JSON.stringify(payload, (_k, x) => (typeof x === 'number' ? Math.round(x) : x));
    if (json === lastJson) return;
    lastJson = json;
    chrome.runtime.sendMessage({ target: 'offscreen', type: 'rect', payload }).then(
      () => { failures = 0; },
      () => { if (++failures > 5) stop(); },
    );
  }

  function soon() {
    if (scheduled) return;
    scheduled = setTimeout(() => { scheduled = 0; report(); }, 50);
  }

  function stop() {
    clearInterval(timer);
    clearTimeout(scheduled);
    removeEventListener('resize', soon);
    removeEventListener('scroll', soon, true);
    document.removeEventListener('fullscreenchange', soon);
    chrome.runtime.onMessage.removeListener(onMessage);
    delete window.__videoOverlayBridge;
  }

  function onMessage(msg) {
    if (msg && msg.type === 'vob-stop') stop();
  }

  addEventListener('resize', soon);
  addEventListener('scroll', soon, true);
  document.addEventListener('fullscreenchange', soon);
  chrome.runtime.onMessage.addListener(onMessage);
  timer = setInterval(report, POLL_MS);
  window.__videoOverlayBridge = { stop };
  report();
})();
