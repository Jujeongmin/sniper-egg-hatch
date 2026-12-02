import { t } from '../i18n/i18n';
import { ANIMALS, MUTATION_IDS, SIZE_IDS, ZONES } from '../sim/content.ts';
import { formatNum } from '../sim/format.ts';
import type { GameApp } from '../game/GameApp';
import { RARITY_COLOR } from '../game/Reveal';
import { button, el } from './dom';
import { icon } from './icons';
import { zoneFound, zoneRewardPct } from '../sim/econ.ts';
import { TRAIL_COLORS, TRAIL_KEYS } from '../game/projectiles';
import { Modal } from './Modal';
import { portraitImg, setPortraitKit } from './PenPanel';

/** 도감: 지역 탭 → 동물 6칸 (못 잡은 건 ???), 크기 4 × 변이 3 수집 칸, 지역 안 출현 확률 */
export class DexPanel {
  private readonly modal: Modal;
  private readonly app: GameApp;
  private zone = 1;

  constructor(app: GameApp) {
    this.app = app;
    setPortraitKit(app.kit);
    this.modal = new Modal(app.ui, t('dex.title'));
    app.onState(() => { if (this.modal.isOpen) this.render(); });
  }

  private busy = false;

  private async act(call: () => Promise<{ ok?: boolean; state: import('../sim/state.ts').GameState }>): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    try { const r = await call(); this.app.setState(r.state); } catch { this.app.hud.toast(t('range.busy')); } finally { this.busy = false; }
  }

  open(): void {
    this.render();
    this.modal.open();
  }

  private render(): void {
    const s = this.app.state;
    const found = ANIMALS.filter((a) => (s.dex[a.id] ?? 0) > 0).length;
    const tabs = el('div', 'dex-tabs');
    for (const z of ZONES) {
      const b = el('button', `dex-tab ui-on${z.id === this.zone ? ' on' : ''}${s.range < z.rangeNeed ? ' locked' : ''}`, t(`zone.${z.key}`));
      b.type = 'button';
      b.addEventListener('pointerup', () => { this.zone = z.id; this.render(); });
      tabs.append(b);
    }
    const zd = ZONES[this.zone - 1]!;
    const list = ANIMALS.filter((a) => a.zone === this.zone);
    const total = list.reduce((sum, a) => sum + a.weight, 0);
    const grid = el('div', 'dex-grid');
    for (const a of list) {
      const bits = s.dex[a.id] ?? 0;
      const known = bits > 0;
      const card = el('div', `dex-card${known ? '' : ' unknown'}`);
      card.style.background = `linear-gradient(180deg, ${RARITY_COLOR[a.rarity]}, ${RARITY_COLOR[a.rarity]}bb)`;
      const rr = el('div', 'rr', t(`rarity.${a.rarity}`));
      rr.style.color = RARITY_COLOR[a.rarity];
      card.append(portraitImg(a.id, known), el('div', 'nm', known ? t(`animal.${a.id}`) : t('dex.unknown')), rr, el('div', 'od', t('dex.odds', { n: formatNum(Math.round(total / a.weight)) })));
      const marks = el('div', 'dex-marks');
      SIZE_IDS.forEach((sz, si) => {
        marks.append(el('span', '', sz === 'normal' ? '·' : t(`size.${sz}`)));
        MUTATION_IDS.forEach((mu, mi) => {
          const on = (bits >> (si * 3 + mi)) & 1;
          marks.append(el('i', on ? `on ${mu === 'silver' ? 's' : mu === 'gold' ? 'g' : ''}` : ''));
        });
      });
      card.append(marks);
      grid.append(card);
    }
    const head = el('div', 'mdl-desc', s.range < zd.rangeNeed ? t('dex.locked', { n: formatNum(zd.rangeNeed) }) : t('dex.count', { n: found, all: ANIMALS.length }));
    // 지역 완성 보상 (참고작: 진행 막대 n/8 + 꼬리 + 수익 %, 받기 / 잠김)
    const zf = zoneFound(s, this.zone);
    const bit = 1 << (this.zone - 1);
    const claimed = ((s.zoneClaims ?? 0) & bit) !== 0;
    const done = zf.found >= zf.all;
    const prog = el('div', 'dex-prog');
    const bar = el('div', 'dex-bar');
    const fill = el('i');
    fill.style.width = `${(zf.found / zf.all) * 100}%`;
    bar.append(fill, el('span', 'outline', `${zf.found}/${zf.all}`));
    const reward = el('div', `dex-reward${done && !claimed ? ' ready' : ''}`);
    const sw = el('div', 'dex-trail');
    sw.style.background = `linear-gradient(90deg, transparent, ${TRAIL_COLORS[this.zone]})`;
    const info = el('div', 'dex-rinfo');
    info.append(el('div', 'outline', t(`trail.${TRAIL_KEYS[this.zone]}`)), el('div', 'dex-pct outline', `+${zoneRewardPct(this.zone)}%`));
    const using = (s.trail ?? 0) === this.zone;
    const btn = claimed
      ? button(using ? t('dex.using') : t('dex.use'), () => void this.act(() => this.app.api.setTrail(using ? 0 : this.zone)), `btn small ${using ? 'gray' : 'blue'}`)
      : button(done ? t('dex.claim') : t('dex.lockedBtn'), () => void this.act(() => this.app.api.claimZone(this.zone)), `btn small ${done ? 'green' : 'gray'}`);
    if (!claimed && !done) btn.disabled = true;
    reward.append(icon('gift'), sw, info, btn);
    prog.append(bar, reward);
    this.modal.body.replaceChildren(tabs, head, prog, grid);
  }
}
