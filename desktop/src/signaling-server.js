'use strict';

const http = require('http');
const { EventEmitter } = require('events');
const { WebSocketServer } = require('ws');

/** Message types that are forwarded between the Chrome extension and the overlay. */
const RELAY_TYPES = new Set(['offer', 'answer', 'candidate', 'rect', 'stop']);

/**
 * Only the desktop app itself (file:// page / no Origin) and Chrome extensions
 * may connect. Ordinary web pages always send an http(s) Origin and are refused,
 * so a website can never read or inject video.
 */
function originAllowed(origin) {
  if (origin === undefined || origin === '' || origin === 'null' || origin === 'file://') return true;
  return /^chrome-extension:\/\/[a-p]{32}$/.test(origin);
}

/** Blocks DNS-rebinding style requests: the Host header must be a loopback name. */
function hostAllowed(host) {
  return /^(127\.0\.0\.1|localhost|\[::1\]):\d+$/.test(host || '');
}

/**
 * Tiny WebRTC signalling hub on 127.0.0.1.
 *   source = Chrome extension (sends video)
 *   viewer = overlay window  (shows video)
 * The video itself never goes through this server; it only relays the SDP /
 * ICE messages so the two sides can set up a local WebRTC connection.
 */
class SignalingServer extends EventEmitter {
  constructor({ port = 47615, host = '127.0.0.1' } = {}) {
    super();
    this.port = port;
    this.host = host;
    this.source = null;
    this.viewers = new Set();
    this.httpServer = null;
    this.wss = null;
    this.heartbeat = null;
  }

  start() {
    return new Promise((resolve, reject) => {
      const httpServer = http.createServer((_req, res) => {
        res.writeHead(404);
        res.end();
      });
      const wss = new WebSocketServer({
        server: httpServer,
        maxPayload: 1024 * 1024,
        verifyClient: (info, cb) => {
          if (!originAllowed(info.origin) || !hostAllowed(info.req.headers.host)) cb(false, 403, 'Forbidden');
          else cb(true);
        },
      });
      wss.on('connection', (ws) => this._onConnection(ws));
      wss.on('error', () => {});

      const onListenError = (err) => reject(err);
      httpServer.once('error', onListenError);
      httpServer.listen(this.port, this.host, () => {
        httpServer.off('error', onListenError);
        httpServer.on('error', (err) => this.emit('error', err));
        this.port = httpServer.address().port;
        this.httpServer = httpServer;
        this.wss = wss;
        this.heartbeat = setInterval(() => this._ping(), 15000);
        if (this.heartbeat.unref) this.heartbeat.unref();
        resolve(this.port);
      });
    });
  }

  stop() {
    return new Promise((resolve) => {
      clearInterval(this.heartbeat);
      if (!this.wss) return resolve();
      for (const ws of this.wss.clients) ws.terminate();
      this.wss.close(() => {
        this.httpServer.close(() => resolve());
      });
      this.source = null;
      this.viewers.clear();
    });
  }

  status() {
    return { sourceConnected: !!this.source, viewerCount: this.viewers.size };
  }

  _ping() {
    if (!this.wss) return;
    for (const ws of this.wss.clients) {
      if (ws.isAlive === false) {
        ws.terminate();
        continue;
      }
      ws.isAlive = false;
      try {
        ws.ping();
      } catch (_) {
        /* ignore */
      }
    }
  }

  _onConnection(ws) {
    ws.isAlive = true;
    ws.role = null;
    ws.on('pong', () => {
      ws.isAlive = true;
    });
    ws.on('message', (data, isBinary) => {
      if (isBinary) return;
      let msg;
      try {
        msg = JSON.parse(data.toString());
      } catch (_) {
        return;
      }
      if (msg && typeof msg.type === 'string') this._onMessage(ws, msg);
    });
    ws.on('close', () => this._onClose(ws));
    ws.on('error', () => {});
  }

  _onMessage(ws, msg) {
    if (msg.type === 'hello') {
      if (ws.role) return;
      if (msg.role === 'source') this._addSource(ws);
      else if (msg.role === 'viewer') this._addViewer(ws);
      else ws.close(1008, 'unknown role');
      return;
    }
    if (!RELAY_TYPES.has(msg.type)) return;
    if (ws.role === 'source') {
      for (const v of this.viewers) this._send(v, msg);
    } else if (ws.role === 'viewer' && this.source) {
      this._send(this.source, msg);
    }
  }

  _addSource(ws) {
    const old = this.source;
    this.source = ws;
    ws.role = 'source';
    if (old && old !== ws) {
      old.role = null;
      old.close(4000, 'replaced by a newer source');
    }
    if (this.viewers.size) this._send(ws, { type: 'viewer-ready' });
    for (const v of this.viewers) this._send(v, { type: 'source-status', connected: true });
    this.emit('status', this.status());
  }

  _addViewer(ws) {
    ws.role = 'viewer';
    this.viewers.add(ws);
    this._send(ws, { type: 'source-status', connected: !!this.source });
    if (this.source) this._send(this.source, { type: 'viewer-ready' });
    this.emit('status', this.status());
  }

  _onClose(ws) {
    if (ws === this.source) {
      this.source = null;
      for (const v of this.viewers) this._send(v, { type: 'source-gone' });
    } else if (this.viewers.delete(ws)) {
      if (!this.viewers.size && this.source) this._send(this.source, { type: 'viewer-gone' });
    } else {
      return;
    }
    this.emit('status', this.status());
  }

  _send(ws, obj) {
    if (ws.readyState !== 1) return;
    try {
      ws.send(JSON.stringify(obj));
    } catch (_) {
      /* ignore */
    }
  }
}

module.exports = { SignalingServer, originAllowed, hostAllowed, RELAY_TYPES };
