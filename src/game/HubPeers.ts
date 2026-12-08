/**
 * 다른 플레이어 표시 (Dazepop Rush LobbyPeers를 이 게임에 맞게): 캐릭터(총 든 모습) + 이름표, 그 사람 자리 위 얼굴 배지(닉네임·초당 수익),
 * 그 사람 울타리 안을 돌아다니는 동물. 위치는 HubBuffer로 280ms 늦춰 보간.
 * 메모리: 아바타 dispose(스켈레톤·복제 재질), 동물은 baseCrowd 인스턴스 remove, DOM은 remove.
 */
import * as THREE from 'three';
import { loadCharacter } from '../assets/loadAssets';
import { asCharacterId } from '../config/characters';
import { t } from '../i18n/i18n';
import { makeGun, bodyScale, type AnimalHandle } from '../models/brickModel';
import type { HubPeer } from '../net/HubClient';
import type { HubSample } from '../net/hubBuffer';
import { decodePen, HUB_TIMING } from '../net/shared/hub.ts';
import { safeDisplayNick } from '../net/shared/nickFilter.ts';
import { GUNS } from '../sim/content.ts';
import { formatNum } from '../sim/format.ts';
import { slotIncome, targetMult } from '../sim/econ.ts';
import type { PenSlot } from '../sim/state.ts';
import { HuntAvatar } from '../player/HuntAvatar';
import { el, setText } from '../ui/dom';
import { setBestFace } from '../ui/PenPanel';
import { packUrl } from '../ui/uiPack';
import type { GameApp } from './GameApp';
import { layoutFor, PLOT_LOCAL, plotToWorld } from './layout';
import { buildTargetRobot, BUILD_SCALE, makeTrainDesk, PALETTE } from './BaseScene';
import { placeCarried } from './carryPose';
import { BrickBatch } from '../world/kit';

/** tag = 머리 위 이름·크기·초당 수익 (참고작: 남의 동물에도 붙음) */
interface PenAnimal { h: AnimalHandle; slot: PenSlot; x: number; z: number; tx: number; tz: number; yaw: number; pause: number; tag: HTMLDivElement }
/** 사격 중인 남의 자리: 출발선(x 0 = 내 자리)을 피해 양옆으로 2.2m 간격 (자리 0..7 → ±2.2 … ±8.8) */
function rangeSpotX(seat: number): number {
  const k = Math.floor(seat / 2) + 1;
  return (seat % 2 ? 1 : -1) * k * 2.2;
}

interface View {
  peer: HubPeer;
  avatar: HuntAvatar | null;
  char: string;
  gun: number;
  plate: HTMLDivElement;
  badge: HTMLDivElement;
  badgeImg: HTMLImageElement;
  badgeInc: HTMLElement;
  penKey: string;
  pen: PenAnimal[];
  pos: THREE.Vector3;
  yaw: number;
  vel: THREE.Vector3;
  loading: boolean;
  /** 그 사람 자리 훈련 과녁 (받침 + 로봇) */
  target: THREE.Group | null;
  robot: THREE.Group | null;
  tt: number;
  /** 0 = 제자리, 1 = 훈련 중 (뒤로 물러남) */
  trainK: number;
  /** 훈련 책상 (두 손 총으로 훈련할 때 솟음, 나와 같은 모양). 지오메트리 공유라 메시만 뗌 */
  desk: THREE.Group | null;
  deskGun: number;
  shotT: number;
  shake: number;
  /** 안고 있는 동물 (info.h) */
  carryKey: string;
  carry: { h: AnimalHandle; slot: PenSlot } | null;
  /** 견착 정도 (훈련 + 두 손 총) */
  shoulder: number;
}

const _s: HubSample = { x: 0, z: 0, yaw: 0, vx: 0, vz: 0, f: 0 };
const _v = new THREE.Vector3();

export class HubPeers {
  private readonly app: GameApp;
  private readonly views = new Map<string, View>();
  private readonly layer: HTMLDivElement;

  constructor(app: GameApp) {
    this.app = app;
    this.layer = el('div', 'r-ui');
    app.ui.prepend(this.layer);
  }

  join(p: HubPeer): void {
    const plate = el('div', 'peer-plate outline');
    plate.append(el('div', 'peer-title'), el('div', 'peer-name'));
    const badge = el('div', 'plot-badge');
    const badgeImg = el('img');
    badgeImg.alt = '';
    const badgeInc = el('div', 'inc outline');
    const face = el('div', 'pb-face');
    face.append(badgeImg);
    badge.append(face, el('div', 'nick outline'), badgeInc);
    this.layer.append(plate, badge);
    const v: View = {
      peer: p, avatar: null, char: '', gun: -1, plate, badge, badgeImg, badgeInc, penKey: '', pen: [],
      pos: new THREE.Vector3(0, 0, -20), yaw: 0, vel: new THREE.Vector3(), loading: false,
      target: null, robot: null, tt: -1, trainK: 0, desk: null, deskGun: -1, shotT: 0, shake: 0, carryKey: '', carry: null, shoulder: 0,
    };
    this.views.set(p.account, v);
    this.change(p);
  }

  /** 칭호: 초당 수익 1등이면 이름 위에 '수익왕' (사용자 2026-12-08: 1등만, 머리 위 + 랭킹판) */
  private applyTitle(v: View): void {
    const top = !!this.app.topEarner && v.peer.nick === this.app.topEarner;
    const title = v.plate.children[0] as HTMLElement;
    title.hidden = !top;
    if (top) setText(title, `👑 ${t('title.topEarner')}`);
  }

  /** 1등이 바뀌면 모두 다시 */
  refreshTitles(): void {
    for (const v of this.views.values()) this.applyTitle(v);
  }

  change(p: HubPeer): void {
    const v = this.views.get(p.account);
    if (!v) return;
    v.peer = p;
    const name = safeDisplayNick(p.nick) || t('peer.player');
    (v.badge.children[1] as HTMLElement).textContent = name;
    setText(v.plate.children[1] as HTMLElement, name);
    this.applyTitle(v);
    if (p.info.c !== v.char) this.rebuildAvatar(v);
    else if (p.info.gun !== v.gun && v.avatar) { v.gun = p.info.gun; v.avatar.setGun(makeGun(GUNS[p.info.gun]!.model, this.app.kit)); }
    if (p.info.d !== v.penKey) this.rebuildPen(v);
    if ((p.info.tt ?? 0) !== v.tt) this.rebuildTarget(v);
    if ((p.info.h ?? '') !== v.carryKey) this.rebuildCarry(v);
  }

  /** 그 사람이 안고 있는 동물 (바뀔 때만): 나와 같은 실제 크기 자세 */
  private rebuildCarry(v: View): void {
    v.carryKey = v.peer.info.h ?? '';
    if (v.carry) { this.app.baseCrowd.remove(v.carry.h); v.carry = null; }
    const slot = decodePen(v.carryKey)?.[0];
    if (slot) v.carry = { h: this.app.baseCrowd.add(slot.animal, slot.mutation), slot };
    v.avatar?.setCarry(!!v.carry);
  }

  /** 남의 자리 과녁: 받침 + 단계 색 로봇. 바뀔 때만 다시 (인스턴스 버퍼만 해제) */
  private rebuildTarget(v: View): void {
    v.tt = v.peer.info.tt ?? 0;
    const dispose = (g: THREE.Group | null): void => { g?.traverse((o) => { if ((o as THREE.InstancedMesh).isInstancedMesh) (o as THREE.InstancedMesh).dispose(); }); g?.removeFromParent(); };
    if (!v.target) {
      v.target = new THREE.Group();
      const BH = 0.096 * BUILD_SCALE;
      const ped = new BrickBatch();
      ped.add('brick-2x4', 0, 0, 0, PALETTE.woodDark, 0, BUILD_SCALE);
      ped.add('brick-2x2', 0, BH, 0, PALETTE.wood, 0, BUILD_SCALE);
      ped.add('round-1x1', 0, 2 * BH, 0, PALETTE.wood, 0, BUILD_SCALE);
      v.target.add(ped.build(this.app.kit));
      const d = layoutFor(v.peer.seat).dummy;
      v.target.position.set(d.x, 0, d.z);
      v.target.rotation.y = Math.atan2(d.dx, d.dz);
      this.app.base.root.add(v.target);
    }
    dispose(v.robot);
    v.robot = buildTargetRobot(this.app.kit, v.tt);
    v.robot.position.y = 0.096 * BUILD_SCALE * 3;
    v.target.add(v.robot);
  }

  leave(account: string): void {
    const v = this.views.get(account);
    if (!v) return;
    v.avatar?.root.removeFromParent();
    v.avatar?.dispose();
    for (const a of v.pen) { this.app.baseCrowd.remove(a.h); a.tag.remove(); }
    if (v.carry) this.app.baseCrowd.remove(v.carry.h);
    v.target?.traverse((o) => { if ((o as THREE.InstancedMesh).isInstancedMesh) (o as THREE.InstancedMesh).dispose(); });
    v.target?.removeFromParent();
    v.desk?.removeFromParent();
    v.plate.remove();
    v.badge.remove();
    this.views.delete(account);
  }

  private rebuildAvatar(v: View): void {
    if (v.loading) return;
    const id = asCharacterId(v.peer.info.c) ?? 'blue';
    v.loading = true;
    void loadCharacter(id).then((model) => {
      v.loading = false;
      if (!this.views.has(v.peer.account)) return;
      v.avatar?.root.removeFromParent();
      v.avatar?.dispose();
      v.char = v.peer.info.c;
      v.gun = v.peer.info.gun;
      v.avatar = new HuntAvatar(model, id, makeGun(GUNS[v.gun]!.model, this.app.kit));
      this.app.base.root.add(v.avatar.root);
      v.avatar.setCarry(!!v.carry);
      if (v.peer.info.c !== v.char) this.rebuildAvatar(v);
    }).catch(() => { v.loading = false; });
  }

  /** 그 사람 울타리 동물: 바뀌었을 때만 다시 */
  private rebuildPen(v: View): void {
    v.penKey = v.peer.info.d;
    for (const a of v.pen) { this.app.baseCrowd.remove(a.h); a.tag.remove(); }
    v.pen = [];
    for (const slot of decodePen(v.peer.info.d) ?? []) {
      const [x, z] = this.spot(v.peer.seat);
      const tag = el('div', 'pen-tag outline');
      const size = slot.size !== 'normal' ? `<div class="sz">${t(`size.${slot.size}`)}</div>` : '';
      const mut = slot.mutation !== 'none' ? `<div class="mu">${t(`mut.${slot.mutation}`)}</div>` : '';
      tag.innerHTML = `${mut}<div>${t(`animal.${slot.animal}`)}</div>${size}<div class="inc">${t('hud.perSec', { n: formatNum(slotIncome(slot, v.peer.info.f)) })}</div>`;
      this.layer.append(tag);
      v.pen.push({ h: this.app.baseCrowd.add(slot.animal, slot.mutation), slot, x, z, tx: x, tz: z, yaw: Math.random() * 6, pause: Math.random() * 2, tag });
    }
  }

  private spot(seat: number): [number, number] {
    const p = PLOT_LOCAL.pen;
    const w = plotToWorld(seat, p.x + (Math.random() * 2 - 1) * (p.hx - 1.2), p.z + (Math.random() * 2 - 1) * (p.hz - 1.2));
    return [w.x, w.z];
  }

  update(dt: number): void {
    const app = this.app;
    const base = app.place === 'base';
    this.layer.hidden = !base;
    const cam = app.stage.camera;
    const W = innerWidth, H = innerHeight;
    const renderTime = performance.now() - HUB_TIMING.interpDelayMs;
    for (const v of this.views.values()) {
      // 위치 보간
      if (v.peer.buffer.sample(renderTime, _s)) {
        // 사격 중인 사람은 모두 같은 자리(협곡 가운데 출발선)에 서서 겹침 → 자리 번호대로 출발선을 따라 나란히 (사용자 2026-12-03)
        if (v.peer.info.s === 'range') { _s.x = rangeSpotX(v.peer.seat); _s.z = -8.6; _s.yaw = 0; _s.vx = 0; _s.vz = 0; }
        v.pos.set(_s.x, 0, _s.z);
        v.yaw = _s.yaw;
        v.vel.set(_s.vx, 0, _s.vz);
      }
      // 훈련 중이면 과녁이 뒤로 물러나고, 그 사람 공격 속도로 +N이 과녁 위에 뜸 (참고작: 남이 쏘는 것도 보임)
      const training = v.peer.info.s === 'training';
      let kick = 0;
      if (v.target) {
        const d = layoutFor(v.peer.seat).dummy;
        v.trainK += ((training ? 1 : 0) - v.trainK) * Math.min(1, dt * 4);
        v.target.position.set(d.x - d.dx * 3 * v.trainK, 0, d.z - d.dz * 3 * v.trainK);
        // 책상: 두 손 총이면 솟아오름 (사용자 2026-12-03 "훈련 책상이 남한테 안 보임")
        const deskOn = v.trainK > 0.01 && GUNS[v.peer.info.gun]?.hands !== 1;
        // 총이 바뀌면 그 총의 책상으로 다시 (좋은 총일수록 크고 화려함)
        if (v.desk && v.deskGun !== v.peer.info.gun) { v.desk.removeFromParent(); v.desk = null; }
        if (deskOn && !v.desk) {
          v.deskGun = v.peer.info.gun;
          v.desk = makeTrainDesk(v.deskGun);
          v.desk.position.set(d.x + d.dx * d.seat, 0, d.z + d.dz * d.seat);
          v.desk.rotation.y = Math.atan2(d.dx, d.dz);
          app.base.root.add(v.desk);
        }
        if (v.desk) {
          v.desk.visible = deskOn;
          v.desk.scale.set(1, Math.max(0.001, Math.min(1, v.trainK * 1.05)), 1);
        }
        if (training) {
          v.shotT -= dt;
          if (v.shotT <= 0) {
            v.shotT = 0.33;
            v.shake = 1;
            kick = 1;
            const gain = (GUNS[v.peer.info.gun]?.rangePerShot ?? 1) * targetMult(v.peer.info.tt ?? 0);
            if (base) app.floats.show(`+${formatNum(gain)}`, _v.set(v.target.position.x, 2.6, v.target.position.z), 'train', 'target');
          }
          v.yaw = Math.atan2(v.target.position.x - v.pos.x, v.target.position.z - v.pos.z);
        }
        if (v.robot && v.shake > 0) { v.shake = Math.max(0, v.shake - dt * 3); v.robot.rotation.x = -Math.sin(v.shake * Math.PI) * 0.25 * v.shake; }
      }
      if (v.avatar) {
        const show = app.place !== 'range' && app.place !== 'reveal';
        v.avatar.root.visible = show;
        // 훈련 + 두 손 총이면 견착 (나와 같은 자세)
        const want = training ? 1 : 0;
        v.shoulder += (want - v.shoulder) * Math.min(1, dt * 6);
        v.avatar.update(dt, v.pos, v.yaw, v.vel, kick * 0.05, null, v.shoulder);
        if (v.carry) {
          if (show) placeCarried(app.baseCrowd, v.carry.h, v.carry.slot, v.avatar, v.yaw, app.kit);
          else app.baseCrowd.setTransform(v.carry.h, 0, -50, 0, 0, 0.0001);
        }
      }
      // 울타리 동물 (내 PenView와 같은 어슬렁)
      for (const a of v.pen) {
        if (a.pause > 0) {
          a.pause -= dt;
          app.baseCrowd.setMoving(a.h, 0);
          if (a.pause <= 0) [a.tx, a.tz] = this.spot(v.peer.seat);
        } else {
          const dx = a.tx - a.x, dz = a.tz - a.z, d = Math.hypot(dx, dz);
          if (d < 0.1) a.pause = 1.5 + Math.random() * 3;
          else { const st = Math.min(d, dt * 1.1); a.x += (dx / d) * st; a.z += (dz / d) * st; a.yaw = Math.atan2(dx, dz); }
          app.baseCrowd.setMoving(a.h, a.pause > 0 ? 0 : 1);
        }
        const sc = bodyScale(a.slot.animal, a.slot.size);
        app.baseCrowd.setTransform(a.h, a.x, 0, a.z, a.yaw, sc);
        if (base) app.rarityFx.add(a.x, a.z, sc, a.slot.animal, a.slot.mutation);
        // 이름표: 기지에서 카메라 35m 안일 때만 (멀리 있는 울타리까지 다 띄우면 화면이 지저분)
        if (!base || cam.position.distanceTo(_v.set(a.x, 0, a.z)) > 35) { a.tag.style.display = 'none'; continue; }
        _v.set(a.x, 1.5 * sc + 0.4, a.z);
        const hidden = app.base.occluded(cam.position, _v);
        _v.project(cam);
        if (_v.z >= 1 || hidden) { a.tag.style.display = 'none'; continue; }
        a.tag.style.display = '';
        a.tag.style.transform = `translate(${(_v.x * 0.5 + 0.5) * W}px, ${(-_v.y * 0.5 + 0.5) * H}px) translate(-50%, -100%)`;
      }
      if (!base) continue;
      // 이름표 (캐릭터 머리 위)
      _v.set(v.pos.x, 1.5, v.pos.z).project(cam);
      let on = _v.z < 1;
      v.plate.style.display = on ? '' : 'none';
      if (on) v.plate.style.transform = `translate(${(_v.x * 0.5 + 0.5) * W}px, ${(-_v.y * 0.5 + 0.5) * H}px) translate(-50%, -100%)`;
      // 자리 배지 (울타리 위): 얼굴 + 닉네임 + 초당 수익
      setText(v.badgeInc, t('hud.perSec', { n: formatNum(v.peer.info.pw) }));
      setBestFace(v.badgeImg, v.pen, v.peer.info.f, packUrl(`chars/${v.peer.info.c}`) ?? `${import.meta.env.BASE_URL}ui/chars/${v.peer.info.c}.webp`);
      const pc = plotToWorld(v.peer.seat, PLOT_LOCAL.pen.x, PLOT_LOCAL.pen.z);
      _v.set(pc.x, 7.5, pc.z).project(cam);
      on = _v.z < 1;
      v.badge.style.display = on ? '' : 'none';
      if (on) v.badge.style.transform = `translate(${(_v.x * 0.5 + 0.5) * W}px, ${(-_v.y * 0.5 + 0.5) * H}px) translate(-50%, -100%)`;
    }
  }
}
