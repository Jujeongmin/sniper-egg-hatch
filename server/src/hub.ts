/**
 * 기지 허브 서버 도우미 (Dazepop Rush server.ts 허브 부분을 이 게임에 맞게 옮김).
 * 장부(월드마다 글로벌 상태 하나, 월드 락 안에서만): 룸 → 계정 → {a 접속, d 끊김, r 예약}. 지금 접속 중인 사람만 들어 있음.
 * 자리(0..7)는 hubHello 때 서버가 룸 락 안에서 정함 (예전 자리가 비어 있으면 그대로).
 */
import { incomePerSec } from '../../src/sim/econ.ts';
import { normalizeState, type GameState } from '../../src/sim/state.ts';
import { decodePen, encodePen, HUB_TIMING, isHubRoom, sanitizeHubField, type HubInfo, type HubInfoField, type HubPacket } from '../../src/net/shared/hub.ts';

export type HubEntry = { a?: number; d?: number; r?: number };
export type HubBook = Record<string, Record<string, HubEntry>>;
export const bookKey = (world: number): string => `hub_book_w${world}`;
export const bookLock = (world: number): string => `hub:w${world}`;

export function senderAccount(): string {
  const a = $sender.account;
  if (typeof a !== 'string' || !a) throw new Error('no_account');
  return a;
}

/** 호출한 클라이언트의 허브 룸 (아니면 null) */
export function hubOf(): string | null {
  const r = $sender.roomId;
  return r && isHubRoom(r) ? r : null;
}

export async function readBook(world: number): Promise<HubBook> {
  const key = bookKey(world);
  const g = ((await $global.getGlobalState([key])) || {}) as Record<string, unknown>;
  const v = g[key];
  return v && typeof v === 'object' ? (v as HubBook) : {};
}

export function pruneBook(book: HubBook, now: number): void {
  for (const [id, accs] of Object.entries(book)) {
    for (const [acc, e] of Object.entries(accs)) {
      if (e.d !== undefined && !(now - e.d < HUB_TIMING.graceMs)) delete accs[acc];
      else if (e.a === undefined && e.d === undefined && !(now - (e.r ?? 0) < HUB_TIMING.reserveMs)) delete accs[acc];
    }
    if (Object.keys(accs).length === 0) delete book[id];
  }
}

export function hubSeats(accs: Record<string, HubEntry> | undefined, except?: string): number {
  return accs ? Object.keys(accs).filter((a) => a !== except).length : 0;
}

export function hubActive(accs: Record<string, HubEntry> | undefined): number {
  return accs ? Object.values(accs).filter((e) => e.a !== undefined && e.d === undefined).length : 0;
}

export async function editBook(world: number, fn: (book: HubBook, now: number) => boolean | void): Promise<void> {
  await $lock(bookLock(world), async () => {
    const now = Date.now();
    const book = await readBook(world);
    if (fn(book, now) === false) return;
    pruneBook(book, now);
    await $global.updateGlobalState({ [bookKey(world)]: book });
  });
}

/** 보이는 정보 검사: 들어온 칸만. 잘못된 칸이 있으면 그 칸 이름 */
export function hubPatch(raw: unknown, fields: readonly HubInfoField[]): { patch: Partial<HubInfo>; bad?: HubInfoField } {
  const src = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const patch: Record<string, unknown> = {};
  for (const k of fields) {
    if (src[k] === undefined) continue;
    const v = sanitizeHubField(k, src[k]);
    if (v === undefined) return { patch: {}, bad: k };
    patch[k] = v;
  }
  return { patch: patch as Partial<HubInfo> };
}

/** 보이는 값은 내 저장을 넘지 못함: 수익 상한, 저장 울타리에 있는 동물만, 가진 총만, 울타리 단계 상한, 캐릭터는 저장값 */
export function capBySave(patch: Partial<HubInfo>, st: Record<string, unknown>): void {
  const saved: GameState = normalizeState(st.save ?? {}, Date.now());
  if (patch.pw !== undefined) patch.pw = Math.min(patch.pw, incomePerSec(saved) * 1.5 + 100);
  if (patch.gun !== undefined && !saved.gunsOwned.includes(patch.gun)) patch.gun = saved.gun;
  if (patch.f !== undefined) patch.f = Math.min(patch.f, saved.fenceTier);
  if (patch.tt !== undefined) patch.tt = Math.min(patch.tt, saved.targetTier ?? 0);
  // 안고 있는 동물은 저장 울타리에 있는 것만 (방금 잡은 동물은 이미 울타리에 들어가 있음)
  if (patch.h !== undefined && patch.h !== '') {
    const one = decodePen(patch.h)?.[0];
    if (!one || !saved.pen.some((p) => p.animal === one.animal && p.size === one.size && p.mutation === one.mutation)) patch.h = '';
  }
  if (patch.d !== undefined) {
    const shown = decodePen(patch.d) ?? [];
    const left = new Map<string, number>();
    const key = (s: { animal: string; size: string; mutation: string }): string => `${s.animal}|${s.size}|${s.mutation}`;
    for (const s of saved.pen) left.set(key(s), (left.get(key(s)) ?? 0) + 1);
    patch.d = encodePen(shown.filter((s) => {
      const n = left.get(key(s)) ?? 0;
      if (n <= 0) return false;
      left.set(key(s), n - 1);
      return true;
    }));
  }
}

/** 허브 룸 사용자 상태 중 서버가 보는 것 */
export type HubMine = { c?: string; g?: number; p?: HubPacket; t?: number; x?: number };

export function hubJoined(st: HubMine): boolean {
  return typeof st.c === 'string' && st.x === 0;
}

// ---------------- 닉네임 (등록부 = 컬렉션 한 줄당 문서 하나) ----------------

export const NICK_CHANGE_MS = 10_000;
export const NICK_COLLECTION = 'ask_nick';

export function nickKey(nick: string): string {
  return nick.normalize('NFC').trim().toLowerCase();
}

async function nickOwner(key: string): Promise<{ id: string; acc: string } | null> {
  const items = await $global.getCollectionItems(NICK_COLLECTION, { filters: [{ field: 'key', operator: '==', value: key }], limit: 1 });
  const it = items[0];
  return it ? { id: it.__id, acc: String(it.acc) } : null;
}

export async function claimNick(account: string, nick: string): Promise<boolean> {
  const key = nickKey(nick);
  return $lock(`nick:${key}`, async () => {
    const owner = await nickOwner(key);
    if (owner) return owner.acc === account;
    await $global.addCollectionItem(NICK_COLLECTION, { key, acc: account, t: Date.now() });
    return true;
  });
}

/** 처음 접속: 닉네임이 없으면 "사냥꾼1234" / "Hunter1234" 같은 빈 이름을 골라 등록 (설정에서 바꿀 수 있음) */
export const AUTO_NICK_PREFIX = { ko: '사냥꾼', en: 'Hunter' } as const;

export async function ensureNick(account: string, lang: unknown): Promise<string | null> {
  return $lock(`nickacc:${account}`, async () => {
    const st = ((await $global.getMyState()) || {}) as Record<string, unknown>;
    if (typeof st.nick === 'string' && st.nick) return st.nick;
    const prefix = lang === 'ko' ? AUTO_NICK_PREFIX.ko : AUTO_NICK_PREFIX.en;
    for (let i = 0; i < 6; i++) {
      const nick = prefix + String(1000 + Math.floor(Math.random() * (i < 3 ? 9000 : 90000)));
      if (await claimNick(account, nick)) {
        // nickAt = 0: 자동 이름은 바로 바꿀 수 있음
        await $global.updateMyState({ nick, nickAt: 0 });
        return nick;
      }
    }
    return null;
  });
}

export async function releaseNick(account: string, nick: string): Promise<void> {
  const key = nickKey(nick);
  await $lock(`nick:${key}`, async () => {
    const owner = await nickOwner(key);
    if (owner && owner.acc === account) await $global.deleteCollectionItem(NICK_COLLECTION, owner.id);
  });
}

// ---------------- 랭킹 (계정당 한 줄) ----------------

export const RANK_COLLECTION = 'ask_rank';
export type RankRow = { nick: string; v: number };
export type RankBoard = { caught: RankRow[]; best: RankRow[]; income: RankRow[] };

/** 유령 기지용 목장 모습 (허브 정보와 같은 짧은 키) */
export type GhostSnap = { c: string; d: string; gun: number; f: number; tt: number };

/** 포획 하나 반영: 잡은 수 +1, 가장 희귀한 확률(1/N의 N) 최대값, 초당 수익 + 유령 기지용 목장 모습과 시각 */
export async function rankCatch(account: string, nick: string, oneIn: number, income: number, snap?: GhostSnap): Promise<void> {
  const found = await $global.getCollectionItems(RANK_COLLECTION, { filters: [{ field: 'acc', operator: '==', value: account }], limit: 1 });
  const row = found[0];
  const look = snap ? { ...snap, t: Date.now() } : {};
  if (row) {
    await $global.updateCollectionItem(RANK_COLLECTION, {
      __id: row.__id, nick, caught: (Number(row.caught) || 0) + 1, best: Math.max(Number(row.best) || 0, oneIn), income, ...look,
    });
  } else {
    await $global.addCollectionItem(RANK_COLLECTION, { acc: account, nick, caught: 1, best: oneIn, income, ...look });
  }
}

export type GhostRow = { nick: string; c: string; d: string; gun: number; f: number; tt: number; pw: number };

/**
 * 유령 기지 (사용자 2026-12-03): 빈 자리를 최근에 잡은 유저들의 목장으로 채움. 계정 ID는 보내지 않음.
 * 칸마다 다시 검사 (잘못된 칸이 있는 줄은 버림).
 */
export async function rankGhosts(except: string, max = 7): Promise<GhostRow[]> {
  const rows = await $global.getCollectionItems(RANK_COLLECTION, { orderBy: [{ field: 't', direction: 'desc' }], limit: 30 });
  const out: GhostRow[] = [];
  for (const r of rows as Array<Record<string, unknown>>) {
    if (out.length >= max) break;
    if (r.acc === except || typeof r.nick !== 'string' || !r.nick) continue;
    const c = sanitizeHubField('c', r.c), d = sanitizeHubField('d', r.d), gun = sanitizeHubField('gun', r.gun);
    const f = sanitizeHubField('f', r.f), tt = sanitizeHubField('tt', r.tt), pw = sanitizeHubField('pw', Number(r.income) || 0);
    if (c === undefined || d === undefined || d === '' || gun === undefined || f === undefined || tt === undefined || pw === undefined) continue;
    out.push({ nick: r.nick, c: c as string, d: d as string, gun: gun as number, f: f as number, tt: tt as number, pw: pw as number });
  }
  return out;
}

export async function rankTop(): Promise<RankBoard> {
  const top = async (field: 'caught' | 'best' | 'income'): Promise<RankRow[]> => {
    const rows = await $global.getCollectionItems(RANK_COLLECTION, { orderBy: [{ field, direction: 'desc' }], limit: 10 });
    return rows.map((r: Record<string, unknown>) => ({ nick: typeof r.nick === 'string' && r.nick ? r.nick : '???', v: Number(r[field]) || 0 }));
  };
  const [caught, best, income] = await Promise.all([top('caught'), top('best'), top('income')]);
  return { caught, best, income };
}

/** 방 전체에 자랑할 만큼 희귀한 포획 (1/N의 N) */
export const BRAG_ONE_IN = 10_000;
