import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  decodePen, encodePen, HUB_MAX_PLAYERS, hubMoveOk, hubRoomId, isHubRoom, pickSeat, sanitizeHubField, sanitizeHubPacket, type HubPacket,
} from '../../src/net/shared/hub.ts';

test('8 players per room, room ids', () => {
  assert.equal(HUB_MAX_PLAYERS, 8);
  assert.equal(hubRoomId(1, 3), 'w1-3');
  assert.ok(isHubRoom('w1-3'));
  assert.ok(!isHubRoom('w9-1'));
  assert.ok(!isHubRoom('lobby'));
});
test('pen codec round trip and rejects unknown animals', () => {
  const pen = [{ animal: 'bunny', size: 'big', mutation: 'gold' }, { animal: 'jelly_dragon', size: 'normal', mutation: 'none' }] as const;
  const s = encodePen(pen as never);
  assert.deepEqual(decodePen(s), pen);
  assert.equal(decodePen('999.0.0'), null);
  assert.equal(decodePen('x'), null);
  assert.deepEqual(decodePen(''), []);
});
test('sanitize fields', () => {
  assert.equal(sanitizeHubField('c', 'pink'), 'pink');
  assert.equal(sanitizeHubField('c', 'hacker'), undefined);
  assert.equal(sanitizeHubField('gun', 13), 13);
  assert.equal(sanitizeHubField('gun', 14), undefined);
  assert.equal(sanitizeHubField('s', 'range'), 'range');
  assert.equal(sanitizeHubField('s', 'fly'), undefined);
  assert.equal(sanitizeHubField('f', 20), 20);
  assert.equal(sanitizeHubField('h', ''), '');
  assert.equal(sanitizeHubField('h', '0.1.0'), '0.1.0');
  assert.equal(sanitizeHubField('h', '0.1.0,0.1.0'), undefined);
  assert.equal(sanitizeHubField('pw', -1), undefined);
});
test('packet sanitize clamps margin and rejects far / fast', () => {
  const ok = sanitizeHubPacket([1, 100, 0, -20, 0, 1, 0, 1]);
  assert.ok(ok);
  assert.equal(sanitizeHubPacket([1, 100, 500, -20, 0, 0, 0, 0]), null);
  assert.equal(sanitizeHubPacket([1, 100, 0, -20, 0, 99, 0, 0]), null);
  assert.equal(sanitizeHubPacket([1, 100, 0, -20, 0, 0, 0]), null);
});
test('move check allows walking, rejects teleport', () => {
  const a: HubPacket = [1, 0, 0, -20, 0, 0, 0, 0];
  assert.ok(hubMoveOk(a, 1000, [2, 166, 1, -20, 0, 0, 0, 0], 1166));
  assert.ok(!hubMoveOk(a, 1000, [2, 166, 40, -20, 0, 0, 0, 0], 1166));
});
test('pickSeat keeps own seat, else lowest free', () => {
  assert.equal(pickSeat([0, 1, 3], 5), 5);
  assert.equal(pickSeat([0, 1, 3], undefined), 2);
  assert.equal(pickSeat([0, 1, 2, 3, 4, 5, 6, 7], undefined), -1);
  assert.equal(pickSeat([2], 2), 0); // 내 예전 자리를 남이 차지했으면 빈 자리
});
