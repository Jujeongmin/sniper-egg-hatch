import { getVolume, onVolume } from './audioPrefs';

/**
 * 효과음 (PixelLab으로 만든 짧은 mp3, public/audio/sfx). 짧은 소리라 AudioBuffer로 디코드해 둠
 * (8개 합쳐 약 8.5초 모노 → 약 1.5MB, 메모리 체크리스트: 긴 곡만 스트리밍).
 * 첫 사용자 입력 때 AudioContext를 만들고 불러옴 (자동 재생 제한). 크기는 설정의 효과음 슬라이더.
 * 파일을 바꾸면 이름도 바꿀 것 (_v2): 배포 서버가 같은 이름을 캐시함.
 */
export type SfxName = 'shot' | 'whoosh' | 'dice' | 'hit' | 'lucky' | 'egg' | 'chest' | 'coin';

const FILES: Record<SfxName, string> = {
  shot: 'shot_v1.mp3',
  whoosh: 'whoosh_v1.mp3',
  dice: 'dice_v1.mp3',
  hit: 'hit_v1.mp3',
  lucky: 'lucky_v1.mp3',
  egg: 'egg_v1.mp3',
  chest: 'chest_v1.mp3',
  coin: 'coin_v1.mp3',
};

/** 소리별 기본 크기 (서로 비슷하게 들리게) */
const BASE: Record<SfxName, number> = { shot: 0.5, whoosh: 0.45, dice: 0.55, hit: 0.7, lucky: 0.6, egg: 0.6, chest: 0.6, coin: 0.35 };

/** 슬라이더 값 → 소리 크기 (제곱: 가운데 = 체감 절반쯤) */
const curve = (v: number): number => v * v;

class Sfx {
  private ctx: AudioContext | null = null;
  private out: GainNode | null = null;
  private readonly bufs = new Map<SfxName, AudioBuffer>();

  constructor() {
    const unlock = (): void => { this.ensure(); window.removeEventListener('pointerdown', unlock); window.removeEventListener('keydown', unlock); };
    window.addEventListener('pointerdown', unlock);
    window.addEventListener('keydown', unlock);
    onVolume((ch, v) => { if (ch === 'sfx' && this.out) this.out.gain.value = curve(v); });
  }

  private ensure(): AudioContext | null {
    if (this.ctx) return this.ctx;
    try {
      const ctx = new AudioContext();
      const out = ctx.createGain();
      out.gain.value = curve(getVolume('sfx'));
      out.connect(ctx.destination);
      this.ctx = ctx;
      this.out = out;
      const base = `${import.meta.env.BASE_URL}audio/sfx/`;
      for (const [name, file] of Object.entries(FILES) as Array<[SfxName, string]>) {
        fetch(base + file)
          .then((r) => r.arrayBuffer())
          .then((a) => ctx.decodeAudioData(a))
          .then((b) => { this.bufs.set(name, b); })
          .catch(() => undefined);
      }
    } catch { /* 오디오 없음 */ }
    return this.ctx;
  }

  /**
   * 한 번 재생. rate = 재생 속도(음 높이), vol = 기본 크기에 곱함,
   * dur = 이 길이(초)에서 잘라 짧게 줄여 끝냄 (총알 비행처럼 길이가 정해진 소리).
   */
  play(name: SfxName, opts: { rate?: number; vol?: number; dur?: number } = {}): void {
    if (getVolume('sfx') <= 0) return;
    const ctx = this.ensure();
    const buf = this.bufs.get(name);
    if (!ctx || !buf || !this.out) return;
    if (ctx.state === 'suspended') void ctx.resume();
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = opts.rate ?? 1;
    const g = ctx.createGain();
    const v = BASE[name] * (opts.vol ?? 1);
    g.gain.value = v;
    src.connect(g).connect(this.out);
    src.start();
    if (opts.dur !== undefined) {
      const end = ctx.currentTime + opts.dur;
      g.gain.setValueAtTime(v, Math.max(ctx.currentTime, end - 0.15));
      g.gain.linearRampToValueAtTime(0.0001, end);
      src.stop(end + 0.02);
    }
  }
}

export const sfx = new Sfx();
