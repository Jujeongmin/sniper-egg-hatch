/** 기지 허브 멀티: 방 찾기·자리 배정·위치·정보·닉네임·자랑·랭킹 (cd server && npx -y @agent8/gameserver-node test) */
import { HUB_MAX_PLAYERS } from '../../src/net/shared/hub.ts';
import { fieldAt } from '../../src/sim/hunt.ts';

const ROOM = 'w1-1';
const INFO = { c: 'blue', gun: 0, pw: 0, s: 'hub', d: '', f: 0 };

function spin(ms: number): void {
  const end = Date.now() + ms;
  while (Date.now() < end) { /* wait */ }
}

async function reserve(roomId: string, account: string): Promise<void> {
  const key = 'hub_book_' + roomId.split('-')[0];
  const book = (await $global.getGlobalState([key]))[key] || {};
  book[roomId] = book[roomId] || {};
  book[roomId][account] = { ...book[roomId][account], r: Date.now() };
  await $global.updateGlobalState({ [key]: book });
}

async function enter(server: any, account: string, roomId = ROOM): Promise<any> {
  await reserve(roomId, account);
  await server.simulateJoin(roomId, account);
  server.connect({ account, roomId });
  return server.hubHello(INFO);
}

async function mine(server: any, account: string, roomId = ROOM): Promise<any> {
  server.connect({ account, roomId });
  const st = await server.hubState();
  return st.users.find((u: any) => u.account === account);
}

(globalThis as any).__V8_ALWAYS_DAY = true;

describe('hub rooms and seats', () => {
  test('hubFind reserves a room and reuses it', async (server) => {
    server.connect({ account: 'finder', roomId: '__no_room__' });
    const a = await server.hubFind(1);
    expect(a.ok).toBe(true);
    const b = await server.hubFind(1);
    expect(b.roomId).toBe(a.roomId);
    expect(b.max).toBe(HUB_MAX_PLAYERS);
  });

  test('hello assigns distinct seats, keeps own seat on rejoin', async (server) => {
    const r1 = await enter(server, 's1');
    const r2 = await enter(server, 's2');
    expect(r1.ok).toBe(true);
    expect(r2.ok).toBe(true);
    expect(r1.seat !== r2.seat).toBe(true);
    server.connect({ account: 's1', roomId: ROOM });
    const again = await server.hubHello(INFO);
    expect(again.seat).toBe(r1.seat);
  });

  test('ninth player is refused', async (server) => {
    for (let i = 0; i < HUB_MAX_PLAYERS; i++) expect((await enter(server, `f${i}`)).ok).toBe(true);
    await server.simulateJoin(ROOM, 'f9');
    server.connect({ account: 'f9', roomId: ROOM });
    const r = await server.hubHello(INFO);
    expect(r.ok).toBe(false);
  });

  test('bye hides the player', async (server) => {
    await enter(server, 'byer');
    server.connect({ account: 'byer', roomId: ROOM });
    await server.hubBye();
    expect((await mine(server, 'byer')).x).toBe(2);
  });
});

describe('hub movement and info', () => {
  test('walking accepted, teleport rejected', async (server) => {
    await enter(server, 'walker');
    server.connect({ account: 'walker', roomId: ROOM });
    await server.hubMove([1, 0, 0, -20, 0, 0, 0, 0]);
    spin(200);
    await server.hubMove([2, 200, 1, -20, 0, 0, 0, 1]);
    expect((await mine(server, 'walker')).p[2]).toBe(1);
    spin(200);
    server.connect({ account: 'walker', roomId: ROOM });
    await server.hubMove([3, 400, 25, -20, 0, 0, 0, 1]);
    expect((await mine(server, 'walker')).p[2]).toBe(1);
  });

  test('info: unknown character rejected, income capped by save', async (server) => {
    await $global.updateUserState('rich', { save: { v: 1, lastSeen: Date.now(), pen: [{ animal: 'bunny', size: 'normal', mutation: 'none' }] } });
    await enter(server, 'rich');
    server.connect({ account: 'rich', roomId: ROOM });
    expect((await server.hubInfo({ c: 'hacker' })).ok).toBe(false);
    expect((await server.hubInfo({ pw: 1e12, d: '0.3.2' })).ok).toBe(true);
    const u = await mine(server, 'rich');
    expect(u.pw < 1000).toBe(true);
    // 저장에 없는 거대 금 토끼는 울타리 표시에서 빠짐
    expect(u.d).toBe('');
  });
});

describe('nickname', () => {
  test('set, duplicate refused, blocked refused', async (server) => {
    server.connect({ account: 'n1', roomId: '__no_room__' });
    expect((await server.nickSet('사냥꾼')).ok).toBe(true);
    server.connect({ account: 'n2', roomId: '__no_room__' });
    expect((await server.nickSet('사냥꾼')).ok).toBe(false);
    expect((await server.nickSet('운영자')).ok).toBe(false);
    server.connect({ account: 'n1', roomId: '__no_room__' });
    expect((await server.nickGet()).nick).toBe('사냥꾼');
  });
});

describe('auto nickname', () => {
  test('first nickGet assigns a random name, then change works at once', async (server) => {
    server.connect({ account: 'auto1', roomId: '__no_room__' });
    const r = await server.nickGet('ko');
    expect(typeof r.nick).toBe('string');
    expect(r.nick.startsWith('사냥꾼')).toBe(true);
    expect((await server.nickGet('ko')).nick).toBe(r.nick);
    expect((await server.nickSet('새이름')).ok).toBe(true);
    expect((await server.nickGet()).nick).toBe('새이름');
  });

  test('hello gives a name plate', async (server) => {
    await enter(server, 'auto2');
    const u = await mine(server, 'auto2');
    expect(typeof u.n).toBe('string');
    expect(u.n.length >= 2).toBe(true);
  });
});

describe('brag and ranking', () => {
  test('rank row counts catches and best odds', async (server) => {
    await $global.updateUserState('ranker', { save: { v: 1, lastSeen: Date.now(), range: 1e9 } });
    server.connect({ account: 'ranker', roomId: '__no_room__' });
    const e = await server.rangeEnter();
    const t = Date.now() - e.session.t0;
    const a = fieldAt(e.session.seed, e.session.maxZone, t)[0];
    const r = await server.shoot('rk-1', a.fid, t);
    expect(r.ok).toBe(true);
    const top = await server.rankTop();
    const row = top.caught.find((x: any) => x.nick !== undefined && x.v >= 1);
    expect(!!row).toBe(true);
    expect(top.best.length >= 1).toBe(true);
  });
});

describe('ghost bases', () => {
  test('a catch leaves a ghost for others, not for yourself', async (server) => {
    await $global.updateUserState('ghosty', { save: { v: 1, lastSeen: Date.now(), range: 1e9, char: 'pink' } });
    server.connect({ account: 'ghosty', roomId: '__no_room__' });
    await server.nickSet('유령님');
    const e = await server.rangeEnter();
    const t = Date.now() - e.session.t0;
    const a = fieldAt(e.session.seed, e.session.maxZone, t, e.session.reach)[0];
    expect((await server.shoot('gh-1', a.fid, t)).ok).toBe(true);
    const mine = await server.hubGhosts();
    expect(mine.ghosts.some((g: any) => g.nick === '유령님')).toBe(false);
    server.connect({ account: 'viewer', roomId: '__no_room__' });
    const r = await server.hubGhosts();
    const g = r.ghosts.find((x: any) => x.nick === '유령님');
    expect(!!g).toBe(true);
    expect(g.c).toBe('pink');
    expect(g.d.length > 0).toBe(true);
    expect(g.acc).toBe(undefined);
  });
});

describe('carried animal', () => {
  test('only an animal in the saved pen can be shown as carried', async (server) => {
    await $global.updateUserState('carrier', { save: { v: 1, lastSeen: Date.now(), pen: [{ animal: 'bunny', size: 'huge', mutation: 'gold' }] } });
    await enter(server, 'carrier');
    server.connect({ account: 'carrier', roomId: ROOM });
    expect((await server.hubInfo({ h: '0.2.2' })).ok).toBe(true);
    expect((await mine(server, 'carrier')).h).toBe('0.2.2');
    server.connect({ account: 'carrier', roomId: ROOM });
    expect((await server.hubInfo({ h: '0.3.2' })).ok).toBe(true);
    expect((await mine(server, 'carrier')).h).toBe('');
    server.connect({ account: 'carrier', roomId: ROOM });
    expect((await server.hubInfo({ h: '0.0.0,0.0.0' })).ok).toBe(false);
  });
});
