import { lang, setLang, t } from '../i18n/i18n';
import { checkNickname } from '../net/shared/nickFilter.ts';
import type { GameApp } from '../game/GameApp';
import { button, el } from './dom';
import { Modal } from './Modal';

/**
 * 설정 (톱니): 닉네임 바꾸기 + 언어. 닉네임은 처음 접속 때 서버가 "사냥꾼1234"처럼 자동으로 정해 줌.
 * 클라이언트 검사는 편의, 최종 검사는 서버 (nickSet).
 */
export class SettingsPanel {
  private readonly modal: Modal;
  private readonly app: GameApp;
  private readonly cur: HTMLElement;
  private readonly input: HTMLInputElement;
  private readonly err: HTMLElement;
  private readonly nickSec: HTMLElement;
  private readonly musRow: HTMLElement;
  /** main이 넣어 줌 */
  bgm: { enabled: boolean; setEnabled(v: boolean): void } | null = null;

  private renderMusic(): void {
    const on = this.bgm?.enabled ?? false;
    this.musRow.replaceChildren(
      button(t('set.on'), () => { this.bgm?.setEnabled(true); this.renderMusic(); }, `btn ${on ? 'blue' : 'gray'} set-lang`),
      button(t('set.off'), () => { this.bgm?.setEnabled(false); this.renderMusic(); }, `btn ${on ? 'gray' : 'blue'} set-lang`),
    );
  }

  constructor(app: GameApp) {
    this.app = app;
    this.modal = new Modal(app.ui, t('set.title'));

    // 닉네임
    this.nickSec = el('div', 'set-sec');
    this.cur = el('div', 'set-cur outline');
    this.input = el('input', 'nick-input ui-on');
    this.input.maxLength = 12;
    this.input.placeholder = t('nick.desc');
    this.err = el('div', 'mdl-desc nick-err');
    const change = button(t('set.change'), () => void this.submit(), 'btn green');
    this.input.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') void this.submit(); });
    this.input.addEventListener('keyup', (e) => e.stopPropagation());
    const row = el('div', 'set-row');
    row.append(this.input, change);
    this.nickSec.append(el('div', 'set-label outline', t('set.nick')), this.cur, row, this.err);

    // 언어 (누르면 바꿔 새로고침)
    const langSec = el('div', 'set-sec');
    const langRow = el('div', 'set-row');
    for (const [id, label] of [['ko', '한국어'], ['en', 'English']] as const) {
      const b = button(label, () => { if (id !== lang) setLang(id); }, `btn ${id === lang ? 'blue' : 'gray'} set-lang`);
      langRow.append(b);
    }
    langSec.append(el('div', 'set-label outline', t('set.lang')), langRow);

    // 배경음악 켜기/끄기
    const musSec = el('div', 'set-sec');
    this.musRow = el('div', 'set-row');
    musSec.append(el('div', 'set-label outline', t('set.music')), this.musRow);
    const box = el('div', 'set-box');
    box.append(this.nickSec, langSec, musSec);
    this.modal.body.append(box);
  }

  open(): void {
    this.renderMusic();
    this.err.textContent = '';
    this.input.value = '';
    const server = this.app.api.mode === 'server';
    this.nickSec.hidden = !server;
    this.cur.textContent = '…';
    this.modal.open();
    if (server) {
      this.app.api.nickGet().then((r) => { this.cur.textContent = r.nick ?? '—'; }).catch(() => { this.cur.textContent = '—'; });
    }
  }

  private async submit(): Promise<void> {
    const c = checkNickname(this.input.value);
    if (!c.ok) { this.err.textContent = t('nick.bad'); return; }
    try {
      const r = await this.app.api.nickSet(c.value);
      if (r.ok) {
        this.cur.textContent = r.nick ?? c.value;
        this.input.value = '';
        this.err.textContent = '';
        this.app.hud.toast(t('set.saved'));
        return;
      }
      this.err.textContent = r.reason === 'taken' ? t('nick.taken') : r.reason === 'rate' ? t('nick.rate') : t('nick.bad');
    } catch { this.err.textContent = t('range.busy'); }
  }
}
