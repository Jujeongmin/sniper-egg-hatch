// 맨 먼저: localStorage가 막힌 iframe에서도 SDK·저장 코드가 죽지 않게 (지우지 말 것)
import './storageFallback';
import './style.css';
import './ui/ui.css';
import './ui/skin.css';
import './ui/hunt.css';
import { GameApp } from './game/GameApp';
import { RangeScene } from './game/RangeScene';
import { Reveal } from './game/Reveal';
import { PenView } from './game/PenView';
import { PlotBadge } from './game/PlotBadge';
import { applyLang, lang, setLang, t } from './i18n/i18n';
import { DexPanel } from './ui/DexPanel';
import { GunShop } from './ui/GunShop';
import { button, el } from './ui/dom';
import { icon } from './ui/icons';
import { PendingPanel } from './ui/PendingPanel';
import { PenPanel } from './ui/PenPanel';
import { loadUiPack } from './ui/uiPack';

async function boot(): Promise<void> {
  const canvas = document.getElementById('view') as HTMLCanvasElement;
  const ui = document.getElementById('ui') as HTMLElement;
  await Promise.all([applyLang(), loadUiPack()]);
  document.title = t('game.title');
  const app = new GameApp(canvas, ui);
  try {
    await app.start();
  } catch (e) {
    if (e instanceof Error && e.message === 'offline') { showOffline(ui); return; }
    throw e;
  }
  const range = new RangeScene(app);
  app.stage.onFrame((dt) => range.update(dt));
  const pen = new PenView(app);
  app.stage.onFrame((dt) => pen.update(dt));
  const badge = new PlotBadge(app);
  app.stage.onFrame(() => badge.update());
  app.tapHandler = (tap) => pen.handleTap(tap);
  const shop = new GunShop(app);
  const penPanel = new PenPanel(app);
  const pending = new PendingPanel(app);
  app.hud.onShop = () => shop.open();
  app.onShopReach = () => shop.open();
  app.hud.onPen = () => penPanel.open();
  const dex = new DexPanel(app);
  app.hud.onDex = () => dex.open();
  // 설정(톱니): 지금은 언어 전환 하나 (누르면 언어 바꿔 새로고침)
  const gear = button('', () => setLang(lang === 'ko' ? 'en' : 'ko'), 'h-gear ui-on');
  gear.append(icon('gear'), el('span', 'outline', t('lang.toggle')));
  app.hud.root.append(gear);
  app.onGate = () => { if (!pending.openIfPending()) void range.enter(); };
  pending.openIfPending();
  const reveal = new Reveal(app);
  range.onCatch = async (r, hit, from) => {
    range.hideUi();
    await reveal.play(r, hit, from);
    if (app.state.pending) { await range.exit(); pending.openIfPending(); return; }
    range.resume();
  };
  range.onPending = async () => { await range.exit(); pending.openIfPending(); };
  if (import.meta.env.DEV) {
    const w = window as unknown as Record<string, unknown>;
    w.__app = app;
    w.__range = range;
  }
}

/** 서버 연결 실패 (배포판): 다시 연결 버튼 */
function showOffline(ui: HTMLElement): void {
  const back = document.createElement('div');
  back.className = 'mdl-back ui-on';
  const box = document.createElement('div');
  box.className = 'mdl';
  box.style.padding = '3vh';
  box.style.alignItems = 'center';
  box.style.gap = '2vh';
  box.append(Object.assign(document.createElement('div'), { className: 'mdl-desc', textContent: t('net.offline') }), button(t('net.retry'), () => location.reload(), 'btn big ui-on'));
  back.append(box);
  ui.append(back);
}

boot().catch((e) => console.error('[boot]', e));
