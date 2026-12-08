import * as THREE from 'three';
import { FollowCamera } from '../camera/FollowCamera';
import { asCharacterId, type CharacterId } from '../config/characters';
import { Controls, type Tap } from '../core/Controls';
import { Stage3D } from '../core/Stage3D';
import { loadCharacter } from '../assets/loadAssets';
import { t } from '../i18n/i18n';
import { portraitImg } from '../ui/PenPanel';
import { AnimalCrowd, hasGunModel, makeGun, bodyScale, type AnimalHandle } from '../models/brickModel';
import { Api } from '../net/Api';
import { HuntAvatar } from '../player/HuntAvatar';
import { GUNS, ZONES } from '../sim/content.ts';
import { incomePerSec, maxZoneFor, OFFLINE_RATE, shotGain, TRAIN_MAX_CPS } from '../sim/econ.ts';
import { formatNum, formatPct } from '../sim/format.ts';
import type { GameState, PenSlot } from '../sim/state.ts';
import { FloatText } from '../ui/FloatText';
import { Hud } from '../ui/Hud';
import { IdlePanel } from '../ui/IdlePanel';
import { loadBricks, type BrickName, type KitModel } from '../world/kit';
import { BaseScene } from './BaseScene';
import { CameraDirector } from './CameraDirector';
import { HubPeers } from './HubPeers';
import { GhostBases } from './GhostBases';
import { RarityFx } from './RarityFx';
import { placeCarried } from './carryPose';
import { HubClient } from '../net/HubClient';
import { encodePen, type HubInfo } from '../net/shared/hub.ts';
import { safeDisplayNick } from '../net/shared/nickFilter.ts';
import { ShotFx, TRACER_STYLE } from './ShotFx';
import { ImpactBurst } from './ImpactBurst';
import { PROJECTILE_COLORS } from './projectiles';
import { RARITY_ORDER } from '../sim/content.ts';
import { BASE_LAYOUT as L, BASE_LAYOUT as BASE_LAYOUT_REF, HUB, setMyPlot } from './layout';
import { sfx } from './Sfx';
import { Modal } from '../ui/Modal';

const WALK_SPEED = 7;
export const BASE_CAMERA_FAR = 1000;
/** 기지 카메라 기본: 조금 눕혀서 입구 너머 사냥터가 보이게 */
const BASE_PITCH = -0.22;
const BASE_LOOKUP = 1.6;
const TRAIN_FLUSH_MS = 1000;
/** 훈련 자동 사격 간격 (서버 상한 12발/초보다 넉넉히 낮게) */
const AUTO_TRAIN_MS = 330;
const _move = new THREE.Vector3();
const _look = { x: 0, y: 0 };
const _v = new THREE.Vector3();
const _tossAim = new THREE.Vector3();
const _muzzle = new THREE.Vector3();
const _hit = new THREE.Vector3();

export type Place = 'base' | 'range' | 'reveal' | 'transition';

/** 게임 전체: 무대, 입력, 플레이어, 서버 상태, 기지. 사격장·연출·창은 place와 훅으로 붙음 */
export class GameApp {
  readonly stage: Stage3D;
  readonly controls: Controls;
  readonly cam: FollowCamera;
  readonly ui: HTMLElement;
  readonly api = new Api();
  director!: CameraDirector;
  hub: HubClient | null = null;
  peers: HubPeers | null = null;
  ghosts: GhostBases | null = null;
  /** 초당 수익 랭킹 1등 닉네임 (칭호 '수익왕', 랭킹판이 1분마다 갱신) */
  topEarner = '';
  fx!: ShotFx;
  /** 훈련 과녁에 맞는 자리 작은 폭발 (총 등급마다 다름, 하나를 재사용) */
  private trainBurst!: ImpactBurst;
  private trainBurstAt = 0;
  private readonly trainColor = new THREE.Color();
  /** 훈련 자리로 걸어가는 중 (도착하면 앉음) */
  private walkTo: THREE.Vector3 | null = null;
  kit!: Record<BrickName, KitModel>;
  avatar!: HuntAvatar;
  base!: BaseScene;
  hud!: Hud;
  floats!: FloatText;
  /** 기지 울타리 동물 등 (사격장은 자기 무리를 따로 가짐) */
  baseCrowd!: AnimalCrowd;
  /** 좋은 동물 오라·반짝이 (울타리 동물이 매 프레임 add) */
  readonly rarityFx = new RarityFx();
  state!: GameState;
  /** state를 받은 내 시각 (코인 표시 보간) */
  private stateAt = 0;
  place: Place = 'base';
  readonly pos = new THREE.Vector3(L.spawn.x, 0, L.spawn.z);
  readonly velocity = new THREE.Vector3();
  /** 0 = +z (사냥터 입구 쪽) */
  yaw = 0;
  /** 사격 반동 (연출에서도 씀) */
  kick = 0;
  /** 아직 서버에 안 보낸 훈련 클릭 / 보내는 중인 클릭 */
  private pendingClicks = 0;
  /** 훈련 x2가 끝나는 시각 (서버가 준 값, 내 시계 기준으로 변환) */
  boostUntil = 0;
  private boostBtn: HTMLButtonElement | null = null;
  /** x2 버튼이 다음에 뜰 수 있는 시각 */
  private boostNextAt = performance.now() + 6000;
  /** 지금 떠 있는 x2 버튼이 사라지는 시각 (안 누르면 없어지고 나중에 다시 뜸) */
  private boostShowUntil = 0;
  private trainReadyAt = 0;
  private inflightClicks = 0;
  private lastTrainShot = 0;
  private flushTimer = 0;
  private heldGun = -1;
  private lastZoneShown = 1;
  private readonly listeners: Array<(s: GameState) => void> = [];
  /** 장소 훅: 문에 닿음, 상점에 닿음, 울타리 클릭 */
  onGate: (() => void) | null = null;
  onShopReach: (() => void) | null = null;
  /** 기지에서 탭을 먼저 받는 쪽 (표지판 구매 등). 처리했으면 true */
  tapHandler: ((tap: Tap) => boolean) | null = null;
  private wasNear = { gate: false, shop: false, sell: false, quest: false };
  onSellReach: (() => void) | null = null;
  /** 발판에서 내려오면 (창 닫기) */
  onShopLeave: (() => void) | null = null;
  onSellLeave: (() => void) | null = null;
  onQuestReach: (() => void) | null = null;
  onQuestLeave: (() => void) | null = null;

  constructor(canvas: HTMLCanvasElement, ui: HTMLElement) {
    this.stage = new Stage3D(canvas);
    this.controls = new Controls(canvas, ui);
    this.cam = new FollowCamera(this.stage.camera);
    this.ui = ui;
  }

  async start(): Promise<void> {
    await this.api.init();
    const loaded = await this.api.load();
    this.state = loaded.state;
    this.stateAt = performance.now();
    const char: CharacterId = asCharacterId(this.state.char) ?? 'blue';
    // 멀티 허브: 서버 모드면 먼저 자리를 받아 내 자리 배치를 정함 (씬을 만들기 전, 최대 4초. 못 받으면 0번 자리로 시작하고 뒤에서 다시)
    if (this.api.mode === 'server') {
      this.hub = new HubClient(this.api.net, this.hubInfo(), {
        onJoin: (p) => { this.ghosts?.release(p.seat); this.peers?.join(p); },
        onChange: (p) => { this.ghosts?.release(p.seat); this.peers?.change(p); },
        onLeave: (a) => { this.peers?.leave(a); this.ghosts?.fill(); },
        onBrag: (nick, b, mine) => this.showBrag(nick, b, mine),
        onSeat: (seat) => { if (this.base && seat !== BASE_LAYOUT_REF.myPlot) location.reload(); },
      });
      await Promise.race([this.hub.start(), new Promise((r) => setTimeout(r, 4000))]);
      if (this.hub.seat >= 0) setMyPlot(this.hub.seat);
      this.pos.set(BASE_LAYOUT_REF.spawn.x, 0, BASE_LAYOUT_REF.spawn.z);
    }
    const [kit, charModel] = await Promise.all([loadBricks(), loadCharacter(char)]);
    this.kit = kit;
    this.base = new BaseScene(kit);
    this.stage.scene.add(this.base.root);
    this.baseCrowd = new AnimalCrowd(kit);
    this.stage.scene.add(this.baseCrowd.root);
    this.stage.scene.add(this.rarityFx.root);
    this.avatar = new HuntAvatar(charModel, char, this.gunModel(this.state.gun));
    this.heldGun = this.state.gun;
    this.stage.scene.add(this.avatar.root);
    this.hud = new Hud(this.ui, this.api.mode);
    this.director = new CameraDirector(this.stage.camera, this.ui);
    this.fx = new ShotFx(this.stage.scene, kit);
    this.trainBurst = new ImpactBurst(this.stage.scene);
    this.hud.onLeave = () => this.leaveTraining();
    this.floats = new FloatText(this.ui, this.stage.camera);
    this.lastZoneShown = maxZoneFor(this.state.range);
    // 기지에서도 입구 너머 사냥터가 멀리까지 보이게
    const fog = this.stage.scene.fog as THREE.Fog;
    fog.near = 90;
    fog.far = 750;
    this.stage.camera.far = BASE_CAMERA_FAR;
    this.stage.camera.updateProjectionMatrix();
    this.cam.snapTo(this.yaw + Math.PI);
    this.cam.pitch = BASE_PITCH;
    this.cam.lookUp = BASE_LOOKUP;
    this.hud.setLucky(loaded.luckyLeft ?? 25);
    // 방치 보상: 들어오자마자 가운데 창 + [받기] (사용자 2026-12-03). 받기 전까지 화면 코인에서 빼 둠
    if (loaded.offlineGained >= 1) {
      const idle = new IdlePanel(this.ui);
      this.idleHold = loaded.offlineGained;
      idle.onClaim = () => {
        this.idleHold = 0;
        this.hud.bumpCoins();
        sfx.play('chest');
      };
      const rate = incomePerSec(loaded.state);
      idle.open(loaded.offlineGained, rate > 0 ? (loaded.offlineGained / (rate * OFFLINE_RATE)) * 1000 : 0);
    }
    this.peers = new HubPeers(this);
    if (this.hub) for (const p of this.hub.peers.values()) this.peers.join(p);
    // 빈 자리는 유령 기지로 (최근 유저들의 목장)
    this.ghosts = new GhostBases(this);
    void this.ghosts.start();
    // 5분마다 서버 시각 차이를 다시 잼 (낮·밤 판정이 서버와 어긋나지 않게)
    window.setInterval(() => { void this.api.resyncClock().catch(() => undefined); }, 5 * 60_000);
    this.onState(() => this.hub?.setInfo(this.hubInfo()));
    this.onState((s) => this.base.setTargetTier(s.targetTier ?? 0));
    this.onState((s) => this.syncBagCarry(s));
    // 총알 모양 = 든 총 등급
    this.onState((s) => { this.fx.tier = GUNS[s.gun]?.rarity ?? 'common'; this.fx.gunId = GUNS[s.gun]?.model ?? 'cork_popper'; });
    this.fx.tier = GUNS[this.state.gun]?.rarity ?? 'common';
    this.fx.gunId = GUNS[this.state.gun]?.model ?? 'cork_popper';
    this.base.setTargetTier(this.state.targetTier ?? 0);
    this.stage.onFrame((dt) => this.frame(dt));
    this.stage.start();
    this.flushTimer = window.setInterval(() => void this.flushTraining(), TRAIN_FLUSH_MS);
  }

  private gunModel(i: number): THREE.Object3D {
    const id = GUNS[i]?.model ?? GUNS[0]!.model;
    return makeGun(hasGunModel(id) ? id : GUNS[0]!.model, this.kit);
  }

  /** 남에게 보이는 내 정보 (허브) */
  private hubInfo(): HubInfo {
    const s = this.state;
    return { c: s.char, gun: s.gun, pw: incomePerSec(s), s: this.place === 'range' || this.place === 'reveal' || this.place === 'transition' ? 'range' : this.training ? 'training' : 'hub', d: encodePen(s.pen), f: s.fenceTier, tt: s.targetTier ?? 0, h: this.carry && this.carry.drop < 0 ? encodePen([this.carry.slot]) : '' };
  }

  private myBragLater: [string, string] | null = null;

  /** 희귀 포획 자랑 배너 (방 전체) */
  private showBrag(nick: string, b: string, mine: boolean): void {
    // 내 포획은 서버가 쏘는 순간 알려 줌 → 맞는 연출이 끝나기 전에 "포획!"이 뜸 (사용자 2026-12-03). 기지로 돌아오면 띄움
    if (mine && this.place !== 'base') { this.myBragLater = [nick, b]; return; }
    const [animal, , , oneIn] = b.split('|');
    if (!animal) return;
    const who = mine ? t('brag.you') : safeDisplayNick(nick) || t('peer.player');
    this.hud.showBanner(t('brag.msg', { nick: who, animal: t(`animal.${animal}`), n: formatPct(Number(oneIn)) }), 4000);
  }

  /** 서버 응답 상태 반영 (모든 창·씬이 구독) */
  setState(s: GameState | undefined): void {
    if (!s) return;
    this.state = s;
    this.stateAt = performance.now();
    if (s.gun !== this.heldGun) {
      this.heldGun = s.gun;
      this.avatar.setGun(this.gunModel(s.gun));
    }
    for (const l of this.listeners) l(s);
  }

  onState(cb: (s: GameState) => void): void {
    this.listeners.push(cb);
  }

  /** 표시용 사거리 = 서버 값 + 아직 반영 안 된 클릭 */
  get displayRange(): number {
    return this.state.range + (this.pendingClicks + this.inflightClicks) * shotGain(this.state);
  }

  get boosted(): boolean {
    return performance.now() < this.boostUntil;
  }

  /** 방치 보상 창에서 아직 [받기]를 안 누른 코인 (화면 표시에서만 뺌) */
  private idleHold = 0;

  get displayCoins(): number {
    return this.state.coins - this.idleHold + (incomePerSec(this.state) * (performance.now() - this.stateAt)) / 1000;
  }

  private async flushTraining(): Promise<void> {
    if (this.pendingClicks === 0 || this.inflightClicks > 0) return;
    const n = this.pendingClicks;
    this.pendingClicks = 0;
    this.inflightClicks = n;
    try {
      const r = await this.api.train(n);
      this.setState(r.state);
      // 서버 상한에 걸려 안 받은 클릭은 다음에 다시 (계속 쌓이지 않게 2초 분량까지만)
      this.pendingClicks = Math.min(TRAIN_MAX_CPS * 2, this.pendingClicks + Math.max(0, n - r.accepted));
    } catch {
      // 실패하면 다음에 다시 보냄
      this.pendingClicks += n;
    } finally {
      this.inflightClicks = 0;
    }
  }

  private trainShot(now: number): void {
    if (now - this.lastTrainShot < 1000 / TRAIN_MAX_CPS) return;
    this.lastTrainShot = now;
    this.pendingClicks++;
    this.kick = 1;
    this.base.hitDummy();
    // 카메라 반동 없음: 초당 최대 12발이라 쌓이면 화면이 계속 출렁여 멀미 (사용자 2026-12-02). 반동은 캐릭터(this.kick)만
    // 총구 불꽃 + 궤적 + 로봇에 맞은 자리 파편 (탄착은 표적 가슴 근처로 조금씩 흩어짐)
    this.avatar.getMuzzle(_muzzle);
    this.base.dummyTop(_hit);
    _hit.y -= 1.2 + Math.random() * 0.4;
    _hit.x += (Math.random() - 0.5) * 0.4;
    this.fx.fire(_muzzle, _hit, { shardColor: '#eef2f7', flashSize: 0.45 });
    // 총 등급마다 다른 작은 폭발 (사용자 2026-12-03 "과녁 훈련도 총에 따라 이펙트"). 매 발 다시 시작하면 깜빡이기만 해서 0.18초마다
    if (now - this.trainBurstAt > 180) {
      this.trainBurstAt = now;
      const tier = Math.max(0, RARITY_ORDER.indexOf(this.fx.tier as (typeof RARITY_ORDER)[number]));
      this.trainColor.set(PROJECTILE_COLORS[this.fx.gunId]?.trail ?? TRACER_STYLE[this.fx.tier]?.color ?? '#ffd27a');
      this.trainBurst.play(_hit, tier, this.trainColor, 0.45);
    }
    this.yaw = Math.atan2(L.dummy.x - this.pos.x, L.dummy.z - this.pos.z);
    this.floats.show(`+${formatNum(shotGain(this.state))}`, this.base.dummyTop(_v), this.boosted ? 'train boost' : 'train', 'target');
  }

  private frame(dt: number): void {
    AnimalCrowd.tick(dt);
    if (this.myBragLater && this.place === 'base') { const [n, b] = this.myBragLater; this.myBragLater = null; this.showBrag(n, b, true); }
    this.trainBurst.update(dt);
    this.peers?.update(dt);
    this.ghosts?.update();
    if (this.hub) {
      const hi = this.hubInfo();
      this.hub.setInfo({ s: hi.s, h: hi.h });
      this.hub.update(performance.now(), this.pos.x, this.pos.z, this.yaw, this.velocity.x, this.velocity.z);
    }
    const directed = this.director.update(dt);
    this.fx.update(dt);
    // 사격장·포획 연출 중엔 기지 동물(내 울타리·이웃)을 숨김: 사격장 바로 위가 기지라 총알 옆 카메라에 울타리 동물이 비쳤음
    this.baseCrowd.root.visible = this.place !== 'range' && this.place !== 'reveal';
    if (this.place === 'transition' || this.place === 'reveal') {
      // 연출 중(입장·포획 공개)에도 캐릭터는 숨 쉬고 서 있음 (카메라는 연출이 잡음)
      this.velocity.set(0, 0, 0);
      this.kick = Math.max(0, this.kick - dt * 6);
      // 총 던지기 연출: 몸을 부드럽게 돌리고, 폴짝 뛰고, 날아가는 총을 올려다봄 (예전엔 그대로 서 있어 어색했음)
      if (this.tossYaw !== null) {
        let d = this.tossYaw - this.yaw;
        d = Math.atan2(Math.sin(d), Math.cos(d));
        this.yaw += d * (1 - Math.exp(-dt * 7));
      }
      if (this.tossHop >= 0) {
        this.tossHop = Math.min(1, this.tossHop + dt / 0.42);
        this.pos.y = Math.sin(this.tossHop * Math.PI) * 0.45;
        if (this.tossHop >= 1) { this.tossHop = -1; this.pos.y = 0; }
      }
      let aim: THREE.Vector3 | null = null;
      if (this.tossGun) {
        aim = _tossAim.copy(this.tossGun.obj.position).sub(_v.set(this.pos.x, 1.1, this.pos.z)).normalize();
        // 위를 너무 젖히진 않음
        aim.y = Math.min(aim.y, 0.75);
        aim.normalize();
      }
      this.avatar.update(dt, this.pos, this.yaw, this.velocity, this.kick * 0.08, aim);
      if (this.tossGun) this.updateToss(dt);
      return;
    }
    if (this.place !== 'base') return;
    const now = performance.now();
    const look = this.controls.drainLook(_look);
    this.cam.turn(look.x, look.y);
    const nearDummy = Math.hypot(this.pos.x - L.dummy.x, this.pos.z - L.dummy.z) < L.dummy.reach;
    let taps = this.controls.drainTaps();
    // 울타리가 꽉 차서 가방 동물을 안고 있으면: 울타리 동물 탭 = 맞바꿈, 표지판 탭은 그대로, 나머지 탭 = 팔기 안내
    if (this.carry && this.carry.bag >= 0 && taps.length > 0) {
      for (const tp of taps) {
        if (this.tapHandler?.(tp)) continue;
        const j = this.pickPenAnimal?.(tp) ?? -1;
        if (j >= 0) this.onCarrySwap?.(this.carry.bag, j);
        else this.hud.toast(t('carry.fullTap'), 2400);
      }
      taps = [];
    }
    // 동물을 안고 있으면 탭 = 놓기
    if (this.carry && taps.length > 0) {
      const tp = taps[taps.length - 1]!;
      const g = this.groundAt(tp.x, tp.y);
      if (g) this.aimGround = g;
      this.placeReq = true;
      taps = [];
    }
    // 월드 버튼(표지판)을 맞힌 탭은 먼저 처리하고 나머지만 훈련으로
    if (taps.length > 0 && !this.training && this.tapHandler) taps = taps.filter((tp) => !this.tapHandler!(tp));
    const inRing = Math.hypot(this.pos.x - (L.dummy.x + L.dummy.dx * L.dummy.seat), this.pos.z - (L.dummy.z + L.dummy.dz * L.dummy.seat)) < 1.6;
    if (this.training) {
      // 앉아 있으면 자동 사격 (참고작). 탭은 x2 버튼에만
      // 표적이 물러나는 동안은 안 쏨 (trainReadyAt). x2면 사격 속도 2배
      if (!this.walkTo && now >= this.trainReadyAt && now - this.lastTrainShot >= AUTO_TRAIN_MS / (this.boosted ? 2 : 1)) this.trainShot(now);
    } else if (inRing && !this.wasInRing && !this.carry) {
      this.enterTraining();
    }
    this.wasInRing = inRing || this.training;
    this.hud.hint.hidden = this.training || !nearDummy;
    if (nearDummy && !this.training) this.hud.hint.textContent = t('train.enter');
    // 가운데 창(내 동물·설정 등)이 열려 있으면 서 있음 (플레이 피드백 2026-12-08: 창을 연 채 걸어 다님)
    const frozen = this.training || Modal.openCount > 0;
    const m = frozen ? { x: 0, y: 0 } : this.controls.move();
    if (frozen && !this.walkTo) {
      // 훈련은 나가기 버튼으로만 끝남 (움직이는 키로는 안 나감, 사용자 2026-12-02)
      this.controls.move();
    }
    if (this.walkTo) {
      // 자리로 걸어감 (훈련 입장 연출)
      _move.subVectors(this.walkTo, this.pos).setY(0);
      const d = _move.length();
      if (d < 0.08) { this.pos.copy(this.walkTo); this.walkTo = null; _move.set(0, 0, 0); this.yaw = Math.atan2(-L.dummy.dx, -L.dummy.dz); }
      else _move.multiplyScalar(Math.min(1, d / (WALK_SPEED * dt + 1e-6)) / d);
    } else this.cam.toWorld(m.x, m.y, _move);
    this.velocity.copy(_move).multiplyScalar(WALK_SPEED);
    this.pos.addScaledVector(this.velocity, dt);
    this.pos.x = THREE.MathUtils.clamp(this.pos.x, HUB.walk.x0, HUB.walk.x1);
    this.pos.z = THREE.MathUtils.clamp(this.pos.z, HUB.walk.z0, HUB.walk.z1);
    if (_move.lengthSq() > 0.0001) {
      const want = Math.atan2(_move.x, _move.z);
      let d = want - this.yaw;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      this.yaw += d * (1 - Math.exp(-dt * 12));
    }
    this.kick = Math.max(0, this.kick - dt * 8);
    if (this.carry) this.updateCarry(dt);
    // 훈련: 두 손 총은 책상 앞 견착 (참고작), 권총은 팔을 앞으로 뻗어 겨눔
    const wantShoulder = this.training ? 1 : 0;
    this.shoulder += (wantShoulder - this.shoulder) * Math.min(1, dt * 6);
    this.avatar.update(dt, this.pos, this.yaw, this.velocity, this.kick * 0.05, null, this.shoulder);
    if (!directed) this.cam.update(dt, this.pos);
    this.base.update(dt);
    this.floats.update(dt);
    // 장소 닿음 (들어설 때 한 번)
    // 가장자리 노란 선에 닿으면 (협곡 폭 안)
    // 문이 닫혀 있으면 문 앞에서 막힘
    if (this.base.gateClosed && this.pos.z > L.gate.z - 0.8 && Math.abs(this.pos.x) < L.gate.reach) this.pos.z = L.gate.z - 0.8;
    const nearGate = this.pos.z > L.gate.z && Math.abs(this.pos.x - L.gate.x) < L.gate.reach;
    const nearShop = Math.hypot(this.pos.x - L.shop.x, this.pos.z - L.shop.z) < L.shop.reach;
    if (nearGate && !this.wasNear.gate) {
      // 가방 동물은 안 놓고 나가도 가방에 남음 (들기만 끝)
      if (this.carry && this.carry.bag >= 0) this.stopBagCarry();
      if (this.carry) this.hud.toast(t('carry.first')); else this.onGate?.();
    }
    if (nearShop && !this.wasNear.shop) this.onShopReach?.();
    if (!nearShop && this.wasNear.shop) this.onShopLeave?.();
    this.wasNear.gate = nearGate;
    this.wasNear.shop = nearShop;
    const nearSell = Math.hypot(this.pos.x - L.sell.x, this.pos.z - L.sell.z) < L.sell.reach;
    if (nearSell && !this.wasNear.sell) this.onSellReach?.();
    if (!nearSell && this.wasNear.sell) this.onSellLeave?.();
    this.wasNear.sell = nearSell;
    const nearQuest = Math.hypot(this.pos.x - L.quest.x, this.pos.z - L.quest.z) < L.quest.reach;
    if (nearQuest && !this.wasNear.quest) this.onQuestReach?.();
    if (!nearQuest && this.wasNear.quest) this.onQuestLeave?.();
    this.wasNear.quest = nearQuest;
    // HUD·지역 해금
    const range = this.displayRange;
    this.hud.render(this.state, range, this.displayCoins, false);
    this.updateBoostButton(now);
    const z = maxZoneFor(range);
    if (z > this.lastZoneShown) {
      this.lastZoneShown = z;
      this.hud.showBanner(t('zone.unlocked', { zone: t(`zone.${ZONES[z - 1]!.key}`) }));
    }
  }

  /**
   * 훈련 x2 버튼 (참고작: 클릭을 유도하려고 표적 근처에 가끔 뜸). 훈련 중일 때만, 쿨다운이 끝난 뒤 몇 초 지나 뜸.
   * 누르면 서버가 판정해서 10초 동안 2배 (서버 쿨다운 20초).
   */
  private updateBoostButton(now: number): void {
    if (!this.boostBtn) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'x2-btn ui-on';
      b.innerHTML = '<span class="hand"></span><b class="outline">x2</b>';
      b.hidden = true;
      b.addEventListener('pointerup', (e) => { e.preventDefault(); void this.claimBoost(); });
      this.ui.append(b);
      this.boostBtn = b;
    }
    let show = this.training && !this.boosted && now >= this.boostNextAt;
    if (show && this.boostBtn.hidden) this.boostShowUntil = now + 4000;
    if (show && now >= this.boostShowUntil) {
      // 안 눌렀음: 사라지고 12~20초 뒤 다시
      show = false;
      this.boostNextAt = now + 12_000 + Math.random() * 8000;
    }
    this.boostBtn.hidden = !show;
    if (show) {
      this.base.dummyTop(_v).project(this.stage.camera);
      this.boostBtn.style.left = `${(_v.x * 0.5 + 0.5) * innerWidth + 70}px`;
      this.boostBtn.style.top = `${(-_v.y * 0.5 + 0.5) * innerHeight - 30}px`;
    }
  }

  private async claimBoost(): Promise<void> {
    if (!this.boostBtn || this.boostBtn.hidden) return;
    this.boostBtn.hidden = true;
    this.boostNextAt = performance.now() + 4000;
    try {
      const r = await this.api.claimBoost();
      this.setState(r.state);
      if (r.ok) {
        this.boostUntil = performance.now() + (r.boostUntil - (Date.now() + this.api.clockOffset));
        this.boostNextAt = this.boostUntil + 10_000 + Math.random() * 6000;
      }
    } catch { /* 다음에 다시 뜸 */ }
  }

  /** 총 던져 받기 연출용 날아오는 총 */
  private tossGun: { obj: THREE.Object3D; from: THREE.Vector3; peak: THREE.Vector3; to: THREE.Vector3; t: number; dur: number; spin: number; done: () => void } | null = null;
  private cineBars: HTMLElement | null = null;
  private tossGlow: THREE.Sprite | null = null;
  /** 총 던지기 연출 중 캐릭터 몸짓: 폴짝(hop, 0..1 진행), 몸 돌리기 목표 */
  private tossHop = -1;
  private tossYaw: number | null = null;

  /** 던진 총: from → peak(위) → to 포물선, 빙글빙글 + 빛 */
  private updateToss(dt: number): void {
    const tg = this.tossGun!;
    tg.t = Math.min(1, tg.t + dt / tg.dur);
    const k = tg.t;
    // 2차 베지어 (위로 솟았다 내려옴)
    const a = (1 - k) * (1 - k), b = 2 * (1 - k) * k, c = k * k;
    tg.obj.position.set(
      tg.from.x * a + tg.peak.x * b + tg.to.x * c,
      tg.from.y * a + tg.peak.y * b + tg.to.y * c,
      tg.from.z * a + tg.peak.z * b + tg.to.z * c,
    );
    tg.obj.rotation.set(k * Math.PI * 2 * tg.spin, k * Math.PI * 0.6, k * Math.PI * 2 * tg.spin * 0.5);
    if (this.tossGlow) {
      this.tossGlow.position.copy(tg.obj.position);
      this.tossGlow.material.opacity = 0.55 + Math.sin(k * 40) * 0.25;
    }
    if (k >= 1) { const d = tg.done; d(); }
  }

  private throwGun(gun: THREE.Object3D, from: THREE.Vector3, peak: THREE.Vector3, to: THREE.Vector3, dur: number, spin: number): Promise<void> {
    return new Promise<void>((resolve) => { this.tossGun = { obj: gun, from, peak, to, t: 0, dur, spin, done: resolve }; });
  }

  /**
   * 사격 입장 연출 (참고작 영상 2026-12-02): 검은 띠 → 정면에서 캐릭터가 들고 있던 총을 하늘로 던짐 →
   * 카메라가 총을 따라 하늘로 고개를 듦 → 빙글빙글 내려온 총을 옆에서 본 캐릭터가 사격장 쪽을 보며 착 받음 →
   * 눈높이(1인칭)로 들어감. 끝나면 resolve (화면 전환은 부르는 쪽이)
   */
  async playGunToss(eye: THREE.Vector3, lookAhead: THREE.Vector3): Promise<void> {
    if (!this.cineBars) {
      this.cineBars = document.createElement('div');
      this.cineBars.className = 'rv';
      this.cineBars.innerHTML = '<div class="rv-bar top"></div><div class="rv-bar bot"></div>';
      this.ui.append(this.cineBars);
    }
    const bars = this.cineBars;
    void bars.offsetWidth;
    bars.classList.add('on');
    // 사격 시점은 늘 협곡 가운데: 처음부터 사격장 쪽을 보고 섬 (사용자 2026-12-03). 카메라는 사격장 쪽에서 캐릭터 정면을 봄
    this.pos.set(0, 0, -8.6);
    this.yaw = 0;
    this.tossYaw = null;
    this.avatar.setGunVisible(true);
    const p = this.pos;
    const chest = new THREE.Vector3(p.x, 0.8, p.z);
    // 1) 정면 조금 아래에서 (하늘이 넉넉히 보이게)
    await this.director.move({ pos: new THREE.Vector3(p.x - 0.9, 0.9, p.z + 3.0), look: chest, fov: 50 }, 0.45, { hold: true });
    // 2) 던짐: 손의 총을 숨기고 같은 자리에서 하늘로
    const gun = makeGun(GUNS[this.state.gun]!.model, this.kit);
    gun.scale.setScalar(0.75);
    this.stage.scene.add(gun);
    if (!this.tossGlow) {
      const c = document.createElement('canvas');
      c.width = c.height = 64;
      const g = c.getContext('2d')!;
      const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
      grd.addColorStop(0, 'rgba(255,255,220,1)'); grd.addColorStop(0.4, 'rgba(160,255,200,.6)'); grd.addColorStop(1, 'rgba(160,255,200,0)');
      g.fillStyle = grd; g.fillRect(0, 0, 64, 64);
      const tex = new THREE.CanvasTexture(c);
      // 깊이 검사 끔: 하늘로 오른 총 빛이 문틀·기둥에 걸려 잘려 보였음
      this.tossGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending }));
      this.tossGlow.renderOrder = 8;
      this.tossGlow.scale.setScalar(1.6);
    }
    this.stage.scene.add(this.tossGlow);
    this.avatar.setGunVisible(false);
    // 던지며 폴짝
    this.tossHop = 0;
    this.kick = 1;
    const hand = new THREE.Vector3(p.x - 0.25, 0.75, p.z + 0.2);
    const top = new THREE.Vector3(p.x - 0.1, 7.5, p.z + 0.1);
    // 올라가는 동안 카메라가 총을 따라 위를 봄
    void this.director.move({ pos: new THREE.Vector3(p.x - 0.9, 0.7, p.z + 3.2), look: top, fov: 56 }, 0.75, { hold: true });
    await this.throwGun(gun, hand, new THREE.Vector3(p.x - 0.15, 6.0, p.z + 0.2), top, 0.75, 1.5);
    // 3) 꼭대기에서 잠깐 빙글 → 옆 구도로 바뀌고 사격장 쪽을 본 채 받음
    this.tossYaw = 0;
    const catchAt = new THREE.Vector3(p.x - 0.3, 0.85, p.z + 0.35);
    void this.director.move({ pos: new THREE.Vector3(p.x - 2.6, 1.0, p.z + 0.8), look: new THREE.Vector3(p.x, 0.75, p.z + 0.4), fov: 48 }, 0.35, { hold: true });
    await this.throwGun(gun, top, new THREE.Vector3(p.x - 0.2, 4.0, p.z + 0.4), catchAt, 0.55, 1.2);
    this.tossGun = null;
    gun.removeFromParent(); // 지오메트리·재질은 총 캐시 공유
    this.tossGlow.removeFromParent();
    this.avatar.setGunVisible(true);
    this.director.kick(1.2);
    // 받으며 폴짝 + 총구 반짝 (회색 조각 없이)
    this.tossHop = 0;
    this.kick = 1;
    this.fx.fire(catchAt, catchAt, { flashSize: 0.8 });
    await new Promise((r) => setTimeout(r, 500));
    this.yaw = 0;
    this.tossYaw = null;
    // 4) 눈높이로 들어가며 사냥터 쪽 (1인칭). 가는 길에 절벽 벽 속을 지나가서, 반쯤부터 하얗게 덮음
    window.setTimeout(() => void this.director.fade(true, '#ffffff', 220), 280);
    await this.director.move({ pos: eye, look: lookAhead, fov: 70 }, 0.55);
    bars.classList.remove('on');
  }

  /** 잡은 동물을 안고 울타리로 가는 중 (참고작: 사격이 끝나면 들고 와서 직접 넣음) */
  carry: { slot: PenSlot; index: number; h: AnimalHandle; drop: number; fit: number; from: THREE.Vector3; to: THREE.Vector3; /** 가방 칸 (울타리가 꽉 차서 가방에 든 동물을 안고 있음, -1 = 울타리 칸) */ bag: number } | null = null;
  /** 탭이 울타리 동물을 맞혔으면 그 칸 번호 (PenView) */
  pickPenAnimal: ((tap: Tap) => number) | null = null;
  /** 안고 있는 가방 동물 ↔ 울타리 칸 맞바꾸기 요청 (main이 서버 호출) */
  onCarrySwap: ((bag: number, pen: number) => void) | null = null;
  onCarryDone: ((index: number, x: number, z: number) => void) | null = null;

  /** 공개 연출 뒤 기지로 돌아오면: 그 동물을 안고 걷기 시작 */
  startCarry(slot: PenSlot, index: number): void {
    this.endCarry();
    const h = this.baseCrowd.add(slot.animal, slot.mutation);
    this.carry = { slot, index, h, drop: -1, fit: 0.3, from: new THREE.Vector3(), to: new THREE.Vector3(), bag: -1 };
    this.avatar.setCarry(true);
    this.hud.showBanner(t('carry.hint'), 2600);
    this.hud.setHotbarAnimal(portraitImg(slot.animal));
    this.hookPlaceKeys();
  }

  /** 울타리가 꽉 차서 가방에 들어간 동물을 안고 다님 (사용자 2026-12-04): 하단 2번 칸에 뜨고 팔기 가게로 가져가거나 울타리 동물을 눌러 맞바꿈 */
  startBagCarry(slot: PenSlot, bag: number): void {
    this.endCarry();
    if (this.ring) this.ring.visible = false;
    const h = this.baseCrowd.add(slot.animal, slot.mutation);
    this.carry = { slot, index: -1, h, drop: -1, fit: 0.3, from: new THREE.Vector3(), to: new THREE.Vector3(), bag };
    this.avatar.setCarry(true);
    this.hud.showBanner(t('carry.full'), 3600);
    this.hud.setHotbarAnimal(portraitImg(slot.animal), true);
    this.hookPlaceKeys();
  }

  /** 맞바꾼 뒤: 안고 있는 동물을 울타리에서 나온 동물로 (setState 전에 부름) */
  swapCarried(slot: PenSlot): void {
    const c = this.carry;
    if (!c || c.bag < 0) return;
    this.baseCrowd.remove(c.h);
    c.h = this.baseCrowd.add(slot.animal, slot.mutation);
    c.slot = slot;
    this.hud.setHotbarAnimal(portraitImg(slot.animal), true);
  }

  /** 안고 있는 가방 동물 (팔기 창에서 표시) */
  get carriedBag(): number { return this.carry && this.carry.bag >= 0 ? this.carry.bag : -1; }

  private stopBagCarry(): void {
    this.endCarry();
    this.hud.setHotbarAnimal(null);
  }

  /** 직전 가방 (들고 있는 동물이 울타리로 들어갔을 때 대신 가방에 들어온 동물을 찾으려고) */
  private prevBag: PenSlot[] = [];

  /**
   * 가방이 바뀌면 (팔기·전부 팔기·배치): 안고 있던 동물이 그대로 있는지 보고,
   * 울타리로 들어갔고 대신 울타리 동물이 가방에 들어왔으면 그 동물을 안음 (사용자 2026-12-04 "안 좋은 거랑 바꿨으면 2번에 안 좋은 거로 대체"),
   * 그것도 없으면 (팔았음) 들기 끝.
   */
  private syncBagCarry(s: GameState): void {
    const bp = s.backpack ?? [];
    const prev = this.prevBag;
    this.prevBag = bp;
    const c = this.carry;
    if (!c || c.bag < 0) return;
    const key = (p: PenSlot) => `${p.animal}|${p.size}|${p.mutation}`;
    const ck = key(c.slot);
    if (bp[c.bag] && key(bp[c.bag]!) === ck) return;
    for (let i = bp.length - 1; i >= 0; i--) if (key(bp[i]!) === ck) { c.bag = i; return; }
    // 안고 있던 동물이 울타리로 들어감: 이번에 새로 가방에 들어온 동물 (울타리에서 밀려난 것)
    if (s.pen.some((p) => key(p) === ck)) {
      const left = new Map<string, number>();
      for (const p of prev) left.set(key(p), (left.get(key(p)) ?? 0) + 1);
      for (let i = 0; i < bp.length; i++) {
        const k = key(bp[i]!);
        const n = left.get(k) ?? 0;
        if (n > 0) { left.set(k, n - 1); continue; }
        c.bag = i;
        this.swapCarried(bp[i]!);
        return;
      }
    }
    this.stopBagCarry();
  }

  private hookPlaceKeys(): void {
    if (!this.placeKeyHooked) {
      this.placeKeyHooked = true;
      window.addEventListener('pointermove', (e) => { if (this.carry && e.pointerType === 'mouse') this.aimGround = this.groundAt(e.clientX, e.clientY); });
      window.addEventListener('keydown', (e) => { if (this.carry && this.carry.bag < 0 && (e.code === 'KeyE' || e.code === 'Space')) this.placeReq = true; });
    }
  }

  /** 울타리 칸 i가 빠짐 (팔기·가방에 넣기 성공, setState 전에 부름). 안고 있는 동물이면 들기 취소, 앞 칸이 빠지면 번호를 당김
   * (사용자 2026-12-03 "안고 있는 채로 그 동물을 팔아도 계속 안고 있음") */
  penRemoved(i: number): void {
    const c = this.carry;
    if (!c || c.drop >= 0) return;
    if (i === c.index) {
      this.endCarry();
      this.hud.setHotbarAnimal(null);
      if (this.ring) this.ring.visible = false;
      this.onCarryIndex?.(-1);
    } else if (i < c.index) {
      c.index--;
      this.onCarryIndex?.(c.index);
    }
  }
  /** 안고 있는 칸 번호가 바뀜 (-1 = 안 안고 있음): 울타리 그림이 그 칸을 숨김 */
  onCarryIndex: ((index: number) => void) | null = null;

  private endCarry(): void {
    if (!this.carry) return;
    this.baseCrowd.remove(this.carry.h);
    this.carry = null;
    this.avatar.setCarry(false);
  }

  /** 안고 있는 동물: 두 팔 사이에서 흔들흔들, 울타리 안에 들어가면 폴짝 뛰어내려 들어감 */
  private updateCarry(dt: number): void {
    const c = this.carry!;
    const sc = bodyScale(c.slot.animal, c.slot.size);
    if (c.bag >= 0) {
      // 가방 동물: 안고만 다님 (놓을 자리 원 없음)
      c.fit = placeCarried(this.baseCrowd, c.h, c.slot, this.avatar, this.yaw, this.kit);
      return;
    }
    if (c.drop < 0) {
      // 안은 크기 = 실제 크기, 큰 동물은 앞으로 내밀고 들어 올림 (다른 유저 표시와 같은 함수)
      c.fit = placeCarried(this.baseCrowd, c.h, c.slot, this.avatar, this.yaw, this.kit);
      // 놓을 자리 (참고작): 캐릭터 앞 바닥 원. 울타리 안이면 흰색(놓을 수 있음), 밖이면 빨간색. 탭·클릭·E로 놓음
      const p = L.pen;
      // 놓을 자리 = 마우스(또는 탭)가 가리키는 바닥 (없으면 캐릭터 앞)
      let rx = this.pos.x + Math.sin(this.yaw) * 1.8, rz = this.pos.z + Math.cos(this.yaw) * 1.8;
      if (this.aimGround) { rx = this.aimGround.x; rz = this.aimGround.z; }
      const ok = Math.abs(rx - p.x) < p.hx - 0.7 && Math.abs(rz - p.z) < p.hz - 0.7;
      const ring = this.placeRing();
      ring.visible = true;
      ring.position.set(rx, 0.05, rz);
      ring.material.color.set(ok ? '#ffffff' : '#ff4d55');
      ring.material.opacity = 0.75 + Math.sin(performance.now() * 0.008) * 0.2;
      if (this.placeReq) {
        this.placeReq = false;
        if (!ok) { this.hud.toast(t('carry.here')); return; }
        c.drop = 0;
        c.from.copy(_v);
        c.to.set(rx, 0, rz);
        this.avatar.setCarry(false);
        ring.visible = false;
      }
      return;
    }
    c.drop = Math.min(1, c.drop + dt / 0.55);
    const k = c.drop;
    _v.lerpVectors(c.from, c.to, k);
    _v.y = (c.from.y - 0.2) * (1 - k) + Math.sin(k * Math.PI) * 1.4;
    const s = c.fit + (sc - c.fit) * k;
    this.baseCrowd.setTransform(c.h, _v.x, Math.max(0, _v.y), _v.z, this.yaw + k * Math.PI * 2, s);
    if (k >= 1) {
      const { index, to } = c;
      this.baseCrowd.remove(c.h);
      this.carry = null;
      this.hud.setHotbarAnimal(null);
      this.director.kick(0.5);
      this.onCarryDone?.(index, to.x, to.z);
    }
  }

  /** 놓기 요청 (탭·클릭·E) */
  private placeReq = false;
  /** 마우스·탭이 가리키는 바닥 (안고 있을 때만 계산) */
  private aimGround: THREE.Vector3 | null = null;
  private readonly ray = new THREE.Raycaster();

  /** 화면 좌표 → 바닥(y=0) 점 */
  private groundAt(sx: number, sy: number): THREE.Vector3 | null {
    const r = this.stage.renderer.domElement.getBoundingClientRect();
    _v.set(((sx - r.left) / r.width) * 2 - 1, -((sy - r.top) / r.height) * 2 + 1, 0.5);
    this.ray.setFromCamera(_v as unknown as THREE.Vector2, this.stage.camera);
    const d = this.ray.ray.direction;
    if (d.y > -0.01) return null;
    const k = -this.ray.ray.origin.y / d.y;
    const p = this.ray.ray.origin.clone().addScaledVector(d, k);
    // 너무 멀면 무시 (캐릭터 근처 20m)
    return Math.hypot(p.x - this.pos.x, p.z - this.pos.z) < 20 ? p : null;
  }
  private placeKeyHooked = false;
  private ring: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial> | null = null;

  /** 놓을 자리 원 (캔버스 한 장, 색은 재질 색으로 흰/빨강) */
  private placeRing(): THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial> {
    if (this.ring) return this.ring;
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const g = c.getContext('2d')!;
    g.fillStyle = 'rgba(255,255,255,.28)';
    g.beginPath(); g.arc(64, 64, 58, 0, Math.PI * 2); g.fill();
    g.lineWidth = 10; g.strokeStyle = '#ffffff';
    g.beginPath(); g.arc(64, 64, 54, 0, Math.PI * 2); g.stroke();
    const tex = new THREE.CanvasTexture(c);
    this.ring = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 2.2), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -8 }));
    this.ring.rotation.x = -Math.PI / 2;
    this.ring.renderOrder = 3;
    this.ring.visible = false;
    this.stage.scene.add(this.ring);
    return this.ring;
  }

  /** 훈련 자리 (표적 앞 책상 뒤) */
  training = false;
  /** 견착 정도 (훈련 두 손 총) */
  private shoulder = 0;
  /** 훈련 원 안에 있었음 (나간 뒤 다시 들어와야 다시 시작) */
  private wasInRing = false;

  enterTraining(): void {
    if (this.training) return;
    this.training = true;
    this.trainReadyAt = performance.now() + 1100;
    this.boostNextAt = Math.max(this.boostNextAt, performance.now() + 5000);
    // 참고작: 두 손 총이면 책상이 솟고, 한 손 권총이면 표적만 물러남
    this.base.setTraining(true, GUNS[this.state.gun]?.hands !== 1, this.state.gun);
    // 연출: 캐릭터는 책상 자리로 걸어가고, 카메라는 어깨 너머 과녁 구도로 0.9초 동안 옮겨감
    const d = L.dummy;
    this.walkTo = new THREE.Vector3(d.x + d.dx * d.seat, 0, d.z + d.dz * d.seat);
    const seat = this.walkTo;
    // 오른쪽 어깨 너머 (총 든 오른손 쪽): 뒤 2.4m, 오른쪽 1.0m, 높이 1.5m (머리가 커서 위에서 보면 총을 가림) → 내 총·책상·표적이 한 화면에
    // (사용자 2026-12-03 "몸에 가려 총이 안 보임": 예전엔 왼쪽 0.8m라 몸이 총을 가렸음)
    const sideX = d.dz, sideZ = -d.dx;
    // 두 손 총은 권총 자리에선 큰 머리·몸에 가림 → 더 옆·조금 낮게 (사용자 2026-12-03 "내 총이 보여야")
    const two = GUNS[this.state.gun]?.hands === 2;
    // 총도 몸 오른쪽 바깥으로 들고 있음 (HuntAvatar adsHoldOffset). lookSide: 내 캐릭터와 과녁이 세로 화면에 같이 들어오게
    const side = two ? 1.8 : 1.0, camY = two ? 1.3 : 1.5, lookSide = two ? -0.9 : -0.3;
    void this.director.move({
      pos: new THREE.Vector3(seat.x + d.dx * 2.4 + sideX * side, camY, seat.z + d.dz * 2.4 + sideZ * side),
      look: new THREE.Vector3(seat.x - d.dx * 4 + sideX * lookSide, 0.95, seat.z - d.dz * 4 + sideZ * lookSide),
      fov: 62,
    }, 0.9, { hold: true });
    this.controls.setJoystickEnabled(false);
    this.hud.leave.hidden = false;
  }

  leaveTraining(): void {
    if (!this.training) return;
    this.training = false;
    this.base.setTraining(false);
    this.walkTo = null;
    // 추적 카메라가 지금 자리에서 이어받아 부드럽게 돌아감
    this.director.release();
    // 지금 보는 점(카메라 앞 6m)도 넘겨서 보는 방향이 휙 돌지 않게
    const cam = this.stage.camera;
    const look = cam.getWorldDirection(new THREE.Vector3()).multiplyScalar(6).add(cam.position);
    this.cam.syncFrom(cam.position, look);
    this.cam.yaw = this.yaw + Math.PI;
    this.stage.camera.fov = 50;
    this.stage.camera.updateProjectionMatrix();
    this.controls.setJoystickEnabled(true);
    this.hud.leave.hidden = true;
  }

  /** 기지로 돌아올 때: 문 앞 바깥쪽에 세움 (다시 바로 문에 닿지 않게) */
  /** 포획 뒤 (참고작 영상): 내 울타리 앞(길 쪽)에 서서 울타리를 봄. 새 동물이 나타날 자리(캐릭터 옆)를 돌려줌 */
  arriveAtPen(): { x: number; z: number } {
    const p = L.pen;
    const toward = p.x < 0 ? 1 : -1;
    this.pos.set(p.x + toward * (p.hx + 2.2), 0, p.z);
    this.yaw = Math.atan2(-toward, 0);
    // 카메라는 길 쪽(캐릭터 뒤)에서 울타리를 봄 (snapTo yaw = 캐릭터→카메라 방향)
    this.cam.snapTo(Math.atan2(toward, 0));
    return { x: this.pos.x - toward * 1.1, z: this.pos.z + 1.2 };
  }

  /** 동물을 들고 있음 */
  carrying(): boolean {
    return !!this.carry;
  }

  /** 내 기지 자리 번호 */
  mySeat(): number {
    return BASE_LAYOUT_REF.myPlot;
  }

  returnToBase(): void {
    this.place = 'base';
    // 저격대 계단 아래에서 기지 쪽을 보고 섬 (다시 바로 계단에 닿지 않게 조금 떨어져서)
    this.pos.set(L.gate.x, 0, L.gate.z - 4);
    this.yaw = Math.PI;
    this.cam.snapTo(0);
    this.wasNear.gate = true;
    this.base.root.visible = this.avatar.root.visible = this.baseCrowd.root.visible = true;
    this.hud.setVisible(true);
  }

  dispose(): void {
    clearInterval(this.flushTimer);
  }
}
