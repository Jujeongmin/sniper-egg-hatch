/**
 * 배경음악: <audio> 하나로 스트리밍 (메모리 체크리스트: 긴 곡은 decodeAudioData로 PCM에 올리지 않음).
 * 브라우저 자동 재생 제한 때문에 첫 탭·클릭 때 시작. 설정에서 켜고 끔 (이 기기에 저장).
 * loopStart/loopEnd가 있으면 끝 근처에서 시작점으로 되돌려 이음매 없이 반복 (없으면 그냥 loop).
 */
const KEY = 'dazepop-hunt.bgm';

export class Bgm {
  private readonly el: HTMLAudioElement;
  private started = false;
  private on: boolean;

  private readonly loopStart: number;
  private readonly loopEnd: number;

  constructor(src: string, loopStart = 0, loopEnd = 0, volume = 0.35) {
    this.loopStart = loopStart;
    this.loopEnd = loopEnd;
    this.el = new Audio();
    this.el.src = src;
    this.el.preload = 'auto';
    this.el.volume = volume;
    this.el.loop = !(loopEnd > 0);
    let saved: string | null = null;
    try { saved = localStorage.getItem(KEY); } catch { /* */ }
    this.on = saved !== 'off';
    if (loopEnd > 0) this.el.addEventListener('timeupdate', () => { if (this.el.currentTime >= this.loopEnd - 0.05) this.el.currentTime = this.loopStart; });
    const start = (): void => {
      if (this.started) return;
      this.started = true;
      if (this.on) void this.el.play().catch(() => { this.started = false; });
    };
    window.addEventListener('pointerdown', start);
    window.addEventListener('keydown', start);
    // 탭을 숨기면 멈추고 돌아오면 다시
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.el.pause();
      else if (this.on && this.started) void this.el.play().catch(() => undefined);
    });
  }

  get enabled(): boolean {
    return this.on;
  }

  setEnabled(v: boolean): void {
    this.on = v;
    try { localStorage.setItem(KEY, v ? 'on' : 'off'); } catch { /* */ }
    if (v) { this.started = true; void this.el.play().catch(() => undefined); } else this.el.pause();
  }
}
