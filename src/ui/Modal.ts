import { el } from './dom';

/** 가운데 창 (초록 머리띠 + X). body에 내용을 채움 */
export class Modal {
  readonly body: HTMLDivElement;
  private readonly back: HTMLDivElement;
  onClose: (() => void) | null = null;

  constructor(parent: HTMLElement, title: string) {
    this.back = el('div', 'mdl-back ui-on');
    const box = el('div', 'mdl');
    const head = el('div', 'mdl-head');
    const x = el('button', 'mdl-x ui-on', '✕');
    x.type = 'button';
    x.addEventListener('pointerup', (e) => { e.preventDefault(); this.close(); });
    head.append(el('div', 'mdl-title outline', title), x);
    this.body = el('div', 'mdl-body');
    box.append(head, this.body);
    this.back.append(box);
    this.back.addEventListener('pointerup', (e) => { if (e.target === this.back) this.close(); });
    this.back.hidden = true;
    parent.append(this.back);
  }

  get isOpen(): boolean {
    return !this.back.hidden;
  }

  open(): void {
    if (document.pointerLockElement) document.exitPointerLock?.();
    this.back.hidden = false;
  }

  close(): void {
    if (this.back.hidden) return;
    this.back.hidden = true;
    this.onClose?.();
  }
}
