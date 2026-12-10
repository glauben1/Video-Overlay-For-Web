/*
 * OverlayBridge: sends a MediaStream to the desktop overlay over a local WebRTC
 * connection. Audio and video travel in the same stream, so WebRTC keeps them
 * lip-synced. Signalling goes through the app's loopback WebSocket; the media
 * itself never leaves the machine (no STUN/TURN servers).
 */
(function (root) {
  'use strict';

  class OverlayBridge {
    constructor(opts) {
      this.wsUrl = opts.wsUrl;
      this.onStatus = opts.onStatus || function () {};
      this.onEnded = opts.onEnded || function () {};
      this.maxBitrate = opts.maxBitrate || 16e6;
      this.preferH264 = opts.preferH264 !== false;
      this.monitorLocalAudio = opts.monitorLocalAudio !== false;
      this.stream = null;
      this.ws = null;
      this.pc = null;
      this.retry = null;
      this.queue = Promise.resolve();
      this.lastRect = null;
      this.audioCtx = null;
      this.audioNode = null;
      this.stopped = true;
      this.state = '';
    }

    start(stream) {
      this.stop();
      this.stopped = false;
      this.stream = stream;
      for (const t of stream.getTracks()) {
        t.addEventListener('ended', () => {
          if (!this.stopped && this.stream.getTracks().every((x) => x.readyState === 'ended')) this.onEnded();
        });
      }
      this._setupLocalAudio();
      this._connect();
    }

    setRect(payload) {
      this.lastRect = payload;
      this._send(Object.assign({ type: 'rect' }, payload));
    }

    stop() {
      const wasRunning = !this.stopped;
      this.stopped = true;
      clearTimeout(this.retry);
      if (wasRunning) this._send({ type: 'stop' });
      this._closePc();
      if (this.ws) {
        this.ws.onclose = null;
        try { this.ws.close(); } catch (e) { /* ignore */ }
        this.ws = null;
      }
      if (this.stream) {
        this.stream.getTracks().forEach((t) => t.stop());
        this.stream = null;
      }
      if (this.audioCtx) {
        try { this.audioCtx.close(); } catch (e) { /* ignore */ }
        this.audioCtx = null;
        this.audioNode = null;
      }
      this._setState('');
    }

    _setState(s) {
      if (s === this.state) return;
      this.state = s;
      this.onStatus(s);
    }

    // Capturing a tab mutes it in Chrome. While the overlay is not receiving, play the
    // audio locally so the user is never left with a silent tab; hand over once live.
    _setupLocalAudio() {
      const audio = this.stream.getAudioTracks();
      if (!this.monitorLocalAudio || !audio.length || typeof AudioContext === 'undefined') return;
      try {
        this.audioCtx = new AudioContext();
        this.audioNode = this.audioCtx.createMediaStreamSource(new MediaStream(audio));
        this.audioCtx.resume().catch(() => {});
        this._monitor(true);
      } catch (e) {
        this.audioCtx = null;
        this.audioNode = null;
      }
    }

    _monitor(on) {
      if (!this.audioNode) return;
      try {
        if (on) this.audioNode.connect(this.audioCtx.destination);
        else this.audioNode.disconnect();
      } catch (e) { /* not connected */ }
    }

    _send(obj) {
      if (this.ws && this.ws.readyState === 1) this.ws.send(JSON.stringify(obj));
    }

    _connect() {
      clearTimeout(this.retry);
      if (this.stopped) return;
      let ws;
      try {
        ws = new WebSocket(this.wsUrl);
      } catch (e) {
        this._setState('offline');
        this.retry = setTimeout(() => this._connect(), 1500);
        return;
      }
      this.ws = ws;
      ws.onopen = () => {
        this._send({ type: 'hello', role: 'source' });
        this._setState('waiting');
      };
      ws.onmessage = (ev) => {
        let msg;
        try { msg = JSON.parse(ev.data); } catch (e) { return; }
        this.queue = this.queue.then(() => this._handle(msg)).catch((err) => console.error('bridge', err));
      };
      ws.onclose = () => {
        this._closePc();
        this._monitor(true);
        this._setState('offline');
        if (!this.stopped) this.retry = setTimeout(() => this._connect(), 1500);
      };
      ws.onerror = () => {};
    }

    async _handle(msg) {
      if (this.stopped) return;
      switch (msg.type) {
        case 'viewer-ready':
          return this._negotiate();
        case 'answer':
          if (this.pc && this.pc.signalingState === 'have-local-offer') {
            await this.pc.setRemoteDescription(msg.description);
            await this._tuneSenders();
          }
          return undefined;
        case 'candidate':
          if (this.pc && this.pc.remoteDescription && msg.candidate) {
            await this.pc.addIceCandidate(msg.candidate).catch(() => {});
          }
          return undefined;
        case 'viewer-gone':
          this._closePc();
          this._monitor(true);
          this._setState('waiting');
          return undefined;
        default:
          return undefined;
      }
    }

    _closePc() {
      if (!this.pc) return;
      const pc = this.pc;
      this.pc = null;
      pc.onicecandidate = pc.onconnectionstatechange = null;
      try { pc.close(); } catch (e) { /* ignore */ }
    }

    async _negotiate() {
      if (!this.stream) return;
      this._closePc();
      const pc = new RTCPeerConnection({ iceServers: [], bundlePolicy: 'max-bundle' });
      this.pc = pc;
      pc.onicecandidate = (e) => {
        if (e.candidate && this.pc === pc) this._send({ type: 'candidate', candidate: e.candidate.toJSON() });
      };
      pc.onconnectionstatechange = () => {
        if (this.pc !== pc) return;
        const s = pc.connectionState;
        if (s === 'connected') {
          this._monitor(false); // overlay now plays the audio, in sync with the video
          this._setState('live');
          if (this.lastRect) this._send(Object.assign({ type: 'rect' }, this.lastRect));
        } else if (s === 'failed' || s === 'disconnected' || s === 'closed') {
          this._monitor(true);
          this._setState('waiting');
        }
      };
      for (const track of this.stream.getTracks()) {
        if (track.kind === 'video') track.contentHint = 'motion';
        const tr = pc.addTransceiver(track, { direction: 'sendonly', streams: [this.stream] });
        if (track.kind === 'video') this._preferCodecs(tr);
      }
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      this._send({ type: 'offer', description: pc.localDescription.toJSON() });
    }

    // H.264 first: Chrome can encode it in hardware, which keeps CPU use low. If the
    // overlay cannot decode it, negotiation falls back to the next codec automatically.
    _preferCodecs(transceiver) {
      if (!this.preferH264 || !transceiver.setCodecPreferences || !root.RTCRtpSender) return;
      try {
        const caps = RTCRtpSender.getCapabilities('video');
        if (!caps) return;
        const h264 = caps.codecs.filter((c) => /h264/i.test(c.mimeType));
        const rest = caps.codecs.filter((c) => !/h264/i.test(c.mimeType));
        transceiver.setCodecPreferences(h264.concat(rest));
      } catch (e) { /* keep default order */ }
    }

    async _tuneSenders() {
      if (!this.pc) return;
      for (const s of this.pc.getSenders()) {
        if (!s.track || s.track.kind !== 'video') continue;
        try {
          const p = s.getParameters();
          if (!p.encodings || !p.encodings.length) p.encodings = [{}];
          p.encodings[0].maxBitrate = this.maxBitrate;
          p.encodings[0].maxFramerate = 60;
          p.degradationPreference = 'maintain-framerate';
          await s.setParameters(p);
        } catch (e) { /* optional tuning */ }
      }
    }
  }

  root.OverlayBridge = OverlayBridge;
})(typeof self !== 'undefined' ? self : this);
