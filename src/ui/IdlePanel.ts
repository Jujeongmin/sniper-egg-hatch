import { t } from '../i18n/i18n';
import { formatNum } from '../sim/format.ts';
import { button, el } from './dom';
import { icon } from './icons';
import { Modal } from './Modal';

/**
 * 방치 보상 창 (사용자 2026-12-03 "게임 들어오면 보여야지, 받기 눌러야지").
 * 들어올 때 쉬는 동안 번 코인을 크게 보여 주고 [받기]를 누르면 코인에 더해짐.
 * 서버는 접속(load) 때 이미 정산해 둠 → 이 창은 받기 전까지 화면 코인에서 그만큼 빼 두었다가 받기에 올려 줌 (표시만, 서버 호출 없음).
 * X나 바깥을 눌러 닫아도 받은 것으로 침 (코인이 사라지지 않게).
 */
export class IdlePanel {
  private readonly modal: Modal;
  private readonly amount: HTMLElement;
  private readonly away: HTMLElement;
  private claimed = true;
  onClaim: (() => void) | null = null;

  constructor(parent: HTMLElement) {
    this.modal = new Modal(parent, t('idle.title'));
    this.modal.body.parentElement?.classList.add('idle-panel');
    this.away = el('div', 'idle-away');
    const row = el('div', 'idle-amount');
    this.amount = el('span', 'outline');
    row.append(icon('coin'), this.amount);
    const go = button(t('idle.claim'), () => this.modal.close(), 'btn idle-go');
    this.modal.body.append(this.away, row, go);
    this.modal.onClose = () => this.claim();
  }

  /** gained = 코인, awayMs = 쉰 시간 (상한 걸린 값) */
  open(gained: number, awayMs: number): void {
    this.claimed = false;
    this.amount.textContent = `+${formatNum(gained)}`;
    const min = Math.max(1, Math.round(awayMs / 60_000));
    const time = min >= 60 ? t('idle.hm', { h: Math.floor(min / 60), m: min % 60 }) : t('idle.m', { m: min });
    this.away.textContent = t('idle.away', { time });
    this.modal.open();
  }

  private claim(): void {
    if (this.claimed) return;
    this.claimed = true;
    this.onClaim?.();
  }
}
