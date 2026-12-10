'use strict';
const test = require('node:test');
const assert = require('node:assert');
const WebSocket = require('ws');
const { SignalingServer, originAllowed, hostAllowed } = require('../desktop/src/signaling-server');

function client(port, role, headers) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}`, { headers });
    ws.inbox = [];
    ws.on('message', (d) => ws.inbox.push(JSON.parse(d.toString())));
    ws.on('open', () => {
      if (role) ws.send(JSON.stringify({ type: 'hello', role }));
      resolve(ws);
    });
    ws.on('error', reject);
  });
}
const until = async (fn) => { for (let i = 0; i < 100; i++) { if (fn()) return; await new Promise((r) => setTimeout(r, 10)); } throw new Error('timeout'); };

test('origin and host rules', () => {
  assert.ok(originAllowed(undefined));
  assert.ok(originAllowed('file://'));
  assert.ok(originAllowed('chrome-extension://' + 'a'.repeat(32)));
  assert.ok(!originAllowed('https://evil.example'));
  assert.ok(!originAllowed('http://localhost:3000'));
  assert.ok(hostAllowed('127.0.0.1:47615'));
  assert.ok(!hostAllowed('evil.example:47615'));
});

test('relays signalling between source and viewer', async () => {
  const server = new SignalingServer({ port: 0 });
  const port = await server.start();
  try {
    const viewer = await client(port, 'viewer');
    await until(() => viewer.inbox.some((m) => m.type === 'source-status' && m.connected === false));
    const source = await client(port, 'source');
    await until(() => source.inbox.some((m) => m.type === 'viewer-ready'));

    source.send(JSON.stringify({ type: 'offer', description: { sdp: 'x' } }));
    await until(() => viewer.inbox.some((m) => m.type === 'offer'));
    viewer.send(JSON.stringify({ type: 'answer', description: { sdp: 'y' } }));
    await until(() => source.inbox.some((m) => m.type === 'answer'));

    source.send(JSON.stringify({ type: 'rect', vp: { w: 1, h: 1 }, rect: null }));
    await until(() => viewer.inbox.some((m) => m.type === 'rect'));

    // unknown message types are not relayed
    source.send(JSON.stringify({ type: 'exec', cmd: 'x' }));
    source.close();
    await until(() => viewer.inbox.some((m) => m.type === 'source-gone'));
    assert.ok(!viewer.inbox.some((m) => m.type === 'exec'));
    viewer.close();
  } finally {
    await server.stop();
  }
});

test('web page origins are refused', async () => {
  const server = new SignalingServer({ port: 0 });
  const port = await server.start();
  try {
    await assert.rejects(client(port, 'viewer', { Origin: 'https://evil.example' }));
  } finally {
    await server.stop();
  }
});

test('a newer source replaces the old one', async () => {
  const server = new SignalingServer({ port: 0 });
  const port = await server.start();
  try {
    const a = await client(port, 'source');
    const closed = new Promise((r) => a.on('close', r));
    const b = await client(port, 'source');
    await closed;
    assert.ok(server.status().sourceConnected);
    b.close();
  } finally {
    await server.stop();
  }
});
