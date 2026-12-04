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
import { QuestPanel } from './ui/QuestPanel';
import { WorldClock } from './game/WorldClock';
import { FreeChest } from './game/FreeChest';
import { Tutorial } from './game/Tutorial';
import { Bgm } from './game/Bgm';
import { applyLang, t } from './i18n/i18n';
import { DexPanel } from './ui/DexPanel';
import { RebirthPanel } from './ui/RebirthPanel';
import { GunShop } from './ui/GunShop';
import { button, el } from './ui/dom';
import { icon } from './ui/icons';
import { PendingPanel } from './ui/PendingPanel';
import { PenPanel } from './ui/PenPanel';
import { loadUiPack } from './ui/uiPack';
import { checkUpdateNow, startUpdateCheck } from './ui/UpdateNotice';
import { gunIcons } from './ui/gunIcons';
import { formatNum } from './sim/format.ts';
import { GUNS } from './sim/content.ts';
import { newHunter, slotIncome } from './sim/econ.ts';
import { loadCharacter } from './assets/loadAssets';
import { HuntAvatar } from './player/HuntAvatar';
import { makeGun } from './models/brickModel';
import { KEEPER_STEP } from './game/ShopStall';
import { BASE_LAYOUT } from './game/layout';
import * as THREE from 'three';

async function boot(): Promise<void> {
  const canvas = document.getElementById('view') as HTMLCanvasElement;
  const ui = document.getElementById('ui') as HTMLElement;
  await Promise.all([applyLang(), loadUiPack()]);
  document.title = t('game.title');
  // 새 버전 배포되면 접속 중인 유저에게 [재접속] 창 (저장은 행동마다 서버에 되므로 따로 할 것 없음)
  startUpdateCheck(ui, () => undefined);
  const app = new GameApp(canvas, ui);
  try {
    await app.start();
  } catch (e) {
    if (e instanceof Error && e.message === 'offline') { showOffline(ui); return; }
    throw e;
  }
  // 배포하면 게임 서버가 다시 시작돼 접속이 끊김 → 그때 바로 새 버전 확인
  app.api.net?.listeners.add({ onDisconnect: () => checkUpdateNow(), onRoomDisconnect: () => checkUpdateNow() });
  const range = new RangeScene(app);
  app.stage.onFrame((dt) => range.update(dt));
  const pen = new PenView(app);
  app.onCarryDone = (i, x, z) => pen.dropSlot(i, x, z);
  app.onCarryIndex = (i) => pen.hideSlot(i);
  app.stage.onFrame((dt) => pen.update(dt));
  // 울타리·이웃 동물이 add한 뒤에 그림 (등록 순서 = 실행 순서)
  app.stage.onFrame((dt) => app.rarityFx.update(dt, app.place === 'base'));
  new RankBoards(app);
  const badge = new PlotBadge(app);
  app.stage.onFrame(() => badge.update());
  app.tapHandler = (tap) => pen.handleTap(tap);
  app.pickPenAnimal = (tap) => pen.pickAnimal(tap);
  // 울타리가 꽉 찼을 때 안고 있는 동물 ↔ 누른 울타리 동물 (사용자 2026-12-04 "누른 그 동물과 맞바꿈", 더 좋은 동물이어도 바꿈)
  let swapping = false;
  app.onCarrySwap = async (bag, penIdx) => {
    if (swapping) return;
    swapping = true;
    try {
      const out = app.state.pen[penIdx];
      const r = await app.api.swapBag(bag, penIdx);
      if (r.ok && out) { app.swapCarried(out); app.hud.toast(t('carry.swapped')); }
      app.setState(r.state);
    } catch {
      app.hud.toast(t('range.busy'));
    } finally {
      swapping = false;
    }
  };
  const shop = new GunShop(app);
  const penPanel = new PenPanel(app);
  const pending = new PendingPanel(app);
  // HUD 상점 = 광고 보상 상점 (참고작 유료 상점 대신). 총 상점은 월드 가판대
  const adShop = new AdShop(app);
  app.hud.onShop = () => adShop.open();
  app.onShopReach = () => shop.open();
  // 원작 "NEW GUN UNLOCKED!": 다음 총을 살 돈이 모이면 토스트, 버튼을 누르면 총 상점 창 (사용자 2026-12-03)
  const gunToasted = new Set<number>();
  let gunCheckT = 0;
  app.stage.onFrame((dt) => {
    gunCheckT -= dt;
    if (gunCheckT > 0 || app.place !== 'base') return;
    gunCheckT = 0.5;
    const i = Math.max(...app.state.gunsOwned) + 1;
    const g = GUNS[i];
    if (!g || gunToasted.has(i) || app.displayCoins < g.price) return;
    gunToasted.add(i);
    // 글 제목 없이: 실제 총 그림 + 이름·가격 + 사기 (사용자 2026-12-03)
    app.hud.notify({ top: true, img: gunIcons(app.kit)[i], title: '', body: `${t(`gun.${g.id}`)}  ${formatNum(g.price)}`, action: t('shop.buyNow'), onAction: () => shop.open(i), ms: 7000 });
  });
  const sellPanel = new SellPanel(app);
  app.onSellReach = () => sellPanel.open();
  app.onSellLeave = () => sellPanel.close();
  app.onShopLeave = () => shop.close();
  const quests = new QuestPanel(app);
  // 현상금 사냥꾼 (참고작): 가까이 가면 [E] 대화 표시, E(모바일은 표시를 탭)로 퀘스트 창, 멀어지면 닫힘
  const qPrompt = button('', () => { qPrompt.hidden = true; quests.open(); }, 'npc-prompt ui-on');
  qPrompt.append(el('b', 'key', 'E'), el('span', '', t('quest.talk')));
  qPrompt.hidden = true;
  app.hud.root.append(qPrompt);
  app.onQuestReach = () => { qPrompt.hidden = false; };
  app.onQuestLeave = () => { qPrompt.hidden = true; quests.close(); };
  window.addEventListener('keydown', (e) => {
    if (e.code === 'KeyE' && !qPrompt.hidden && !app.carry && app.place === 'base') { qPrompt.hidden = true; quests.open(); }
  });
  // 가판대 주인: 데이즈팝 캐릭터 (총 상점 = 빨강, 팔기 = 노랑), 카운터 뒤에서 가만히 숨쉬기
  void spawnKeepers(app);
  // HUD 상점 버튼 그림 = 게임에 있는 총 (번개 총)
  app.hud.setShopImage(gunIcons(app.kit)[7] ?? '');
  // 아래 가운데 핫바: 든 총 그림
  app.hud.setHotbarGun(gunIcons(app.kit)[app.state.gun] ?? '');
  app.onState((s) => app.hud.setHotbarGun(gunIcons(app.kit)[s.gun] ?? ''));
  app.hud.onPen = () => penPanel.open();
  const dex = new DexPanel(app);
  app.hud.onDex = () => dex.open();
  const rebirthPanel = new RebirthPanel(app);
  app.hud.onRebirth = () => rebirthPanel.open();
  // 설정(톱니): 닉네임 바꾸기 + 언어
  const settings = new SettingsPanel(app);
  // 배경음악 (PixelLab으로 만든 곡, 스트리밍)
  // 반복 구간: 47.83초 ~ 118.57초 (PixelLab 이음매 없는 반복 지점), 앞은 한 번만 나오는 시작부
  settings.bgm = new Bgm(`${import.meta.env.BASE_URL}audio/bgm_hub_v1.mp3`, 47.833, 118.573);
  const gear = button('', () => settings.open(), 'h-gear ui-on');
  gear.append(icon('gear'), el('span', 'outline', t('set.title')));
  app.hud.root.append(gear);
  let outdatedShown = false;
  window.addEventListener('server-outdated', () => { if (!outdatedShown) { outdatedShown = true; app.hud.notify({ top: true, icon: 'gear', title: t('net.outdatedTitle'), body: t('net.outdated'), ms: 6000 }); } });
  // 낮·밤 (참고작): 밤에는 사격장이 닫힘, 낮이 되면 다시 열리고 동물이 새로 나옴
  const clock = new WorldClock(app);
  new FreeChest(app);
  new Tutorial(app);
  // 첫 포획 전 유저는 밤에도 열림 (newHunter): 처음 들어왔는데 밤이라 아무것도 못 하던 것
  const gateShut = (): boolean => clock.phase.night && !newHunter(app.state);
  clock.onNight = () => {
    if (newHunter(app.state)) return;
    app.base.setGateClosed(true);
    if (app.place === 'range') void range.exit();
    app.hud.showBanner(t('world.closed'), 2600);
  };
  clock.onDay = () => { app.base.setGateClosed(false); app.hud.showBanner(t('world.open'), 2600); };
  app.base.setGateClosed(gateShut(), true);
  // 닫힌 문 표지에 남은 밤 시간
  app.stage.onFrame(() => { if (app.base.gateClosed) app.base.setGateTimer(Math.ceil(clock.phase.msLeft / 1000)); });
  // 밤에 첫 동물을 잡으면 그때 문이 닫힘
  app.onState(() => { if (app.place === 'base' && gateShut() !== app.base.gateClosed) app.base.setGateClosed(gateShut()); });
  app.onGate = () => {
    if (gateShut()) { app.hud.toast(t('world.nightGate')); return; }
    if (!pending.openIfPending()) void range.enter();
  };
  pending.openIfPending();
  const reveal = new Reveal(app);
  range.onCatch = async (r, hit, from) => {
    range.hideUi();
    if (typeof r.luckyLeft === 'number') app.hud.setLucky(r.luckyLeft);
    try {
      await reveal.play(r, hit, from, () => range.markHit(hit.fid), (m) => { if (m === 'target') range.showOnlyTarget(); else range.setFieldVisible(m === 'all'); });
    } finally {
      // 연출이 중간에 끊겨도 잡은 자리는 비움 (보이는데 안 잡히는 동물이 남지 않게)
      range.markHit(hit.fid);
    }
    // 참고작 영상: 잡으면 사격이 끝나고 내 울타리 앞으로 돌아옴
    await range.exit();
    if (app.state.pending) { pending.openIfPending(); return; }
    // 울타리가 꽉 차서 가방으로 갔으면: 안고 다니며 하단 2번 칸에 '팔기' 표시 (사용자 2026-12-04 "아 팔아야하는구나 생각하게끔")
    const bp = app.state.backpack ?? [];
    const lastBag = bp[bp.length - 1];
    if (app.state.pen.length >= app.state.penCap && lastBag && lastBag.animal === r.slot.animal && lastBag.size === r.slot.size && lastBag.mutation === r.slot.mutation) {
      app.arriveAtPen();
      app.startBagCarry(r.slot, bp.length - 1);
      app.hud.notify({ top: true, icon: 'heart', title: t(`animal.${r.slot.animal}`), body: t('pen.toBag'), ms: 3000 });
      return;
    }
    const idx = app.state.pen.length - 1;
    // 참고작: 울타리 앞에서 잡은 동물을 안고 있고, 바닥 원(흰 = 놓을 수 있음, 빨강 = 못 놓음)을 보고 탭해서 놓음
    app.arriveAtPen();
    pen.hideSlot(idx);
    app.startCarry(r.slot, idx);
    app.hud.notify({ top: true, icon: 'heart', title: t(`animal.${r.slot.animal}`), body: t('reveal.income', { n: formatNum(slotIncome(r.slot, app.state.fenceTier)) }), ms: 3000 });
  };
  range.onPending = async () => { await range.exit(); pending.openIfPending(); };
  if (import.meta.env.DEV) {
    const w = window as unknown as Record<string, unknown>;
    w.__app = app;
    w.__range = range;
    w.__reveal = reveal;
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

/** 가판대 주인 둘: 카운터 뒤(가판대 안쪽 0.3m), 길 쪽을 봄. 게임 내내 있음 (해제 없음) */
async function spawnKeepers(app: GameApp): Promise<void> {
  const spots = [
    { char: 'red' as const, x: BASE_LAYOUT.shop.x + 3.3 + 0.4, z: BASE_LAYOUT.shop.z, yaw: -Math.PI / 2, y: KEEPER_STEP },
    { char: 'yellow' as const, x: BASE_LAYOUT.sell.x - 3.3 - 0.4, z: BASE_LAYOUT.sell.z, yaw: Math.PI / 2, y: KEEPER_STEP },
    // 현상금 사냥꾼: 벽 앞에서 광장 쪽을 봄 + 머리 위 이름
    { char: 'black' as const, x: BASE_LAYOUT.quest.x - 1.2, z: BASE_LAYOUT.quest.z, yaw: Math.PI / 2, label: true },
  ];
  for (const sp of spots) {
    try {
      const model = await loadCharacter(sp.char);
      const av = new HuntAvatar(model, sp.char, makeGun('cork_popper', app.kit));
      av.setGunVisible(false);
      app.base.root.add(av.root);
      const pos = new THREE.Vector3(sp.x, 'y' in sp ? sp.y : 0, sp.z);
      const still = new THREE.Vector3();
      app.stage.onFrame((dt) => {
        // 사격장·포획 연출 중엔 숨김: 사격장 바로 위가 기지라 주사위 장면 카메라에 NPC가 크게 걸렸음
        av.root.visible = app.place !== 'range' && app.place !== 'reveal';
        if (app.place === 'base') av.update(dt, pos, sp.yaw, still);
      });
      if ('label' in sp) addNpcLabel(app, pos);
    } catch { /* 주인 없이 */ }
  }
}

/** NPC 머리 위 이름 (참고작: 노란 "현상금 사냥꾼" + 흰 "일일 퀘스트") */
function addNpcLabel(app: GameApp, pos: THREE.Vector3): void {
  const tag = el('div', 'npc-tag');
  tag.append(el('div', 'npc-name outline', t('quest.npc')), el('div', 'npc-sub outline', t('quest.title')));
  app.ui.prepend(tag);
  const v = new THREE.Vector3();
  app.stage.onFrame(() => {
    const on = app.place === 'base';
    v.set(pos.x, 1.55, pos.z).project(app.stage.camera);
    tag.hidden = !on || v.z >= 1;
    if (!tag.hidden) tag.style.transform = `translate(${(v.x * 0.5 + 0.5) * innerWidth}px, ${(-v.y * 0.5 + 0.5) * innerHeight}px) translate(-50%, -100%)`;
  });
}
