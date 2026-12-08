/**
 * 동물 저격왕 서버 (스펙 6.9: 서버 권위 상태).
 * 모든 변경은 RPC로: $lock(save:<계정>) 안에서 읽기 → 순수 규칙(src/sim) → 저장. 클라이언트가 보낸 상태는 받지 않음.
 */
import { animalById, CHAR_IDS, GUNS, ZONES } from '../../src/sim/content.ts';
import {
  accrue, OFFLINE_RATE, applyTraining, BOOST_MS, buyGun, canClaimBoost, incomePerSec, equipGun, maxZone, placeCatch, resolvePending, sellSlot, upgradeFence, upgradePenCap, upgradeTarget, claimZone, setTrail, rebirth, maxShotDistance, newHunter, slotIncome, FREE_CHEST_MS, freeChestCoins, pickUp, equipFromBackpack, equipBest, swapBagPen, sellBackpack, sellAllBackpack,
  type EconResult,
} from '../../src/sim/econ.ts';
import { checkShot, fieldSlot, PITY_CATCHES, playerFieldSeed, LUCKY_EVERY, LUCKY_MULT, luckyStep, rollCatch, rollDice, type RangeSession } from '../../src/sim/hunt.ts';
import { hashSeed, mulberry32 } from '../../src/sim/rng.ts';
import { adLeftToday, adWaitMs, applyAdReward, isAdPlacement, recordAd, type AdBook } from '../../src/sim/ads.ts';
import { worldPhase } from '../../src/sim/world.ts';
import { claimQuestTier, LUCK_EGG_MULT, newQuestBook, progressQuests, questBookFor, rerollQuest, type QuestBook } from '../../src/sim/quests.ts';
import { MUTATION_IDS, SIZE_IDS } from '../../src/sim/content.ts';
import { newState, normalizeState, SHOT_IDS_MAX, type GameState, type PenSlot } from '../../src/sim/state.ts';
import { encodePen, HUB_DEFAULTS, HUB_FIELDS, HUB_MAX_PLAYERS, HUB_TIMING, hubMoveOk, hubRoomId, hubWorldOf, isHubRoom, isHubWorld, pickSeat, sanitizeHubPacket, type HubPacket } from '../../src/net/shared/hub.ts';
import { checkNickname } from '../../src/net/shared/nickFilter.ts';
import { bookKey, bookLock, BRAG_ONE_IN, capBySave, claimNick, editBook, ensureNick, hubActive, hubJoined, hubOf, hubPatch, hubSeats, NICK_CHANGE_MS, nickKey, pruneBook, rankCatch, rankGhosts, rankTop, readBook, releaseNick, senderAccount, type GhostRow, type HubMine, type RankBoard } from './hub.ts';

type Fail = { ok: false; reason: string; state?: GameState };
type ShootOk = { ok: true; slot: PenSlot; oneIn: number; luck: number; dice: number[]; kinds: string; distance: number; lucky: boolean; luckyLeft: number; state: GameState };
interface Stored {
  save?: unknown;
  trainAt?: number;
  sess?: RangeSession;
  lastShot?: { shotId: string; result: Omit<ShootOk, 'state'> };
  /** 마지막 발사 시각: 계정 단위 (사격장에 다시 들어가도 쿨다운 유지) */
  lastShotAt?: number;
  /** 훈련 x2: 마지막으로 받은 시각, 끝나는 시각 */
  boostAt?: number;
  boostUntil?: number;
  /** 광고 보상: 오늘 횟수·종류별 마지막 시각·받은 requestId (최근 50개) */
  ads?: AdBook;
  /** 일일 퀘스트 (오늘 것) */
  quests?: QuestBook;
  /** 행운 알: 남은 횟수 (다음 포획 행운 x10) */
  luckEgg?: number;
  /** LUCKY SNIPE까지 남은 포획 수 */
  luckyLeft?: number;
  /** 무료 상자 마지막으로 받은 시각 */
  freeAt?: number;
  /** 신화 천장: 지역별(0 = 1번 지역) 신화 없이 잡은 수 (hunt.PITY_CATCHES) */
  pity?: number[];
}

const AD_STATUS_URL = 'https://ads-verifier.verse8.io/ads/status?requestId=';

// 서버 런타임에 fetch·setTimeout이 있는지는 실행 때 확인 (타입 정의에는 없음)
type FetchLike = (url: string) => Promise<{ status: number; json(): Promise<unknown> }>;
const rt = globalThis as unknown as { fetch?: FetchLike; setTimeout?: (fn: () => void, ms: number) => unknown; __V8_LOCAL_ADS?: boolean; __V8_ALWAYS_DAY?: boolean };
/** 밤 판정 (서버 테스트는 __V8_ALWAYS_DAY로 늘 낮: 실제 시계가 밤일 때 테스트가 흔들리지 않게) */
/** 유령 기지에 보일 동물: 수익 높은 순 */
function bestFirst(pen: readonly PenSlot[], fence: number): PenSlot[] {
  return [...pen].sort((a, b) => slotIncome(b, fence) - slotIncome(a, fence));
}

function isNight(now: number): boolean {
  return rt.__V8_ALWAYS_DAY !== true && worldPhase(now).night;
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => { if (rt.setTimeout) rt.setTimeout(r, ms); else r(); });
}

/**
 * Verse8 광고 검증 (docs.verse8.io/docs/ads/server-verification): verified일 때만 지급, pending(202)이면 조금 기다렸다 다시.
 * 이 서버는 기록을 소비하지 않으므로 한 번만 지급은 우리 저장(ads.ids)으로 막음.
 * 개발용 로컬 모드(브라우저 안 서버)만 __V8_LOCAL_ADS로 검증을 건너뜀 (배포 서버엔 이 값이 없음).
 */
async function adVerified(requestId: string): Promise<boolean> {
  if (rt.__V8_LOCAL_ADS === true) return true;
  const fetch = rt.fetch;
  if (typeof fetch !== 'function') return false;
  for (let i = 0; i < 5; i++) {
    try {
      const res = await fetch(AD_STATUS_URL + encodeURIComponent(requestId));
      if (res.status === 202) { await sleep(1500); continue; }
      if (res.status !== 200) return false;
      const body = (await res.json()) as { status?: string };
      if (body.status === 'pending') { await sleep(1500); continue; }
      return body.status === 'verified';
    } catch {
      await sleep(800);
    }
  }
  return false;
}

/** 훈련 한 번에 인정하는 최대 경과 시간 (클라이언트는 1초마다 보냄) */
const TRAIN_WINDOW_MS = 3000;

const isStr = (v: unknown, max = 64): v is string => typeof v === 'string' && v.length > 0 && v.length <= max;
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isIdx = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0 && (v as number) < 64;

async function readMine(now: number): Promise<{ st: Stored; state: GameState }> {
  const st = ((await $global.getMyState()) || {}) as Stored;
  const state = st.save ? normalizeState(st.save, now) : newState(now);
  return { st, state };
}

/** 계정 잠금 안에서: 읽고 → 수익 정산 → fn → 저장 */
async function withState<T>(fn: (s: GameState, st: Stored, now: number) => { out: T; save?: GameState; extra?: Partial<Stored> }): Promise<T> {
  const account = $sender.account;
  return $lock(`save:${account}`, async () => {
    const now = Date.now();
    const { st, state } = await readMine(now);
    const accrued = accrue(state, now).state;
    const { out, save, extra } = fn(accrued, st, now);
    // 거부된 호출은 저장하지 않음 (연타 때 저장소를 매번 쓰지 않게). 수익 정산은 다음 저장 때 같은 lastSeen 기준으로 다시 계산됨
    if (save === undefined && extra === undefined) return out;
    const next = save ?? accrued;
    await $global.updateMyState({ save: next, ...(extra ?? {}) });
    return out;
  });
}

function econ(r: EconResult, s: GameState): { out: { ok: boolean; reason?: string; state: GameState }; save?: GameState } {
  return r.ok ? { out: { ok: true, state: r.state }, save: r.state } : { out: { ok: false, reason: r.reason, state: s } };
}

export class Server {
  async load(): Promise<{ state: GameState; now: number; offlineGained: number; luckyLeft: number }> {
    const account = $sender.account;
    return $lock(`save:${account}`, async () => {
      const now = Date.now();
      const { st, state } = await readMine(now);
      // 들어올 때 = 방치 보상: 수익의 OFFLINE_RATE만 (사용자 2026-12-08)
      const { state: next, gained } = accrue(state, now, OFFLINE_RATE);
      await $global.updateMyState({ save: next });
      return { state: next, now, offlineGained: gained, luckyLeft: st.luckyLeft ?? LUCKY_EVERY };
    });
  }

  async train(clicks: unknown): Promise<{ ok: boolean; state: GameState; accepted: number }> {
    const n = isNum(clicks) ? clicks : 0;
    return withState((s, st, now) => {
      // 쉬는 동안 훈련 시간이 쌓이지 않게: 마지막 훈련 뒤 최대 TRAIN_WINDOW_MS까지만 인정
      const elapsed = typeof st.trainAt === 'number' ? Math.min(now - st.trainAt, TRAIN_WINDOW_MS) : 1000;
      const r = applyTraining(s, n, elapsed);
      return { out: { ok: true, state: r.state, accepted: r.accepted }, save: r.state, extra: { trainAt: now } };
    });
  }

  /** 광고 보고 받는 보상 (참고작 유료 상점 대신): 확인 → 한 번만 → 쿨다운·하루 횟수 → 지급 */
  async adClaim(placement: unknown, requestId: unknown): Promise<{ ok: boolean; reason?: string; waitMs?: number; state?: GameState }> {
    if (!isAdPlacement(placement) || !isStr(requestId) || requestId.length < 8 || requestId.length > 80) return { ok: false, reason: 'bad' };
    if (!(await adVerified(requestId))) return { ok: false, reason: 'unverified' };
    return withState<{ ok: boolean; reason?: string; waitMs?: number; state?: GameState }>((s, st, now) => {
      const book = st.ads;
      if (book?.ids.includes(requestId)) return { out: { ok: false, reason: 'dup', state: s } };
      const wait = adWaitMs(book, placement, now);
      if (wait > 0) return { out: { ok: false, reason: 'cooldown', waitMs: wait, state: s } };
      if (adLeftToday(book, placement, now) <= 0) return { out: { ok: false, reason: 'daily', state: s } };
      const next = applyAdReward(s, placement);
      const extra: Partial<Stored> = { ads: recordAd(book, placement, requestId, now) };
      if (placement === 'quest-skip') {
        // 같은 날이면 리롤 횟수는 이어감 (광고로 리롤값 초기화 못 하게)
        const prev = questBookFor(st.quests, $sender.account, now, maxZone(s));
        extra.quests = { ...newQuestBook($sender.account, now, maxZone(s), (st.quests?.salt ?? 0) + 1), rerolls: prev.rerolls ?? 0 };
      }
      return { out: { ok: true, state: next }, save: next, extra };
    });
  }

  /** 무료 상자: 다음에 받을 수 있는 시각 */
  async freeInfo(): Promise<{ ok: true; now: number; next: number }> {
    const st = ((await $global.getMyState()) || {}) as Stored;
    return { ok: true, now: Date.now(), next: (st.freeAt ?? 0) + FREE_CHEST_MS };
  }

  /** 무료 상자 받기 (15분마다) */
  async claimFree(): Promise<{ ok: boolean; coins?: number; next: number; state?: GameState }> {
    return withState<{ ok: boolean; coins?: number; next: number; state?: GameState }>((s, st, now) => {
      const next = (st.freeAt ?? 0) + FREE_CHEST_MS;
      if (now < next) return { out: { ok: false, next, state: s } };
      const coins = freeChestCoins(s);
      const ns = { ...s, coins: s.coins + coins };
      return { out: { ok: true, coins, next: now + FREE_CHEST_MS, state: ns }, save: ns, extra: { freeAt: now } };
    });
  }

  /** 일일 퀘스트 보기 (오늘 것이 없으면 새로 뽑아 저장) */
  async questInfo(): Promise<{ ok: true; now: number; quests: QuestBook; luckEgg: number }> {
    return withState((s, st, now) => {
      const quests = questBookFor(st.quests, $sender.account, now, maxZone(s));
      const out = { ok: true as const, now, quests, luckEgg: st.luckEgg ?? 0 };
      return quests === st.quests ? { out } : { out, extra: { quests } };
    });
  }

  /** 퀘스트 하나 무료 다시 뽑기 (하루 한 번씩) */
  /** 다시 뽑기: 하루 첫 번 무료, 다음부터 돈 (rerollCost) */
  async questReroll(i: unknown): Promise<{ ok: boolean; state?: GameState; quests?: QuestBook }> {
    if (!Number.isInteger(i)) return { ok: false };
    return withState<{ ok: boolean; state?: GameState; quests?: QuestBook }>((s, st, now) => {
      const book = questBookFor(st.quests, $sender.account, now, maxZone(s));
      const r = rerollQuest(book, i as number, $sender.account, maxZone(s), s);
      return r ? { out: { ok: true, state: r.state, quests: r.book }, save: r.state, extra: { quests: r.book } } : { out: { ok: false, state: s, quests: book } };
    });
  }

  /** 보상 받기: 1 = 돈, 2 = 사거리, 3 = 행운 알 */
  async questClaim(tier: unknown): Promise<{ ok: boolean; state?: GameState; quests?: QuestBook; luckEgg?: number }> {
    if (!isNum(tier)) return { ok: false };
    return withState<{ ok: boolean; state?: GameState; quests?: QuestBook; luckEgg?: number }>((s, st, now) => {
      const book = questBookFor(st.quests, $sender.account, now, maxZone(s));
      const r = claimQuestTier(book, tier, s);
      if (!r) return { out: { ok: false, state: s, quests: book } };
      const luckEgg = (st.luckEgg ?? 0) + (r.luckEgg ? 1 : 0);
      return { out: { ok: true, state: r.state, quests: r.book, luckEgg }, save: r.state, extra: { quests: r.book, luckEgg } };
    });
  }

  /** 광고 상점 화면용: 종류별 남은 쿨다운·오늘 남은 횟수 */
  async adInfo(): Promise<{ ok: true; now: number; ads: AdBook | null }> {
    const st = ((await $global.getMyState()) || {}) as Stored;
    return { ok: true, now: Date.now(), ads: st.ads ?? null };
  }

  async claimBoost(): Promise<{ ok: boolean; boostUntil: number; state: GameState }> {
    return withState<{ ok: boolean; boostUntil: number; state: GameState }>((s, st, now) => {
      if (!canClaimBoost(st.boostAt ?? 0, now)) return { out: { ok: false, boostUntil: st.boostUntil ?? 0, state: s } };
      const until = now + BOOST_MS;
      return { out: { ok: true, boostUntil: until, state: s }, extra: { boostAt: now, boostUntil: until } };
    });
  }

  async rangeEnter(): Promise<{ ok: true; session: { id: string; seed: number; t0: number; maxZone: number; reach: number; killed: string[]; pity: number[] } } | Fail> {
    return withState<{ ok: true; session: { id: string; seed: number; t0: number; maxZone: number; reach: number; killed: string[]; pity: number[] } } | Fail>((s, st, now) => {
      if (s.pending) return { out: { ok: false, reason: 'pending', state: s } };
      // 밤에는 사격장이 닫힘 (참고작)
      if (isNight(now) && !newHunter(s)) return { out: { ok: false, reason: 'night', state: s } };
      const id = `${$sender.account}:${now}`;
      // 시드 = 오늘의 공용 배치 (기지 미리보기와 같음). 같은 날 다시 들어오면 이미 잡은 동물은 그대로 빠짐
      const seed = playerFieldSeed(now, $sender.account);
      // 자리마다 동물이 하루 고정 → 같은 날(시드)이면 잡은 자리 목록을 이어 씀 (밤이 지나 시드가 바뀌면 비움)
      // (예전엔 입장 시각 기준이라 다시 들어오면 잡은 동물이 같은 자리에 다시 나왔음, 사용자 2026-12-03)
      const killed: string[] = st.sess && st.sess.seed === seed ? [...new Set((st.sess.killed ?? []).map(fieldSlot))].slice(-64) : [];
      const reach = maxShotDistance(s.range);
      // 신화 천장이 찬 지역: 신화가 한 마리 더 나옴 (사용자 2026-12-08)
      const mz = maxZone(s);
      const pity: number[] = [];
      for (let z = 1; z <= mz; z++) if ((st.pity?.[z - 1] ?? 0) >= PITY_CATCHES) pity.push(z);
      const sess: RangeSession = { id, seed, t0: now, maxZone: mz, reach, lastShotAt: st.lastShotAt ?? 0, killed, pity };
      return { out: { ok: true, session: { id, seed: sess.seed, t0: sess.t0, maxZone: sess.maxZone, reach, killed, pity } }, extra: { sess } };
    });
  }

  async shoot(shotId: unknown, fid: unknown, t: unknown): Promise<ShootOk | Fail> {
    if (!isStr(shotId) || !isStr(fid) || !isNum(t)) return { ok: false, reason: 'bad' };
    let fresh = false;
    let nick = '';
    const res = await withState<ShootOk | Fail>((s, st, now) => {
      nick = typeof (st as Record<string, unknown>).nick === 'string' ? String((st as Record<string, unknown>).nick) : '';
      if (st.lastShot?.shotId === shotId) return { out: { ...st.lastShot.result, state: s } };
      if (s.shotIds.includes(shotId)) return { out: { ok: false, reason: 'dup', state: s } };
      const sess = st.sess;
      if (!sess) return { out: { ok: false, reason: 'session', state: s } };
      if (s.pending) return { out: { ok: false, reason: 'pending', state: s } };
      const c = checkShot(sess, fid, t, now, s.range);
      if (!c.ok) return { out: { ok: false, reason: c.reason, state: s } };
      const rng = mulberry32(hashSeed(sess.seed, shotId, now));
      const kinds = GUNS[s.gun]?.dice ?? 'w';
      const { dice, luck: diceLuck } = rollDice(rng, kinds);
      const egg = (st.luckEgg ?? 0) > 0;
      const ls = luckyStep(st.luckyLeft);
      const luck = diceLuck * (egg ? LUCK_EGG_MULT : 1) * (ls.lucky ? LUCKY_MULT : 1);
      const wp = worldPhase(now);
      if (isNight(now) && !newHunter(s)) return { out: { ok: false, reason: 'night', state: s } };
      const roll = rollCatch(rng, c.animal.species, luck, wp.event === 'golden_sun');
      const quests = progressQuests(questBookFor(st.quests, $sender.account, now, maxZone(s)), roll.slot);
      let next = placeCatch(s, roll.slot);
      const bit = 1 << (SIZE_IDS.indexOf(roll.slot.size) * 3 + MUTATION_IDS.indexOf(roll.slot.mutation));
      next = { ...next, dex: { ...next.dex, [roll.slot.animal]: (next.dex[roll.slot.animal] ?? 0) | bit }, shotIds: [...next.shotIds, shotId].slice(-SHOT_IDS_MAX) };
      const result = { ok: true as const, slot: roll.slot, oneIn: roll.oneIn, luck, dice, kinds, distance: c.distance, lucky: ls.lucky, luckyLeft: ls.next };
      fresh = true;
      // 신화 천장 셈: 이 지역 신화를 잡으면 0, 아니면 +1
      const pity = Array.from({ length: ZONES.length }, (_, i) => Math.max(0, Math.floor(st.pity?.[i] ?? 0)));
      const zi = c.animal.zone - 1;
      if (zi >= 0 && zi < pity.length) pity[zi] = animalById(c.animal.species)?.rarity === 'mythic' ? 0 : Math.min(PITY_CATCHES, pity[zi]! + 1);
      return { out: { ...result, state: next }, save: next, extra: { pity, quests, luckyLeft: ls.next, luckEgg: egg ? (st.luckEgg ?? 1) - 1 : st.luckEgg ?? 0, lastShotAt: now, sess: { ...sess, lastShotAt: now, killed: [...(sess.killed ?? []), fieldSlot(fid)].slice(-64) }, lastShot: { shotId, result } } };
    });
    if (fresh && res.ok) {
      // 랭킹·희귀 자랑은 포획 뒤 따로 (실패해도 포획은 그대로)
      const cs = res.state;
      const snap = { c: cs.char, d: encodePen(bestFirst(cs.pen, cs.fenceTier)), gun: cs.gun, f: cs.fenceTier, tt: cs.targetTier ?? 0 };
      try { await rankCatch($sender.account, nick, res.oneIn, incomePerSec(res.state), snap); } catch { /* 다음 포획 때 */ }
      if (res.oneIn >= BRAG_ONE_IN && hubOf()) {
        const b = `${res.slot.animal}|${res.slot.size}|${res.slot.mutation}|${res.oneIn}|${Date.now()}`;
        try { await $room.updateMyState({ b }, { returnState: false }); } catch { /* 자랑 실패해도 포획은 그대로 */ }
      }
    }
    return res;
  }

  async buyGun(i: unknown) {
    if (!isIdx(i) || i >= GUNS.length) return { ok: false, reason: 'bad' };
    return withState((s) => econ(buyGun(s, i), s));
  }

  async equipGun(i: unknown) {
    if (!isIdx(i)) return { ok: false, reason: 'bad' };
    return withState((s) => econ(equipGun(s, i), s));
  }

  async upgradePen() {
    return withState((s) => econ(upgradePenCap(s), s));
  }

  /** 도감 지역 완성 보상 */
  async claimZone(zone: unknown) {
    if (!isNum(zone)) return { ok: false, reason: 'bad' };
    return withState((s) => econ(claimZone(s, zone), s));
  }

  async setTrail(zone: unknown) {
    if (!isNum(zone)) return { ok: false, reason: 'bad' };
    return withState((s) => econ(setTrail(s, zone), s));
  }

  /** 훈련 과녁 올리기 (한 발 사거리 배율) */
  async upgradeTarget() {
    return withState((s) => econ(upgradeTarget(s), s));
  }

  async upgradeFence() {
    return withState((s) => econ(upgradeFence(s), s));
  }

  /** 환생: 마지막 지역 해금 후. 초기화·보너스는 econ.rebirth */
  async rebirth() {
    return withState((s) => econ(rebirth(s), s));
  }

  // 가방 (참고작 My Animals): 꺼내기·넣기·가장 좋은 것 배치·가방 팔기
  async pickUp(index: unknown) {
    if (!isIdx(index)) return { ok: false, reason: 'bad' };
    return withState((s) => econ(pickUp(s, index), s));
  }

  async equip(index: unknown) {
    if (!isIdx(index)) return { ok: false, reason: 'bad' };
    return withState((s) => econ(equipFromBackpack(s, index), s));
  }

  async swapBag(bagIndex: unknown, penIndex: unknown) {
    if (!isIdx(bagIndex) || !isIdx(penIndex)) return { ok: false, reason: 'bad' };
    return withState((s) => econ(swapBagPen(s, bagIndex, penIndex), s));
  }

  async equipBest() {
    return withState((s) => econ(equipBest(s), s));
  }

  async sellBag(index: unknown) {
    if (!isIdx(index)) return { ok: false, reason: 'bad' };
    return withState((s) => econ(sellBackpack(s, index), s));
  }

  async sellAllBag() {
    return withState((s) => econ(sellAllBackpack(s), s));
  }

  async sell(index: unknown) {
    if (!isIdx(index)) return { ok: false, reason: 'bad' };
    return withState((s) => econ(sellSlot(s, index), s));
  }

  async resolvePending(action: unknown) {
    const a = action as { kind?: unknown; index?: unknown } | null;
    if (!a || (a.kind !== 'sell' && !(a.kind === 'replace' && isIdx(a.index)))) return { ok: false, reason: 'bad' };
    const act = a.kind === 'sell' ? { kind: 'sell' as const } : { kind: 'replace' as const, index: a.index as number };
    return withState((s) => econ(resolvePending(s, act), s));
  }

  async setChar(id: unknown) {
    if (!isStr(id) || !(CHAR_IDS as readonly string[]).includes(id)) return { ok: false, reason: 'bad' };
    return withState((s) => {
      const next = { ...s, char: id };
      return { out: { ok: true, state: next }, save: next };
    });
  }

  // ---------------- 기지 허브 (멀티) ----------------

  /** 방 찾기: 이미 자리가 있으면 그 방, 아니면 정원이 남은 가장 많이 찬 방, 없으면 새 번호. 예약을 적음 */
  async hubFind(world: unknown): Promise<{ ok: true; roomId: string; max: number } | { ok: false; reason: string }> {
    if (!isHubWorld(world)) return { ok: false, reason: 'bad_world' };
    const me = senderAccount();
    return $lock(bookLock(world), async () => {
      const now = Date.now();
      const book = await readBook(world);
      pruneBook(book, now);
      const rooms = Object.entries(book);
      const lists = await Promise.all(rooms.map(([id]) => $global.getRoomUserAccounts(id)));
      rooms.forEach(([, accs], i) => {
        const inRoom = new Set(lists[i]);
        for (const [acc, e] of Object.entries(accs)) if (e.a !== undefined && !inRoom.has(acc)) delete accs[acc];
      });
      pruneBook(book, now);
      let pick: string | null = null;
      for (const [id, accs] of Object.entries(book)) if (accs[me]) pick = id;
      if (!pick) for (const [id, accs] of Object.entries(book)) if (hubSeats(accs) < HUB_MAX_PLAYERS && (!pick || hubSeats(accs) > hubSeats(book[pick]))) pick = id;
      if (!pick) {
        let n = 1;
        while (book[hubRoomId(world, n)]) n++;
        pick = hubRoomId(world, n);
      }
      const accs = (book[pick] ??= {});
      accs[me] = { ...accs[me], r: now };
      await $global.updateGlobalState({ [bookKey(world)]: book });
      return { ok: true as const, roomId: pick, max: HUB_MAX_PLAYERS };
    });
  }

  /** 입장 인사 (재접속 뒤에도): 장부 등록 → 자리 배정(룸 락) → 보이는 정보·닉네임·위치 */
  async hubHello(info: unknown, lang?: unknown): Promise<{ ok: boolean; reason?: string; seat?: number; max: number; count: number }> {
    const roomId = hubOf();
    if (!roomId) return { ok: false, reason: 'not_in_hub', max: HUB_MAX_PLAYERS, count: 0 };
    const { patch, bad } = hubPatch(info, HUB_FIELDS);
    if (bad) return { ok: false, reason: `bad_${bad}`, max: HUB_MAX_PLAYERS, count: 0 };
    if (!patch.c) return { ok: false, reason: 'bad_c', max: HUB_MAX_PLAYERS, count: 0 };
    const me = senderAccount();
    let count = 0;
    let fail: 'full' | 'no_reservation' | null = null;
    await editBook(hubWorldOf(roomId), (book, now) => {
      pruneBook(book, now);
      const mine = book[roomId]?.[me];
      if (!mine) { fail = 'no_reservation'; return false; }
      if (mine.a === undefined && mine.d === undefined && hubSeats(book[roomId], me) >= HUB_MAX_PLAYERS) { fail = 'full'; return false; }
      for (const [id, accs] of Object.entries(book)) if (id !== roomId) delete accs[me];
      book[roomId]![me] = { a: now };
      count = hubActive(book[roomId]);
    });
    if (fail) return { ok: false, reason: fail, max: HUB_MAX_PLAYERS, count };
    await ensureNick(me, lang).catch(() => null);
    const g = ((await $global.getMyState()) || {}) as Record<string, unknown>;
    capBySave(patch, g);
    const nr = checkNickname(g.nick);
    // 자리: 룸 락 안에서 다른 사람 자리를 보고 정함 (같은 자리 동시 배정 방지)
    const seat = await $lock(`seat:${roomId}`, async () => {
      const all = (await $room.getAllUserStates()) as Array<{ account: string } & HubMine>;
      const taken = all.filter((u) => u.account !== me && hubJoined(u) && typeof u.g === 'number').map((u) => u.g as number);
      const prev = all.find((u) => u.account === me);
      const s = pickSeat(taken, typeof prev?.g === 'number' ? prev.g : undefined);
      if (s < 0) return -1;
      const p: HubPacket = sanitizeHubPacket(prev?.p) ?? [0, 0, 0, -20, 0, 0, 0, 0];
      await $room.updateMyState({ ...HUB_DEFAULTS, ...patch, g: s, n: nr.ok ? nr.value : '', p, t: Date.now(), x: 0 }, { returnState: false });
      return s;
    });
    if (seat < 0) {
      await editBook(hubWorldOf(roomId), (book) => { if (!book[roomId]?.[me]) return false; delete book[roomId]![me]; });
      return { ok: false, reason: 'full', max: HUB_MAX_PLAYERS, count };
    }
    return { ok: true, seat, max: HUB_MAX_PLAYERS, count };
  }

  /** 보이는 정보 바꾸기 (바뀐 칸만). 저장값이 상한 */
  async hubInfo(info: unknown): Promise<{ ok: boolean; reason?: string }> {
    if (!hubOf()) return { ok: false, reason: 'not_in_hub' };
    const { patch, bad } = hubPatch(info, HUB_FIELDS);
    if (bad) return { ok: false, reason: `bad_${bad}` };
    if (!Object.keys(patch).length) return { ok: true };
    if (!hubJoined(((await $room.getMyState()) || {}) as HubMine)) return { ok: false, reason: 'not_joined' };
    capBySave(patch, ((await $global.getMyState()) || {}) as Record<string, unknown>);
    await $room.updateMyState(patch, { returnState: false });
    return { ok: true };
  }

  /** 위치 (throttle, 응답 없음): 형식·범위·빈도·속도 검사 */
  async hubMove(raw: unknown): Promise<void> {
    if (!hubOf()) return;
    const pkt = sanitizeHubPacket(raw);
    if (!pkt) return;
    const now = Date.now();
    const st = ((await $room.getMyState()) || {}) as HubMine;
    if (!hubJoined(st)) return;
    const lastT = st.t ?? 0;
    if (now - lastT < HUB_TIMING.minAcceptMs) return;
    if (!hubMoveOk(st.p, lastT, pkt, now) && now - lastT < HUB_TIMING.resyncMs) return;
    await $room.updateMyState({ p: pkt, t: now }, { returnState: false });
  }

  async hubState(): Promise<{ ok: boolean; users: Array<{ account: string } & Record<string, unknown>> }> {
    if (!hubOf()) return { ok: false, users: [] };
    const all = await $room.getAllUserStates();
    return { ok: true, users: all.map((u: Record<string, unknown> & { account: string }) => ({ account: u.account, n: u.n, c: u.c, g: u.g, gun: u.gun, pw: u.pw, s: u.s, d: u.d, f: u.f, tt: u.tt, h: u.h, b: u.b, p: u.p, x: u.x })) };
  }

  async hubBye(): Promise<{ ok: boolean }> {
    const roomId = hubOf();
    if (!roomId) return { ok: false };
    const me = senderAccount();
    await $room.updateMyState({ x: 2 }, { returnState: false });
    await editBook(hubWorldOf(roomId), (book) => { if (!book[roomId]?.[me]) return false; delete book[roomId]![me]; });
    return { ok: true };
  }

  // ---------------- 닉네임 ----------------

  async nickGet(lang?: unknown): Promise<{ ok: true; nick: string | null }> {
    await ensureNick(senderAccount(), lang).catch(() => null);
    const st = ((await $global.getMyState()) || {}) as Record<string, unknown>;
    const r = checkNickname(st.nick);
    return { ok: true, nick: r.ok ? r.value : null };
  }

  /** 닉네임 저장: 형식·금칙어·사칭·중복 검사, 바꾸는 간격 10초. 허브 안이면 머리 위 이름도 바로 */
  async nickSet(raw: unknown): Promise<{ ok: boolean; nick?: string; reason?: string; retryMs?: number }> {
    const r = checkNickname(raw);
    if (!r.ok) return { ok: false, reason: r.reason };
    const me = senderAccount();
    const res = await $lock(`nickacc:${me}`, async (): Promise<{ ok: boolean; reason?: string; retryMs?: number }> => {
      const now = Date.now();
      const st = ((await $global.getMyState()) || {}) as Record<string, unknown>;
      if (st.nick === r.value) return { ok: true };
      const last = typeof st.nickAt === 'number' ? st.nickAt : 0;
      if (typeof st.nick === 'string' && st.nick && now - last < NICK_CHANGE_MS) return { ok: false, reason: 'rate', retryMs: NICK_CHANGE_MS - (now - last) };
      if (!(await claimNick(me, r.value))) return { ok: false, reason: 'taken' };
      await $global.updateMyState({ nick: r.value, nickAt: now });
      if (typeof st.nick === 'string' && st.nick && nickKey(st.nick) !== nickKey(r.value)) await releaseNick(me, st.nick).catch(() => undefined);
      return { ok: true };
    });
    if (!res.ok) return res;
    if (hubOf()) await $room.updateMyState({ n: r.value }, { returnState: false });
    return { ok: true, nick: r.value };
  }

  /** 유령 기지: 최근 잡은 유저들의 목장 모습 (빈 자리 채우기) */
  async hubGhosts(): Promise<{ ok: true; ghosts: GhostRow[] }> {
    return { ok: true, ghosts: await rankGhosts(senderAccount()) };
  }

  async rankTop(): Promise<RankBoard> {
    return rankTop();
  }

  // ---------------- 룸 수명 주기 ----------------

  async onRoomDisconnect(roomId: string, account: string): Promise<void> {
    if (!isHubRoom(roomId)) return;
    await $room.updateUserState(account, { x: 1 }, { returnState: false });
    await editBook(hubWorldOf(roomId), (book, now) => {
      const e = book[roomId]?.[account];
      if (!e || e.a === undefined) return false;
      e.d = now;
    });
  }

  async onRoomLeave(roomId: string, account: string): Promise<void> {
    if (!isHubRoom(roomId)) return;
    await editBook(hubWorldOf(roomId), (book, now) => {
      const e = book[roomId]?.[account];
      if (!e || (e.a === undefined && e.d === undefined)) return false;
      if (e.d === undefined && e.a !== undefined && now - e.a < HUB_TIMING.leaveRaceMs) return false;
      delete book[roomId]![account];
    });
  }

  async onRoomDestroy(roomId: string): Promise<void> {
    if (!isHubRoom(roomId)) return;
    await editBook(hubWorldOf(roomId), (book) => {
      const accs = book[roomId];
      if (!accs) return false;
      for (const [acc, e] of Object.entries(accs)) if (e.a !== undefined || e.d !== undefined) delete accs[acc];
    });
  }
}
