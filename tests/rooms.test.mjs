import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createRoomService } from '../server/rooms.mjs';
import { createApp } from '../server/index.mjs';

test('two clients create and join a room, start a round and synchronize bomb placement', () => {
  let clock = 100000;
  const rooms = createRoomService({ now: () => clock });
  const a = randomUUID(), b = randomUUID();
  const req = (token, input) => {
    const r = rooms.handle({ token, ...input });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    return structuredClone(r.body);
  };
  const host = req(a, { action: 'create', name: 'Host', layout: 'maze' });
  const code = host.code;
  const guest = req(b, { action: 'join', code, name: 'Guest' });
  assert.equal(guest.players.length, 2);
  const start = req(a, { action: 'start', code });
  assert.equal(start.game.players.length, 4);
  const shared = req(b, { action: 'sync', code, round: start.game.start, seq: 1 });
  assert.deepEqual(start.game.field, shared.game.field);
  clock += 2400;
  req(a, { action: 'sync', code, round: start.game.start, seq: 2, drop: 1 });
  clock += 40;
  rooms.tick();
  const synced = req(b, { action: 'sync', code, round: start.game.start, seq: 2, drop: 0 });
  assert(synced.game.bombs.some(bomb => bomb.owner === host.me));
  assert(!synced.players.some(p => 'token' in p));
});

test('server serves HTML, Three.js and room API over HTTP', async t => {
  const app = createApp();
  await new Promise((resolve, reject) => app.listen(0, '127.0.0.1', resolve).on('error', reject));
  t.after(() => new Promise(resolve => app.close(resolve)));
  const base = 'http://127.0.0.1:' + app.address().port;
  const html = await fetch(base);
  assert.equal(html.status, 200);
  assert((await html.text()).includes('MAZE FUSE'));
  const js = await fetch(base + '/vendor/three.module.js', { method: 'HEAD' });
  assert.equal(js.status, 200);
  assert(js.headers.get('content-type').startsWith('text/javascript'));
  const response = await fetch(base + '/api/room', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'create', token: randomUUID() }),
  });
  assert.equal(response.status, 200);
  assert((await response.json()).code.length === 6);
});
