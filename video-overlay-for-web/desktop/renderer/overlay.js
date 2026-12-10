(() => {
  'use strict';
  const api = window.overlayApi;
  const params = new URLSearchParams(location.search);
  const PORT = Number(params.get('port')) || 47615;
  const $ = (id) => document.getElementById(id);
  const root = $('root');
  const box = $('box');
  const vid = $('v');
  const grip = $('grip');
  const glowWrap = $('glowWrap');
  const gc = [$('g0'), $('g1')];
  const gctx = gc.map((c) => c.getContext('2d'));
  const GW = gc[0].width;
  const GH = gc[0].height;
  const tiny = document.createElement('canvas'); // video is first averaged down to 32x18
  tiny.width = 32;
  tiny.height = 18;
  const tctx = tiny.getContext('2d');
  tctx.imageSmoothingQuality = 'high';

  let S = null; // latest settings from the main process
  let crop = null; // visible region of the captured frame, as fractions {fx, fy, fw, fh}
  let streaming = false;
  let lastReport = { streaming: null, aspect: 0 };

  document.addEventListener('contextmenu', (e) => e.preventDefault());

  // ---------------------------------------------------------------- layout
  function regionPx() {
    const fw = vid.videoWidth;
    const fh = vid.videoHeight;
    if (S.cropToVideo && crop) return { x: crop.fx * fw, y: crop.fy * fh, w: crop.fw * fw, h: crop.fh * fh, fw, fh };
    return { x: 0, y: 0, w: fw, h: fh, fw, fh };
  }

  function layout() {
    if (!S) return;
    const st = root.style;
    st.setProperty('--m', S.margin + 'px');
    st.setProperty('--w', S.width + 'px');
    st.setProperty('--h', S.height + 'px');
    st.opacity = String(S.opacity);
    glowWrap.style.opacity = String(S.ambientIntensity);
    root.classList.toggle('interactive', !S.clickThrough);
    root.classList.toggle('framed', !S.borderless);
    root.classList.toggle('ambient', S.ambient);
    root.classList.toggle('streaming', streaming);
    vid.volume = S.volume;
    vid.muted = S.muted;

    let aspect = lastReport.aspect;
    if (vid.videoWidth && vid.videoHeight) {
      const r = regionPx();
      // Fit the visible region into the box without distortion (letterbox if shapes differ).
      const s = Math.min(S.width / r.w, S.height / r.h);
      const ox = (S.width - r.w * s) / 2;
      const oy = (S.height - r.h * s) / 2;
      vid.style.width = r.fw * s + 'px';
      vid.style.height = r.fh * s + 'px';
      vid.style.left = ox - r.x * s + 'px';
      vid.style.top = oy - r.y * s + 'px';
      aspect = r.w / r.h;
    }
    report(aspect);
    syncAmbient();
  }

  function report(aspect) {
    const changed = lastReport.streaming !== streaming || Math.abs(aspect - lastReport.aspect) > lastReport.aspect * 0.005;
    if (!changed) return;
    lastReport = { streaming, aspect };
    api.reportStream({ streaming, aspect: aspect || null });
  }

  // ---------------------------------------------------------------- ambient
  // Every SAMPLE_MS the video is averaged into a tiny image, blurred and brightened at
  // 64x36 (practically free), drawn into the hidden canvas, and cross-faded in by the
  // compositor. Fade is shorter than the interval, so two fades never overlap.
  const SAMPLE_MS = 400;
  const FADE_MS = 350;
  let ambientTimer = null;
  let gtop = 1;
  function sampleAmbient() {
    if (!S || !S.ambient || !streaming || vid.readyState < 2 || !vid.videoWidth) return;
    const r = regionPx();
    tctx.drawImage(vid, r.x, r.y, r.w, r.h, 0, 0, tiny.width, tiny.height);
    const next = 1 - gtop;
    const c = gctx[next];
    c.clearRect(0, 0, GW, GH);
    c.filter = 'blur(2.5px) saturate(1.8) brightness(1.35)';
    c.drawImage(tiny, -4, -4, GW + 8, GH + 8); // overscan so the blur never fades at the borders
    c.filter = 'none';
    const el = gc[next];
    el.style.transition = 'none';
    el.style.opacity = '0';
    el.style.zIndex = '2';
    gc[gtop].style.zIndex = '1';
    void el.offsetWidth; // apply the reset before animating
    el.style.transition = `opacity ${FADE_MS}ms linear`;
    el.style.opacity = '1';
    gtop = next;
  }
  function syncAmbient() {
    const want = S && S.ambient && streaming;
    if (want && !ambientTimer) {
      sampleAmbient();
      ambientTimer = setInterval(sampleAmbient, SAMPLE_MS);
    }
    if (!want && ambientTimer) {
      clearInterval(ambientTimer);
      ambientTimer = null;
    }
    if (!(S && S.ambient)) {
      for (let i = 0; i < 2; i++) {
        gctx[i].clearRect(0, 0, GW, GH);
        gc[i].style.transition = 'none';
        gc[i].style.opacity = '0';
      }
    }
  }

  // ---------------------------------------------------------------- crop info from the extension
  function setRect(msg) {
    const vp = msg.vp;
    const r = msg.rect;
    crop = null;
    if (vp && r && vp.w > 0 && vp.h > 0) {
      const x0 = Math.max(0, r.x);
      const y0 = Math.max(0, r.y);
      const x1 = Math.min(vp.w, r.x + r.w);
      const y1 = Math.min(vp.h, r.y + r.h);
      if (x1 - x0 >= 40 && y1 - y0 >= 24) {
        crop = { fx: x0 / vp.w, fy: y0 / vp.h, fw: (x1 - x0) / vp.w, fh: (y1 - y0) / vp.h };
      }
    }
    layout();
  }

  // ---------------------------------------------------------------- video stream (WebRTC receiver)
  let ws = null;
  let pc = null;
  let retry = null;
  let queue = Promise.resolve();

  function send(obj) {
    if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(obj));
  }

  function closePc() {
    if (pc) {
      pc.ontrack = pc.onicecandidate = pc.onconnectionstatechange = null;
      try { pc.close(); } catch (_) { /* ignore */ }
      pc = null;
    }
    vid.srcObject = null;
    streaming = false;
    crop = null;
    layout();
  }

  async function onOffer(msg) {
    closePc();
    pc = new RTCPeerConnection({ iceServers: [], bundlePolicy: 'max-bundle' });
    const mine = pc;
    pc.onicecandidate = (e) => { if (e.candidate && pc === mine) send({ type: 'candidate', candidate: e.candidate.toJSON() }); };
    pc.ontrack = (e) => {
      const stream = e.streams && e.streams[0];
      if (stream && vid.srcObject !== stream) vid.srcObject = stream;
      vid.play().catch(() => {});
    };
    pc.onconnectionstatechange = () => {
      if (pc !== mine) return;
      if (['failed', 'closed', 'disconnected'].includes(mine.connectionState)) {
        streaming = false;
        layout();
      }
    };
    await pc.setRemoteDescription(msg.description);
    const answer = await pc.createAnswer();
    await pc.setLocalDescription(answer);
    send({ type: 'answer', description: pc.localDescription.toJSON() });
  }

  async function handle(msg) {
    switch (msg.type) {
      case 'offer': return onOffer(msg);
      case 'candidate':
        if (pc && pc.remoteDescription && msg.candidate) await pc.addIceCandidate(msg.candidate).catch(() => {});
        return undefined;
      case 'rect': return setRect(msg);
      case 'stop':
      case 'source-gone': return closePc();
      default: return undefined;
    }
  }

  vid.addEventListener('playing', () => { streaming = true; layout(); });
  vid.addEventListener('loadedmetadata', layout);
  vid.addEventListener('resize', layout);

  function connect() {
    clearTimeout(retry);
    ws = new WebSocket(`ws://127.0.0.1:${PORT}`);
    ws.onopen = () => send({ type: 'hello', role: 'viewer' });
    ws.onmessage = (ev) => {
      let msg;
      try { msg = JSON.parse(ev.data); } catch (_) { return; }
      queue = queue.then(() => handle(msg)).catch((err) => console.error('signalling error', err));
    };
    ws.onclose = () => {
      closePc();
      retry = setTimeout(connect, 1500);
    };
    ws.onerror = () => {};
  }

  // ---------------------------------------------------------------- mouse (only relevant when click-through is OFF)
  let dragging = false;
  let lastHit = false;
  let raf = 0;

  document.addEventListener('mousemove', (e) => {
    if (!S || S.clickThrough || dragging) return;
    const hit = !!(e.target.closest && e.target.closest('[data-hit]'));
    if (hit !== lastHit) {
      lastHit = hit;
      api.setHit(hit);
    }
  });
  document.addEventListener('mouseleave', () => {
    if (lastHit && !dragging) { lastHit = false; api.setHit(false); }
  });

  box.addEventListener('pointerdown', (e) => {
    if (!S || S.clickThrough || e.button !== 0 || (e.target.closest && e.target.closest('button'))) return;
    dragging = true;
    box.setPointerCapture(e.pointerId);
    api.drag('start', e.target === grip ? 'resize' : 'move');
    e.preventDefault();
  });
  box.addEventListener('pointermove', () => {
    if (!dragging || raf) return;
    raf = requestAnimationFrame(() => { raf = 0; api.drag('move'); });
  });
  const endDrag = () => {
    if (!dragging) return;
    dragging = false;
    api.drag('end');
  };
  box.addEventListener('pointerup', endDrag);
  box.addEventListener('pointercancel', endDrag);
  $('hideBtn').addEventListener('click', () => api.hide());

  // ---------------------------------------------------------------- start
  api.onState((s) => {
    const wasClickThrough = S && S.clickThrough;
    S = s;
    if (s.clickThrough && !wasClickThrough) { lastHit = false; dragging = false; }
    layout();
  });
  connect();
  api.ready();
})();
