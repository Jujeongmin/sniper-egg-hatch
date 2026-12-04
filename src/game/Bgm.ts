import { getVolume, onVolume } from './audioPrefs';

/**
 * 배경음악: <audio> 하나로 스트리밍 (메모리 체크리스트: 긴 곡은 decodeAudioData로 PCM에 올리지 않음).
 * 브라우저 자동 재생 제한 때문에 첫 탭·클릭 때 시작. 크기는 설정의 배경음 슬라이더 (0이면 멈춤, 이 기기에 저장).
 * loopStart/loopEnd가 있으면 끝 근처에서 시작점으로 되돌려 이음매 없이 반복 (없으면 그냥 loop).
 */
export class Bgm {
  private readonly el: HTMLAudioElement;
  private started = false;
  private readonly base: number;
  /** iOS는 <audio>.volume을 무시해서 WebAudio gain으로 크기 조절 (첫 입력 때 연결, 실패하면 el.volume) */
  private ctx: AudioContext | null = null;
  private gain: GainNode | null = null;

  private readonly loopStart: number;
  private readonly loopEnd: number;

  constructor(src: string, loopStart = 0, loopEnd = 0, volume = 0.35) {
    this.loopStart = loopStart;
    this.loopEnd = loopEnd;
    this.base = volume;
    this.el = new Audio();
    this.el.src = src;
    this.el.preload = 'auto';
    this.el.loop = !(loopEnd > 0);
    this.apply(getVolume('bgm'));
    if (loopEnd > 0) this.el.addEventListener('timeupdate', () => { if (this.el.currentTime >= this.loopEnd - 0.05) this.el.currentTime = this.loopStart; });
    const start = (): void => {
      if (this.started) return;
      this.started = true;
      this.hookGain();
      if (this.on) void this.el.play().catch(() => { this.started = false; });
    };
    window.addEventListener('pointerdown', start);
    window.addEventListener('keydown', start);
    // 탭을 숨기면 멈추고 돌아오면 다시
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.el.pause();
      else if (this.on && this.started) { if (this.ctx?.state === 'suspended') void this.ctx.resume(); void this.el.play().catch(() => undefined); }
    });
    onVolume((ch, v) => { if (ch === 'bgm') this.apply(v); });
  }

  private get on(): boolean {
    return getVolume('bgm') > 0;
  }

  private hookGain(): void {
    if (this.ctx) { if (this.ctx.state === 'suspended') void this.ctx.resume(); return; }
    try {
      const ctx = new AudioContext();
      const g = ctx.createGain();
      ctx.createMediaElementSource(this.el).connect(g).connect(ctx.destination);
      this.ctx = ctx;
      this.gain = g;
      this.apply(getVolume('bgm'));
    } catch { /* WebAudio 없음: el.volume으로 */ }
  }

  /** 슬라이더 값 반영: 0이면 멈춤, 0에서 올리면 다시 재생 (슬라이더 조작 = 사용자 입력이라 재생 허용) */
  private apply(level: number): void {
    // 사람 귀는 로그 스케일이라 제곱으로 (슬라이더 가운데 = 체감 절반쯤)
    const v = Math.min(1, this.base * level * level);
    if (this.gain) { this.el.volume = 1; this.gain.gain.value = v; } else this.el.volume = v;
    if (this.ctx?.state === 'suspended' && level > 0) void this.ctx.resume();
    if (level <= 0) this.el.pause();
    else if (this.started && this.el.paused && !document.hidden) void this.el.play().catch(() => undefined);
  }
}
