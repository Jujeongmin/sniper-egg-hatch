/**
 * 화면 문구: 한국어·영어 (스펙 6.10).
 * 처음엔 브라우저 언어(ko면 ko, 그 외 en). 설정에서 바꾸면 기기에 저장 후 새로고침.
 * 규칙·저장 데이터(sim/)는 언어와 무관. 새 문구는 STRINGS에 ko·en을 모두 넣을 것 (tests/i18n.test.ts가 확인).
 */
import { STRINGS } from './strings.ts';

export type Lang = 'ko' | 'en';
export const LANGS: readonly Lang[] = ['ko', 'en'];
export const LANG_NAME: Record<Lang, string> = { ko: '한국어', en: 'English' };

const KEY = 'dazepop-hunt.lang';

export type StrKey = keyof typeof STRINGS;

export function detectLang(saved: string | null, languages: readonly string[]): Lang {
  if (saved && (LANGS as readonly string[]).includes(saved)) return saved as Lang;
  for (const raw of languages) if (raw.toLowerCase().startsWith('ko')) return 'ko';
  return 'en';
}

function detect(): Lang {
  let saved: string | null = null;
  try { saved = localStorage.getItem(KEY); } catch { /* 저장소 막힘 */ }
  const nav = typeof navigator === 'undefined' ? null : navigator;
  return detectLang(saved, nav ? (nav.languages ?? [nav.language]) : []);
}

export const lang: Lang = detect();

/** 문구 (params의 {이름}을 값으로 바꿈). 모르는 키는 키 자체 (데이터 키 animal.x 등이 빠졌을 때 화면에서 바로 보이게) */
export function t(key: StrKey | string, params?: Record<string, string | number>): string {
  const e = (STRINGS as Record<string, { ko: string; en: string }>)[key];
  let s = e ? (e[lang] || e.en) : key;
  if (params) for (const [k, v] of Object.entries(params)) s = s.split(`{${k}}`).join(String(v));
  return s;
}

export const fontFamily = `'Do Hyeon', system-ui, sans-serif`;

/** html lang·글꼴 적용, Do Hyeon을 받을 때까지 최대 15초 기다림 (3D 라벨이 기본 글꼴로 구워지지 않게) */
export async function applyLang(): Promise<void> {
  document.documentElement.lang = lang;
  document.documentElement.style.setProperty('--font', fontFamily);
  try {
    // Do Hyeon은 글자 묶음(subset)별로 따로 받음 → 게임 문구에 쓰는 글자 전부를 미리 받아야 캔버스 글씨(표지판·랭킹판)가 기본 글꼴로 안 그려짐
    const all = Object.values(STRINGS as Record<string, { ko: string; en: string }>).map((e) => e[lang] || e.en).join('') + '가나다ABC123$%/.,!?';
    await Promise.race([document.fonts.load("64px 'Do Hyeon'", all), new Promise((r) => setTimeout(r, 15_000))]);
  } catch { /* 기본 글꼴 */ }
}

/** 캔버스에 그리기 전에 그 글자들의 글꼴 묶음을 받음 (닉네임 등 미리 모르는 글자) */
export async function fontFor(text: string): Promise<void> {
  try { await Promise.race([document.fonts.load("64px 'Do Hyeon'", text), new Promise((r) => setTimeout(r, 4000))]); } catch { /* 기본 글꼴 */ }
}

export function setLang(l: Lang): void {
  try { localStorage.setItem(KEY, l); } catch { /* 이번 새로고침만 기본 언어 */ }
  location.reload();
}
