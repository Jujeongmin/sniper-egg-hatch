import { t } from '../i18n/i18n';
import { ZONES } from '../sim/content.ts';
import { incomePerSec, maxZoneFor, REBIRTH_MIN_ZONE } from '../sim/econ.ts';
import { formatNum } from '../sim/format.ts';
import type { GameState } from '../sim/state.ts';
import { button, el, setText } from './dom';
import { icon, type IconName } from './icons';

function iconButton(ico: IconName, label: string, cls: string, onPress: () => void): HTMLButtonElement {
  const b = button('', onPress, `h-ibtn ${cls} ui-on`);
  b.append(icon(ico), el('span', 'lbl outline', label));
  return b;
}

/**
 * 기지 HUD (참고작 배치): 상단 가운데 사거리 + 다음 지역 진행바, 왼쪽 상점·도감 버튼, 왼쪽 아래 사거리·코인,
 * 오른쪽 가운데 내 동물 버튼, 아래 가운데 나가기(훈련 중). 배너·토스트는 늘 보임.
 */
export class Hud {
  readonly root: HTMLDivElement;
  private readonly rangeNum: HTMLElement;
  private readonly next: HTMLElement;
  private readonly fill: HTMLElement;
  private readonly barText: HTMLElement;
  private readonly coins: HTMLElement;
  private readonly income: HTMLElement;
  private readonly banner: HTMLElement;
  private readonly toastEl: HTMLElement;
  readonly hint: HTMLElement;
  readonly leave: HTMLButtonElement;
  private readonly panels: HTMLElement[];
  private bannerTimer = 0;
  private toastTimer = 0;
  private readonly notes: HTMLElement;
  private readonly notesTop: HTMLElement;
  /** 아래 가운데 칸 (참고작 핫바): 1 = 든 총, 2 = 안고 있는 동물 */
  private readonly hotbar: HTMLElement;
  /** LUCKY SNIPE 배지 (참고작 오른쪽 위: 클로버 + 남은 수 + DETAILS) */
  private readonly lucky: HTMLElement;
  private readonly luckyN: HTMLElement;
  private readonly hotGun: HTMLImageElement;
  private readonly hotAnimal: HTMLElement;
  onShop: (() => void) | null = null;
  private shopBtn!: HTMLButtonElement;
  onDex: (() => void) | null = null;
  /** 환생 버튼 (마지막 지역을 열었거나 환생한 적 있을 때만 보임) */
  onRebirth: (() => void) | null = null;
  private rebBtn!: HTMLButtonElement;
  onPen: (() => void) | null = null;
  onLeave: (() => void) | null = null;

  constructor(parent: HTMLElement, mode: 'server' | 'local') {
    this.root = el('div', 'hud');
    const top = el('div', 'h-top');
    const rangeLine = el('div', 'h-range outline');
    this.rangeNum = el('b');
    rangeLine.append(icon('target'), el('span', '', t('hud.range')), this.rangeNum);
    this.next = el('div', 'h-next outline');
    const bar = el('div', 'h-bar');
    this.fill = el('i');
    this.barText = el('span', 'outline');
    bar.append(this.fill, this.barText);
    top.append(rangeLine, this.next, bar);

    const side = el('div', 'h-side');
    side.append(
      (this.shopBtn = iconButton('gun', t('hud.shop'), 'red', () => this.onShop?.())),
      iconButton('book', t('hud.dex'), 'blue', () => this.onDex?.()),
      (this.rebBtn = iconButton('reb', t('reb.title'), 'purple', () => this.onRebirth?.())),
    );
    this.rebBtn.hidden = true;
    const right = el('div', 'h-right');
    const paw = button('', () => this.onPen?.(), 'h-ibtn yellow ui-on');
    const pi = el('span', 'ico ico-paw');
    pi.innerHTML = '<svg viewBox="0 0 64 64"><g fill="#3a86ff" stroke="#1b2036" stroke-width="3"><ellipse cx="32" cy="42" rx="14" ry="12"/><ellipse cx="14" cy="28" rx="6" ry="8"/><ellipse cx="25" cy="17" rx="6" ry="8"/><ellipse cx="39" cy="17" rx="6" ry="8"/><ellipse cx="50" cy="28" rx="6" ry="8"/></g></svg>';
    paw.append(pi, el('span', 'lbl outline', t('hud.pen')));
    right.append(paw);

    // 돈: 사거리 막대 바로 아래 가운데 (사용자 2026-12-03: 왼쪽 아래 사거리는 위와 겹치니 빼고 돈을 잘 보이게)
    const stats = el('div', 'h-stats outline');
    const c = el('div', 'coins');
    this.coins = el('span');
    this.income = el('small');
    c.append(icon('coin'), this.coins, this.income);
    stats.append(c);
    top.append(stats);

    this.leave = button(t('train.leave'), () => this.onLeave?.(), 'btn red h-leave ui-on');
    this.leave.hidden = true;
    this.banner = el('div', 'h-banner');
    this.toastEl = el('div', 'h-toast');
    this.notes = el('div', 'h-notes');
    // 업그레이드 가능 알림: 화면 가운데 조금 위 (참고작)
    this.notesTop = el('div', 'h-notes top');
    this.lucky = el('div', 'h-lucky ui-on');
    this.luckyN = el('b', 'outline');
    const lt = el('div', 'h-lucky-t');
    lt.append(el('span', 'outline', 'LUCKY SNIPE'), this.luckyN);
    const det = button(t('lucky.details'), () => this.notify({ top: true, icon: 'star', title: 'LUCKY SNIPE', body: this.luckyLeft <= 1 ? t('lucky.descNext') : t('lucky.desc', { n: this.luckyLeft }), ms: 5000 }), 'btn small blue h-lucky-btn');
    this.lucky.append(el('div', 'h-lucky-ico', '🍀'), lt, det);
    this.hotbar = el('div', 'h-hotbar');
    const s1 = el('div', 'h-slot on');
    this.hotGun = el('img');
    this.hotGun.alt = '';
    s1.append(el('b', 'h-slot-n', '1'), this.hotGun);
    this.hotAnimal = el('div', 'h-slot');
    this.hotAnimal.hidden = true;
    this.hotbar.append(s1, this.hotAnimal);
    this.hint = el('div', 'h-hint');
    this.hint.hidden = true;
    // 연출 중 숨길 것: LUCKY 배지도 (총 던지기 장면에 떠 있었음)
    this.panels = [top, side, right, this.hint, this.lucky];
    this.root.append(top, side, right, this.leave, this.banner, this.toastEl, this.notes, this.notesTop, this.hotbar, this.lucky, this.hint);
    if (mode === 'local' && import.meta.env.DEV) this.root.append(el('div', 'h-mode', t('hud.localMode')));
    parent.append(this.root);
  }

  /** range = 표시용 사거리 (서버 값 + 아직 안 보낸 클릭), coins = 표시용 코인 */
  render(s: GameState, range: number, coins: number, boosted = false): void {
    // 나가기 버튼(훈련)이 있을 땐 핫바를 숨김 (같은 자리)
    this.hotbar.hidden = !this.leave.hidden;
    setText(this.rangeNum, boosted ? `${formatNum(range)} x2` : formatNum(range));
    const z = maxZoneFor(range);
    this.rebBtn.hidden = !(z >= REBIRTH_MIN_ZONE || (s.rebirths ?? 0) > 0);
    this.rebBtn.classList.toggle('ready', z >= REBIRTH_MIN_ZONE);
    const nz = ZONES[z];
    if (nz) {
      const cur = ZONES[z - 1]!.rangeNeed;
      setText(this.next, t('hud.next', { zone: t(`zone.${nz.key}`) }));
      setText(this.barText, `${formatNum(range)} / ${formatNum(nz.rangeNeed)}`);
      this.fill.style.width = `${Math.min(100, ((range - cur) / (nz.rangeNeed - cur)) * 100)}%`;
    } else {
      setText(this.next, t('hud.allZones'));
      setText(this.barText, formatNum(range));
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

  /**
   * 오른쪽 아래 알림 카드 (참고작 이벤트 카드 모양: 어두운 둥근 판 + 노란 제목 + 흰 본문). 버튼이 있으면 누르면 onAction.
   * 쌓이면 위로 올라가고 3개까지. 방치 보상·업그레이드 가능 알림에 씀.
   */
  /** img = 아이콘 대신 그림 (총 그림 등), title이 비면 제목 줄 없음 */
  notify(o: { top?: boolean; icon?: IconName; img?: string; title: string; body: string; action?: string; onAction?: () => void; ms?: number }): void {
    const card = el('div', 'h-note ui-on');
    if (o.img) { const im = el('img', 'h-note-ico h-note-img'); im.alt = ''; im.src = o.img; card.append(im); }
    else if (o.icon) { const ic = icon(o.icon); ic.classList.add('h-note-ico'); card.append(ic); }
    const txt = el('div', 'h-note-txt');
    if (o.title) txt.append(el('div', 'h-note-title outline', o.title));
    txt.append(el('div', 'h-note-body outline', o.body));
    card.append(txt);
    const close = (): void => { card.classList.remove('on'); window.setTimeout(() => card.remove(), 300); };
    if (o.action && o.onAction) {
      const b = button(o.action, () => { o.onAction!(); close(); }, 'btn green h-note-btn');
      card.append(b);
    }
    const box = o.top ? this.notesTop : this.notes;
    box.prepend(card);
    while (box.children.length > (o.top ? 1 : 3)) box.lastElementChild!.remove();
    requestAnimationFrame(() => card.classList.add('on'));
    window.setTimeout(close, o.ms ?? 4500);
  }

  private luckyLeft = 25;
  setLucky(n: number): void {
    this.luckyLeft = n;
    // 숫자만 있으면 "1 = 한 마리 더 잡은 다음"으로 읽힘 (사용자 2026-12-03) → "N번째", 1이면 "다음!"
    setText(this.luckyN, n <= 1 ? t('lucky.next') : t('lucky.n', { n }));
    this.lucky.classList.toggle('soon', n <= 3);
  }

  /** 코인 숫자가 톡 튐 (동전이 들어올 때) */
  bumpCoins(): void {
    const c = this.coins.parentElement;
    if (!c) return;
    c.classList.remove('bump');
    void c.offsetWidth;
    c.classList.add('bump');
  }

  setHotbarGun(url: string): void {
    if (url && this.hotGun.src !== url) this.hotGun.src = url;
  }

  /** 안고 있는 동물 그림 (없으면 칸 숨김) */
  setHotbarAnimal(img: HTMLImageElement | null, sell = false): void {
    this.hotAnimal.hidden = !img;
    this.hotAnimal.classList.toggle('sell', !!img && sell);
    if (img) {
      this.hotAnimal.replaceChildren(el('b', 'h-slot-n', '2'), img);
      // 울타리가 꽉 차서 안고 있는 동물: 팔아야 한다는 표시
      if (sell) this.hotAnimal.append(el('span', 'h-slot-sell outline', t('carry.sellTag')));
    }
  }

  /** 상점 버튼 그림을 게임 속 총 그림으로 */
  setShopImage(url: string): void {
    if (!url) return;
    const img = el('img', 'ico gun-img');
    img.src = url;
    img.alt = '';
    this.shopBtn.querySelector('.ico')?.replaceWith(img);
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
    if (!v) this.leave.hidden = true;
  }
}
