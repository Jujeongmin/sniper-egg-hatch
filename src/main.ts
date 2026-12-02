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
import { RankBoards } from './game/RankBoards';
import { SettingsPanel } from './ui/SettingsPanel';
import { AdShop } from './ui/AdShop';
import { SellPanel } from './ui/SellPanel';
import { applyLang, t } from './i18n/i18n';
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
  app.onCarryDone = (i, x, z) => pen.dropSlot(i, x, z);
  app.stage.onFrame((dt) => pen.update(dt));
  new RankBoards(app);
  const badge = new PlotBadge(app);
  app.stage.onFrame(() => badge.update());
  app.tapHandler = (tap) => pen.handleTap(tap);
  const shop = new GunShop(app);
  const penPanel = new PenPanel(app);
  const pending = new PendingPanel(app);
  // HUD 상점 = 광고 보상 상점 (참고작 유료 상점 대신). 총 상점은 월드 가판대
  const adShop = new AdShop(app);
  app.hud.onShop = () => adShop.open();
  app.onShopReach = () => shop.open();
  const sellPanel = new SellPanel(app);
  app.onSellReach = () => sellPanel.open();
  app.hud.onPen = () => penPanel.open();
  const dex = new DexPanel(app);
  app.hud.onDex = () => dex.open();
  // 설정(톱니): 닉네임 바꾸기 + 언어
  const settings = new SettingsPanel(app);
  const gear = button('', () => settings.open(), 'h-gear ui-on');
  gear.append(icon('gear'), el('span', 'outline', t('set.title')));
  app.hud.root.append(gear);
  app.onGate = () => { if (!pending.openIfPending()) void range.enter(); };
  pending.openIfPending();
  const reveal = new Reveal(app);
  range.onCatch = async (r, hit, from) => {
    range.hideUi();
    await reveal.play(r, hit, from, () => range.markHit(hit.fid));
    // 참고작: 잡으면 사격이 끝나고, 잡은 동물을 안고 기지로 돌아와 내 울타리에 직접 넣음
    await range.exit();
    if (app.state.pending) { pending.openIfPending(); return; }
    const idx = app.state.pen.length - 1;
    pen.hideSlot(idx);
    app.startCarry(r.slot, idx);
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
