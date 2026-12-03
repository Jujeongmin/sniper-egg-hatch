import { t } from '../i18n/i18n';
import { GUNS } from '../sim/content.ts';
import { formatNum } from '../sim/format.ts';
import type { GameState } from '../sim/state.ts';
import type { GameApp } from '../game/GameApp';
import { RARITY_COLOR } from '../game/Reveal';
import { button, el } from './dom';
import { diceIcons } from './diceIcons';
import { gunIcons } from './gunIcons';
import { Modal } from './Modal';

/** 총 상점 (참고작 배치: 가로 카드 줄, 이름·등급·그림·능력치 칸·가격/장착 버튼) */
export class GunShop {
  private readonly modal: Modal;
  private readonly row: HTMLDivElement;
  private readonly app: GameApp;
  private busy = false;

  constructor(app: GameApp) {
    this.app = app;
    this.modal = new Modal(app.ui, t('shop.title'));
    this.row = el('div', 'gun-row');
    this.modal.body.append(this.row);
    this.enableScroll(this.row);
    app.onState(() => { if (this.modal.isOpen) this.render(); });
  }

  /** PC: 휠 = 가로 넘기기, 마우스로 잡고 끌기. 끌다 뗀 것은 버튼 클릭으로 치지 않음 */
  private enableScroll(row: HTMLElement): void {
    row.addEventListener('wheel', (e) => {
      if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) { row.scrollLeft += e.deltaY; e.preventDefault(); }
    }, { passive: false });
    let down: { x: number; left: number; moved: boolean } | null = null;
    row.addEventListener('pointerdown', (e) => {
      if (e.pointerType !== 'mouse') return;
      down = { x: e.clientX, left: row.scrollLeft, moved: false };
    });
    window.addEventListener('pointermove', (e) => {
      if (!down) return;
      const dx = e.clientX - down.x;
      if (Math.abs(dx) > 6) { down.moved = true; row.classList.add('drag'); }
      if (down.moved) row.scrollLeft = down.left - dx;
    });
    window.addEventListener('pointerup', () => {
      if (down?.moved) {
        // 끌기를 끝낸 pointerup이 카드 버튼 클릭으로 처리되지 않게 한 번 막음
        const stop = (ev: Event): void => { ev.stopPropagation(); ev.preventDefault(); };
        row.addEventListener('pointerup', stop, { capture: true, once: true });
        setTimeout(() => row.removeEventListener('pointerup', stop, { capture: true }), 0);
      }
      down = null;
      row.classList.remove('drag');
    });
  }

  close(): void {
    this.modal.close();
  }

  /** focus = 처음 보여 줄 총 (토스트 "새 총 해금"에서 열 때), 없으면 장착한 총 */
  open(focus?: number): void {
    this.render();
    this.modal.open();
    const cur = this.row.children[focus ?? this.app.state.gun] as HTMLElement | undefined;
    cur?.scrollIntoView({ inline: 'center', block: 'nearest' });
  }

  private render(): void {
    const s: GameState = this.app.state;
    const icons = gunIcons(this.app.kit);
    const dice = diceIcons();
    this.row.replaceChildren(...GUNS.map((g, i) => {
      const card = el('div', 'gun-card');
      const c = RARITY_COLOR[g.rarity];
      card.style.background = `linear-gradient(180deg, ${c}, ${c}aa)`;
      const img = el('img');
      img.src = icons[i]!;
      img.alt = '';
      // 참고작: 카드에 그 총이 굴리는 주사위 (금·흰)
      const pips = el('div', 'gun-dice');
      for (const k of g.dice) {
        const d = el('img');
        d.alt = '';
        d.src = (k === 'w' ? dice.white : dice.gold)[5]!;
        pips.append(d);
      }
      const owned = s.gunsOwned.includes(i);
      const btn = owned
        ? button(s.gun === i ? t('shop.equipped') : t('shop.equip'), () => void this.act(i, 'equip'), `btn ${s.gun === i ? 'on' : 'eq'}`)
        // 참고작: 살 수 있으면 초록, 모자라면 빨강
        : button(formatNum(g.price), () => void this.act(i, 'buy'), `btn buy ${this.app.displayCoins >= g.price ? 'can' : 'cant'}`);
      card.append(
        el('div', 'nm outline', t(`gun.${g.id}`)),
        el('div', 'rr outline', t(`rarity.${g.rarity}`)),
        img, pips,
        el('div', 'st', `${t('shop.perShot', { n: formatNum(g.rangePerShot) })} · ${t('shop.zoom', { n: g.maxZoom })}`),
        // 주사위 수의 의미: 최대 행운 (금 5, 흰 3을 곱한 값). 행운이 클수록 큰·금 동물이 잘 나옴
        el('div', 'st luck', t('shop.luck', { n: formatNum([...g.dice].reduce((m, k) => m * (k === 'w' ? 3 : 5), 1)) })),
        btn,
      );
      return card;
    }));
  }

  private async act(i: number, kind: 'buy' | 'equip'): Promise<void> {
    if (this.busy) return;
    if (kind === 'buy' && this.app.displayCoins < GUNS[i]!.price) { this.app.hud.toast(t('shop.noCoins')); return; }
    this.busy = true;
    try {
      const r = kind === 'buy' ? await this.app.api.buyGun(i) : await this.app.api.equipGun(i);
      this.app.setState(r.state);
      if (!r.ok) this.app.hud.toast(r.reason === 'coins' ? t('shop.noCoins') : r.reason ?? '');
      else if (kind === 'buy') this.app.hud.toast(t('shop.bought', { name: t(`gun.${GUNS[i]!.id}`) }));
    } catch {
      this.app.hud.toast(t('range.busy'));
    } finally {
      this.busy = false;
    }
  }
}
