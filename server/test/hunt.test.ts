/** 서버 권위 사냥 RPC (cd server && npx -y @agent8/gameserver-node test) */
import { fieldAt } from '../../src/sim/hunt.ts';
import { GUNS } from '../../src/sim/content.ts';

function spin(ms: number): void {
  const end = Date.now() + ms;
  while (Date.now() < end) { /* wait */ }
}

async function seedSave(account: string, save: Record<string, unknown>): Promise<void> {
  await $global.updateUserState(account, { save: { v: 1, lastSeen: Date.now(), ...save } });
}

describe('load', () => {
  test('new account gets new state', async (server) => {
    server.connect({ account: 'fresh' });
    const r = await server.load();
    expect(r.state.coins).toBe(0);
    expect(r.state.penCap).toBe(6);
  });
});

describe('training', () => {
  test('train rejects burst above 12 cps', async (server) => {
    server.connect({ account: 'trainer' });
    await server.load();
    const first = await server.train(500);
    expect(first.accepted <= 12).toBe(true);
    spin(500);
    const r = await server.train(500);
    expect(r.accepted <= 7).toBe(true);
    expect(r.state.range).toBe((first.accepted + r.accepted) * GUNS[0].rangePerShot);
  });
});

describe('range', () => {
  test('rangeEnter refused while pending', async (server) => {
    await seedSave('full', { pending: { animal: 'bunny', size: 'normal', mutation: 'none' } });
    server.connect({ account: 'full' });
    const r = await server.rangeEnter();
    expect(r.ok).toBe(false);
    expect(r.reason).toBe('pending');
  });

  test('shoot is idempotent per shotId', async (server) => {
    await seedSave('hunter', { range: 1e9 });
    server.connect({ account: 'hunter' });
    const e = await server.rangeEnter();
    expect(e.ok).toBe(true);
    const t = Date.now() - e.session.t0;
    const a = fieldAt(e.session.seed, e.session.maxZone, t)[0];
    const r1 = await server.shoot('shot-1', a.fid, t);
    expect(r1.ok).toBe(true);
    expect(r1.state.pen.length).toBe(1);
    const r2 = await server.shoot('shot-1', a.fid, t);
    expect(r2.ok).toBe(true);
    expect(r2.slot).toEqual(r1.slot);
    expect(r2.state.pen.length).toBe(1);
    expect(r1.state.dex[r1.slot.animal] > 0).toBe(true);
  });

  test('shoot without session fails', async (server) => {
    server.connect({ account: 'nosess' });
    const r = await server.shoot('x', '1-0-0', 0);
    expect(r.ok).toBe(false);
  });

  test('bad arguments are rejected', async (server) => {
    server.connect({ account: 'bad' });
    expect((await server.shoot(123, {}, 'x')).ok).toBe(false);
    expect((await server.buyGun('1')).ok).toBe(false);
  });
});

describe('shop', () => {
  test('buyGun deducts coins server-side', async (server) => {
    await seedSave('buyer', { coins: 1000 });
    server.connect({ account: 'buyer' });
    const r = await server.buyGun(1);
    expect(r.ok).toBe(true);
    expect(r.state.coins < 1000).toBe(true);
    expect(r.state.gun).toBe(1);
    const again = await server.load();
    expect(again.state.gunsOwned).toEqual([0, 1]);
  });

  test('buyGun refuses when poor', async (server) => {
    server.connect({ account: 'poor' });
    const r = await server.buyGun(5);
    expect(r.ok).toBe(false);
    expect(r.reason).toBe('coins');
  });
});

describe('caught animals', () => {
  test('same animal cannot be caught twice in a session', async (server) => {
    await seedSave('farmer', { range: 1e9 });
    server.connect({ account: 'farmer' });
    const e = await server.rangeEnter();
    const t = Date.now() - e.session.t0;
    const a = fieldAt(e.session.seed, e.session.maxZone, t)[0];
    expect((await server.shoot('f-1', a.fid, t)).ok).toBe(true);
    spin(750);
    const t2 = Date.now() - e.session.t0;
    const r = await server.shoot('f-2', a.fid, t2);
    expect(r.ok).toBe(false);
    expect(r.reason).toBe('gone');
  });
});
