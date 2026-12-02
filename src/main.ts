// 맨 먼저: localStorage가 막힌 iframe에서도 SDK·저장 코드가 죽지 않게 (지우지 말 것)
import './storageFallback';
import './style.css';
import './ui/ui.css';
import './ui/skin.css';
import './ui/hunt.css';
import { GameApp } from './game/GameApp';
import { applyLang } from './i18n/i18n';
import { loadUiPack } from './ui/uiPack';

async function boot(): Promise<void> {
  const canvas = document.getElementById('view') as HTMLCanvasElement;
  const ui = document.getElementById('ui') as HTMLElement;
  await Promise.all([applyLang(), loadUiPack()]);
  const app = new GameApp(canvas, ui);
  await app.start();
  (window as unknown as { __app: GameApp }).__app = app;
}

void boot();
