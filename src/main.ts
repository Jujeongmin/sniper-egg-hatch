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
import { applyLang, lang, setLang, t } from './i18n/i18n';
import { DexPanel } from './ui/DexPanel';
import { GunShop } from './ui/GunShop';
import { button } from './ui/dom';
import { PendingPanel } from './ui/PendingPanel';
import { PenPanel } from './ui/PenPanel';
import { loadUiPack } from './ui/uiPack';

async function boot(): Promise<void> {
  const canvas = document.getElementById('view') as HTMLCanvasElement;
  const ui = document.getElementById('ui') as HTMLElement;
  await Promise.all([applyLang(), loadUiPack()]);
  document.title = t('game.title');
  const app = new GameApp(canvas, ui);
  await app.start();
  const range = new RangeScene(app);
  app.stage.onFrame((dt) => range.update(dt));
  const pen = new PenView(app);
  app.stage.onFrame((dt) => pen.update(dt));
  app.tapHandler = () => pen.handleTap();
  const shop = new GunShop(app);
  const penPanel = new PenPanel(app);
  const pending = new PendingPanel(app);
  app.hud.onShop = () => shop.open();
  app.onShopReach = () => shop.open();
  app.hud.onPen = () => penPanel.open();
  const dex = new DexPanel(app);
  app.hud.onDex = () => dex.open();
  app.hud.root.append(button(t('lang.toggle'), () => setLang(lang === 'ko' ? 'en' : 'ko'), 'btn small h-lang ui-on'));
  app.onGate = () => { if (!pending.openIfPending()) void range.enter(); };
  pending.openIfPending();
  const reveal = new Reveal(app);
  range.onCatch = async (r, hit, from) => {
    range.hideUi();
    await reveal.play(r, hit, from);
    if (app.state.pending) { await range.exit(); pending.openIfPending(); return; }
    range.resume();
  };
  const w = window as unknown as Record<string, unknown>;
  w.__app = app;
  w.__range = range;
}

boot().catch((e) => console.error('[boot]', e));
