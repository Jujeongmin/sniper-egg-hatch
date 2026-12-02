/**
 * 로컬 모드: Verse8 서버에 붙기 전(verse 없음·연결 실패)에는 같은 서버 코드(server/src/server.ts)를 브라우저 안에서 돌림.
 * $global·$sender·$lock만 흉내 냄 (localStorage 저장). 치트 방지는 배포 서버에서만 의미 있음.
 */
const KEY = 'dazepop-hunt.local-server';
const ACCOUNT = 'local';

type Rec = Record<string, unknown>;
const g = globalThis as unknown as Rec;

function readAll(): Record<string, Rec> {
  try { return JSON.parse(localStorage.getItem(KEY) || '{}') as Record<string, Rec>; } catch { return {}; }
}
function writeAll(v: Record<string, Rec>): void {
  try { localStorage.setItem(KEY, JSON.stringify(v)); } catch { /* 저장 못 함: 이번 세션만 */ }
}

let chain: Promise<unknown> = Promise.resolve();

export function installLocalRuntime(): void {
  if (g.$global) return;
  // 로컬 개발 서버만: 광고 검증 건너뜀 (배포 서버엔 없음)
  g.__V8_LOCAL_ADS = true;
  g.$sender = { account: ACCOUNT, roomId: null };
  g.$global = {
    async getMyState(): Promise<Rec> { return readAll()[ACCOUNT] ?? {}; },
    async updateMyState(patch: Rec): Promise<void> {
      const all = readAll();
      all[ACCOUNT] = { ...(all[ACCOUNT] ?? {}), ...patch };
      writeAll(all);
    },
  };
  // 잠금: 한 줄로 차례차례 (브라우저 하나라 키 구분 없이 직렬화)
  g.$lock = <T>(_key: string, fn: () => Promise<T>): Promise<T> => {
    const run = chain.then(fn, fn);
    chain = run.catch(() => undefined);
    return run;
  };
}

export function resetLocalServer(): void {
  try { localStorage.removeItem(KEY); } catch { /* */ }
}
