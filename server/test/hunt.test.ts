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

(globalThis as any).__V8_ALWAYS_DAY = true;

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
    const t = Date.now();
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
    const t = Date.now();
    const a = fieldAt(e.session.seed, e.session.maxZone, t)[0];
    expect((await server.shoot('f-1', a.fid, t)).ok).toBe(true);
    spin(750);
    const t2 = Date.now();
    const r = await server.shoot('f-2', a.fid, t2);
    expect(r.ok).toBe(false);
    expect(r.reason).toBe('gone');
  });
  test('caught animal stays gone after leaving and re-entering', async (server) => {
    await seedSave('reenter', { range: 1e9 });
    server.connect({ account: 'reenter' });
    const e = await server.rangeEnter();
    const t = Date.now();
    const a = fieldAt(e.session.seed, e.session.maxZone, t)[0];
    expect((await server.shoot('re-1', a.fid, t)).ok).toBe(true);
    spin(750);
    const e2 = await server.rangeEnter();
    expect(e2.ok).toBe(true);
    const t2 = Date.now();
    const r = await server.shoot('re-2', a.fid, t2);
    expect(r.ok).toBe(false);
    expect(r.reason).toBe('gone');
    expect(e2.session.killed.length).toBe(1);
  });
});

describe('review fixes', () => {
  test('shot cooldown survives re-entering the range', async (server) => {
    await seedSave('looper', { range: 1e9 });
    server.connect({ account: 'looper' });
    const e1 = await server.rangeEnter();
    const t1 = Date.now();
    const a1 = fieldAt(e1.session.seed, e1.session.maxZone, t1)[0];
    expect((await server.shoot('l-1', a1.fid, t1)).ok).toBe(true);
    const e2 = await server.rangeEnter();
    const t2 = Date.now();
    const a2 = fieldAt(e2.session.seed, e2.session.maxZone, t2)[0];
    const r = await server.shoot('l-2', a2.fid, t2);
    expect(r.ok).toBe(false);
    expect(r.reason).toBe('cooldown');
  });

  test('training time cannot be banked while away', async (server) => {
    await $global.updateUserState('afk', { save: { v: 1, lastSeen: Date.now() }, trainAt: Date.now() - 3 * 3600_000 });
    server.connect({ account: 'afk' });
    const r = await server.train(100000);
    expect(r.accepted <= 36).toBe(true);
  });

  test('rejected calls do not rewrite the save', async (server) => {
    await seedSave('quiet', { coins: 5 });
    server.connect({ account: 'quiet' });
    const before = (await $global.getUserState('quiet')).save.lastSeen;
    spin(30);
    expect((await server.buyGun(11)).ok).toBe(false);
    const after = (await $global.getUserState('quiet')).save.lastSeen;
    expect(after).toBe(before);
  });
});

describe('training boost', () => {
  test('claimBoost grants once per cooldown, gain per shot unchanged', async (server) => {
    server.connect({ account: 'booster' });
    await server.load();
    const a = await server.claimBoost();
    expect(a.ok).toBe(true);
    expect(a.boostUntil > Date.now()).toBe(true);
    const b = await server.claimBoost();
    expect(b.ok).toBe(false);
    spin(300);
    const r = await server.train(2);
    // x2는 사격 속도만 (한 발 사거리는 그대로)
    expect(r.state.range).toBe(r.accepted);
  });
});

describe('ad rewards', () => {
  test('verified ad grants once, then cooldown; unknown placement refused', async (server) => {
    (globalThis as any).__V8_LOCAL_ADS = true;
    server.connect({ account: 'adviewer' });
    await server.load();
    expect((await server.adClaim('robux-pack', 'req-00000001')).ok).toBe(false);
    const a = await server.adClaim('cash-pack', 'req-00000002');
    expect(a.ok).toBe(true);
    expect(a.state.coins >= 500).toBe(true);
    const dup = await server.adClaim('cash-pack', 'req-00000002');
    expect(dup.reason).toBe('dup');
    const again = await server.adClaim('cash-pack', 'req-00000003');
    expect(again.reason).toBe('cooldown');
    const range = await server.adClaim('range-pack', 'req-00000004');
    expect(range.ok).toBe(true);
    expect(range.state.range >= 100).toBe(true);
    (globalThis as any).__V8_LOCAL_ADS = false;
  });
});

describe('daily quests', () => {
  test('info gives 3 quests, first reroll free then paid, claim needs completion', async (server) => {
    server.connect({ account: 'quester' });
    const start = (await server.load()).state.coins;
    const a = await server.questInfo();
    expect(a.quests.list.length).toBe(3);
    const r1 = await server.questReroll(0);
    expect(r1.ok).toBe(true);
    expect(r1.state.coins >= start).toBe(true);
    const r2 = await server.questReroll(0);
    // 두 번째는 돈 (최소 100): 있으면 깎이고, 없으면 거절
    if (r2.ok) expect(r2.state.coins <= r1.state.coins - 100).toBe(true);
    else expect(r1.state.coins < 100 || r2.state.coins < 100).toBe(true);
    expect((await server.questClaim(1)).ok).toBe(false);
    const b = await server.questInfo();
    expect(b.quests.rerolls).toBe(r2.ok ? 2 : 1);
  });
});

describe('free chest', () => {
  test('claim once, then wait', async (server) => {
    server.connect({ account: 'chest' });
    await server.load();
    const a = await server.claimFree();
    expect(a.ok).toBe(true);
    expect(a.coins >= 300).toBe(true);
    expect((await server.claimFree()).ok).toBe(false);
  });
});

describe('rebirth', () => {
  test('refused before last zone, resets after', async (server) => {
    await seedSave('reb1', { range: 10, coins: 99 });
    server.connect({ account: 'reb1' });
    expect((await server.rebirth()).ok).toBe(false);
    await seedSave('reb2', { range: 2e8, coins: 5e9, gun: 2, gunsOwned: [0, 1, 2], dex: { bunny: 1 } });
    server.connect({ account: 'reb2' });
    const r = await server.rebirth();
    expect(r.ok).toBe(true);
    expect(r.state.rebirths).toBe(1);
    expect(r.state.range).toBe(0);
    expect(r.state.gun).toBe(0);
    expect(r.state.dex.bunny).toBe(1);
  });
});
