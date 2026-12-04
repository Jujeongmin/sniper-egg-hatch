import { lang, setLang, t } from '../i18n/i18n';
import { checkNickname } from '../net/shared/nickFilter.ts';
import type { GameApp } from '../game/GameApp';
import { getVolume, setVolume, type AudioChannel } from '../game/audioPrefs';
import { button, el } from './dom';
import { Modal } from './Modal';

/**
 * 설정 (톱니): 닉네임 바꾸기 + 언어 + 배경음·효과음 크기. 닉네임은 처음 접속 때 서버가 "사냥꾼1234"처럼 자동으로 정해 줌.
 * 클라이언트 검사는 편의, 최종 검사는 서버 (nickSet).
 */
export class SettingsPanel {
  private readonly modal: Modal;
  private readonly app: GameApp;
  private readonly cur: HTMLElement;
  private readonly input: HTMLInputElement;
  private readonly err: HTMLElement;
  private readonly nickSec: HTMLElement;
  private readonly sliders: Array<() => void> = [];

  /** 소리 크기 슬라이더 한 줄: 이름 + 0~100 막대 + 숫자. 움직이는 동안 바로 적용·저장 */
  private volumeRow(ch: AudioChannel, label: string): HTMLElement {
    const row = el('div', 'set-vol');
    const input = el('input', 'set-range ui-on');
    input.type = 'range';
    input.min = '0';
    input.max = '100';
    input.step = '1';
    const num = el('span', 'set-vol-num outline');
    const show = (): void => {
      const v = Math.round(getVolume(ch) * 100);
      input.value = String(v);
      num.textContent = String(v);
      input.style.setProperty('--fill', `${v}%`);
    };
    input.addEventListener('input', () => { setVolume(ch, Number(input.value) / 100); show(); });
    // 게임 키 입력(방향키 등)으로 새지 않게
    input.addEventListener('keydown', (e) => e.stopPropagation());
    input.addEventListener('keyup', (e) => e.stopPropagation());
    this.sliders.push(show);
    row.append(el('div', 'set-vol-label outline', label), input, num);
    return row;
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

    // 소리: 배경음 / 효과음 크기 (이 기기에 저장)
    const musSec = el('div', 'set-sec');
    musSec.append(el('div', 'set-label outline', t('set.sound')), this.volumeRow('bgm', t('set.music')), this.volumeRow('sfx', t('set.sfx')));
    const box = el('div', 'set-box');
    box.append(this.nickSec, langSec, musSec);
    this.modal.body.append(box);
  }

  open(): void {
    for (const f of this.sliders) f();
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
