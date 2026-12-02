import { t } from '../i18n/i18n';
import { ZONES } from '../sim/content.ts';
import { incomePerSec, maxZone } from '../sim/econ.ts';
import { formatNum } from '../sim/format.ts';
import type { GameState } from '../sim/state.ts';
import { button, el, setText } from './dom';
import { icon } from './icons';

/** 상단 사거리·다음 지역, 왼쪽 아래 코인·초당 수익, 오른쪽 버튼, 배너·토스트 */
export class Hud {
  readonly root: HTMLDivElement;
  private readonly rangeNum: HTMLElement;
  private readonly next: HTMLElement;
  private readonly fill: HTMLElement;
  private readonly coins: HTMLElement;
  private readonly income: HTMLElement;
  private readonly banner: HTMLElement;
  private readonly toastEl: HTMLElement;
  readonly hint: HTMLElement;
  private readonly panels: HTMLElement[];
  private bannerTimer = 0;
  private toastTimer = 0;
  onShop: (() => void) | null = null;
  onDex: (() => void) | null = null;

  constructor(parent: HTMLElement, mode: 'server' | 'local') {
    this.root = el('div', 'hud');
    const top = el('div', 'h-top');
    const box = el('div', 'h-range');
    this.rangeNum = el('div', 'h-range-num');
    this.next = el('div', 'h-next');
    const bar = el('div', 'h-bar');
    this.fill = el('i');
    bar.append(this.fill);
    box.append(this.rangeNum, this.next, bar);
    top.append(box);
    const left = el('div', 'h-left');
    const coinPill = el('div', 'pill');
    this.coins = el('span');
    coinPill.append(icon('coin'), this.coins);
    this.income = el('small');
    coinPill.append(this.income);
    left.append(coinPill);
    const right = el('div', 'h-right');
    right.append(button(t('hud.shop'), () => this.onShop?.(), 'btn small'), button(t('hud.dex'), () => this.onDex?.(), 'btn small'));
    this.banner = el('div', 'h-banner');
    this.toastEl = el('div', 'h-toast');
    this.hint = el('div', 'h-hint');
    this.hint.hidden = true;
    this.panels = [top, left, right, this.hint];
    this.root.append(top, left, right, this.banner, this.toastEl, this.hint);
    if (mode === 'local') this.root.append(el('div', 'h-mode', t('hud.localMode')));
    parent.append(this.root);
  }

  /** range = 표시용 사거리 (서버 값 + 아직 안 보낸 클릭), coins = 표시용 코인 */
  render(s: GameState, range: number, coins: number): void {
    setText(this.rangeNum, `${formatNum(range)}`);
    this.rangeNum.prepend(el('small', '', t('hud.range')));
    const z = maxZone({ ...s, range });
    const nz = ZONES[z];
    if (nz) {
      const cur = ZONES[z - 1]!.rangeNeed;
      setText(this.next, `${t('hud.next', { zone: t(`zone.${nz.key}`) })}  ${formatNum(range)} / ${formatNum(nz.rangeNeed)}`);
      this.fill.style.width = `${Math.min(100, ((range - cur) / (nz.rangeNeed - cur)) * 100)}%`;
    } else {
      setText(this.next, t('hud.allZones'));
      this.fill.style.width = '100%';
    }
    setText(this.coins, formatNum(coins));
    setText(this.income, t('hud.perSec', { n: formatNum(incomePerSec(s)) }));
  }

  showBanner(text: string, ms = 2600): void {
    setText(this.banner, text);
    this.banner.classList.add('on');
    clearTimeout(this.bannerTimer);
    this.bannerTimer = window.setTimeout(() => this.banner.classList.remove('on'), ms);
  }

  toast(text: string, ms = 1800): void {
    setText(this.toastEl, text);
    this.toastEl.classList.add('on');
    clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => this.toastEl.classList.remove('on'), ms);
  }

  /** 사격장·연출 중엔 기지 HUD만 숨김 (배너·토스트는 계속) */
  setVisible(v: boolean): void {
    for (const p of this.panels) p.style.display = v ? '' : 'none';
  }
}
