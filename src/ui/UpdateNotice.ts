// 데이즈팝 러쉬(Dazepop Rush)의 같은 파일에서 가져옴 (사용자 2026-12-03 "러쉬처럼 업데이트하면 재접속 패널")
import { t } from '../i18n/i18n';
import { button, el } from './dom';

/** 빌드 번호 (vite.config.ts define: 빌드 시각의 36진수). 개발 서버에서는 'dev' */
declare const __BUILD_ID__: string;
const MINE = typeof __BUILD_ID__ === 'string' ? __BUILD_ID__ : 'dev';
/** 켠 뒤 이 시간 안에 새 버전을 알면 묻지 않고 바로 다시 불러옴 (ms) */
const AUTO_MS = 15_000;
/** 정기 확인 간격 (ms) · 같은 확인을 다시 하기까지 최소 간격 (ms) */
const EVERY = 30_000;
const MIN_GAP = 5_000;
/** 같은 버전으로 다시 불러온 기록 (반복 방지, 30분) */
const TRIED_KEY = 'dazepop-hunt.update.tried';
const TRIED_MS = 30 * 60_000;

/** 빌드 번호 → 빌드 시각 (36진수, 아니면 NaN) */
const stamp = (id: string): number => parseInt(id, 36);

/** 서버 번호가 내 것보다 새 버전인지 (서버 파일이 잠깐 옛것이어도 다시 불러오지 않게) */
function isNewer(id: string): boolean {
  const a = stamp(id);
  const b = stamp(MINE);
  return id !== MINE && (!Number.isFinite(a) || !Number.isFinite(b) || a > b);
}

/** 이 버전(내 것 → id)으로 이미 다시 불러와 봤는지 (30분 안) */
function triedBefore(id: string): boolean {
  if (new URLSearchParams(location.search).get('v') === id) return true;
  try {
    const raw = sessionStorage.getItem(TRIED_KEY);
    const r = raw ? (JSON.parse(raw) as { from?: string; to?: string; at?: number }) : null;
    return !!r && r.from === MINE && r.to === id && typeof r.at === 'number' && Date.now() - r.at < TRIED_MS;
  } catch {
    return false;
  }
}

/**
 * 새 버전으로 다시 불러오기: 같은 주소로 새로고침하면 Cloudflare가 첫 화면(index.html)을 10분 캐시해 옛 버전이 다시 뜸
 * (2026-12-01: 재접속 창이 반복됐음) → 주소에 새 버전 번호(v)를 붙여 캐시를 피함. Verse8이 붙인 다른 값(sha·account 등)은 그대로.
 * 반복 방지로 시도 기록을 남김 (그래도 옛 버전이 뜨면 30분간 다시 묻지 않음)
 */
function reloadTo(id: string): void {
  try { sessionStorage.setItem(TRIED_KEY, JSON.stringify({ from: MINE, to: id, at: Date.now() })); } catch { /* 주소의 v로도 막힘 */ }
  const u = new URL(location.href);
  u.searchParams.set('v', id);
  location.replace(u.toString());
}

let checkNow: () => void = () => undefined;

/**
 * 지금 바로 확인 (최소 간격 5초): 게임 서버에 다시 붙었을 때 (net/lobby). 배포하면 게임 서버가 다시 시작돼 접속이 끊겼다 붙으므로
 * 그때 확인하면 배포 직후 바로 창이 뜸 (참고한 다른 Verse8 게임과 같은 방식, 사용자 2026-12-01)
 */
export function checkUpdateNow(): void {
  checkNow();
}

/**
 * 새 버전 알림 (사용자 2026-12-01: 업데이트할 때마다 접속 중인 유저도 재접속하게): 배포된 version.json을 받아 보고
 * 내 빌드보다 새 버전이면 가운데 창 "업데이트됐어요" + [재접속]. 누르면 저장하고 새 버전으로 다시 불러옴. 창은 닫을 수 없음
 * (옛 버전으로 계속하면 서버 규칙과 어긋날 수 있음). 확인 때: 켤 때, 30초마다, 탭이 다시 보일 때, 게임 서버에 다시 붙을 때(checkUpdateNow).
 * 개발 서버(빌드 번호 없음)에서는 안 함.
 */
export function startUpdateCheck(ui: HTMLElement, save: () => void): void {
  if (import.meta.env.DEV || MINE === 'dev') return;
  let shown = false;
  let last = 0;
  const check = async (): Promise<void> => {
    const now = Date.now();
    if (shown || now - last < MIN_GAP) return;
    last = now;
    try {
      const r = await fetch(`${import.meta.env.BASE_URL}version.json?t=${now}`, { cache: 'no-store' });
      if (!r.ok) return;
      const v = (await r.json()) as { id?: unknown };
      if (typeof v.id !== 'string' || !isNewer(v.id) || triedBefore(v.id)) return;
      // 켠 지 얼마 안 됐으면 (로딩 중) 창 없이 바로 새 버전으로 (2026-12-01: 로딩 화면에서 창이 떠 어색했음)
      if (performance.now() < AUTO_MS) { reloadTo(v.id); return; }
      show(v.id);
    } catch { /* 다음에 다시 */ }
  };
  const show = (id: string): void => {
    shown = true;
    const wrap = el('div', 'result-wrap ui-on in update-wrap');
    const card = el('div', 'result-card');
    card.append(el('div', 'result-title', t('upd.title')), el('div', 'result-tip', t('upd.body')));
    const row = el('div', 'reb-btns');
    row.append(button(t('upd.btn'), () => {
      try { save(); } catch { /* 저장 실패해도 다시 불러옴 */ }
      reloadTo(id);
    }, 'btn big'));
    card.append(row);
    wrap.append(card);
    ui.append(wrap);
  };
  checkNow = () => void check();
  window.setInterval(() => void check(), EVERY);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') void check(); });
  void check();
}
