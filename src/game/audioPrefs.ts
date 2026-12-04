/**
 * 소리 크기 설정 (배경음 / 효과음, 0~1). 이 기기에 저장.
 * 예전 배경음 켜기/끄기 저장값('off')은 배경음 0으로 옮김.
 */
export type AudioChannel = 'bgm' | 'sfx';

const KEY = 'dazepop-hunt.volume';
const OLD_BGM_KEY = 'dazepop-hunt.bgm';

const levels: Record<AudioChannel, number> = { bgm: 1, sfx: 1 };
const listeners: Array<(ch: AudioChannel, v: number) => void> = [];

function clamp01(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : null;
}

try {
  const raw = localStorage.getItem(KEY);
  if (raw) {
    const o = JSON.parse(raw) as Record<string, unknown>;
    levels.bgm = clamp01(o.bgm) ?? 1;
    levels.sfx = clamp01(o.sfx) ?? 1;
  } else if (localStorage.getItem(OLD_BGM_KEY) === 'off') {
    levels.bgm = 0;
  }
} catch { /* 저장소 막힘: 기본값 */ }

export function getVolume(ch: AudioChannel): number {
  return levels[ch];
}

export function setVolume(ch: AudioChannel, v: number): void {
  const c = clamp01(v);
  if (c === null || c === levels[ch]) return;
  levels[ch] = c;
  try { localStorage.setItem(KEY, JSON.stringify(levels)); } catch { /* */ }
  for (const f of listeners) f(ch, c);
}

export function onVolume(f: (ch: AudioChannel, v: number) => void): void {
  listeners.push(f);
}
