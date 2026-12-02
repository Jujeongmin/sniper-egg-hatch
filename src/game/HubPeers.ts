/**
 * 다른 플레이어 표시 (Dazepop Rush LobbyPeers를 이 게임에 맞게): 캐릭터(총 든 모습) + 이름표, 그 사람 자리 위 얼굴 배지(닉네임·초당 수익),
 * 그 사람 울타리 안을 돌아다니는 동물. 위치는 HubBuffer로 280ms 늦춰 보간.
 * 메모리: 아바타 dispose(스켈레톤·복제 재질), 동물은 baseCrowd 인스턴스 remove, DOM은 remove.
 */
import * as THREE from 'three';
import { loadCharacter } from '../assets/loadAssets';
import { asCharacterId } from '../config/characters';
import { t } from '../i18n/i18n';
import { makeGun, SIZE_SCALE, speciesScale, type AnimalHandle } from '../models/brickModel';
import type { HubPeer } from '../net/HubClient';
import type { HubSample } from '../net/hubBuffer';
import { decodePen, HUB_TIMING } from '../net/shared/hub.ts';
import { safeDisplayNick } from '../net/shared/nickFilter.ts';
import { GUNS } from '../sim/content.ts';
import { formatNum } from '../sim/format.ts';
import type { PenSlot } from '../sim/state.ts';
import { HuntAvatar } from '../player/HuntAvatar';
import { el, setText } from '../ui/dom';
import { packUrl } from '../ui/uiPack';
import type { GameApp } from './GameApp';
import { PLOT_LOCAL, plotToWorld } from './layout';

interface PenAnimal { h: AnimalHandle; slot: PenSlot; x: number; z: number; tx: number; tz: number; yaw: number; pause: number }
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
    const badge = el('div', 'plot-badge');
    const badgeImg = el('img');
    badgeImg.alt = '';
    const badgeInc = el('div', 'inc outline');
    badge.append(badgeImg, el('div', 'nick outline'), badgeInc);
    this.layer.append(plate, badge);
    const v: View = {
      peer: p, avatar: null, char: '', gun: -1, plate, badge, badgeImg, badgeInc, penKey: '', pen: [],
      pos: new THREE.Vector3(0, 0, -20), yaw: 0, vel: new THREE.Vector3(), loading: false,
    };
    this.views.set(p.account, v);
    this.change(p);
  }

  change(p: HubPeer): void {
    const v = this.views.get(p.account);
    if (!v) return;
    v.peer = p;
    const name = safeDisplayNick(p.nick) || t('peer.player');
    (v.badge.children[1] as HTMLElement).textContent = name;
    v.badgeImg.src = packUrl(`chars/${p.info.c}`) ?? `${import.meta.env.BASE_URL}ui/chars/${p.info.c}.webp`;
    setText(v.plate, name);
    if (p.info.c !== v.char) this.rebuildAvatar(v);
    else if (p.info.gun !== v.gun && v.avatar) { v.gun = p.info.gun; v.avatar.setGun(makeGun(GUNS[p.info.gun]!.model, this.app.kit)); }
    if (p.info.d !== v.penKey) this.rebuildPen(v);
  }

  leave(account: string): void {
    const v = this.views.get(account);
    if (!v) return;
    v.avatar?.root.removeFromParent();
    v.avatar?.dispose();
    for (const a of v.pen) this.app.baseCrowd.remove(a.h);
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
      if (v.peer.info.c !== v.char) this.rebuildAvatar(v);
    }).catch(() => { v.loading = false; });
  }

  /** 그 사람 울타리 동물: 바뀌었을 때만 다시 */
  private rebuildPen(v: View): void {
    v.penKey = v.peer.info.d;
    for (const a of v.pen) this.app.baseCrowd.remove(a.h);
    v.pen = [];
    for (const slot of decodePen(v.peer.info.d) ?? []) {
      const [x, z] = this.spot(v.peer.seat);
      v.pen.push({ h: this.app.baseCrowd.add(slot.animal, slot.mutation), slot, x, z, tx: x, tz: z, yaw: Math.random() * 6, pause: Math.random() * 2 });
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
        v.pos.set(_s.x, 0, _s.z);
        v.yaw = _s.yaw;
        v.vel.set(_s.vx, 0, _s.vz);
      }
      if (v.avatar) v.avatar.update(dt, v.pos, v.yaw, v.vel);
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
        app.baseCrowd.setTransform(a.h, a.x, 0, a.z, a.yaw, SIZE_SCALE[a.slot.size] * speciesScale(a.slot.animal));
      }
      if (!base) continue;
      // 이름표 (캐릭터 머리 위)
      _v.set(v.pos.x, 2.3, v.pos.z).project(cam);
      let on = _v.z < 1;
      v.plate.style.display = on ? '' : 'none';
      if (on) v.plate.style.transform = `translate(${(_v.x * 0.5 + 0.5) * W}px, ${(-_v.y * 0.5 + 0.5) * H}px) translate(-50%, -100%)`;
      // 자리 배지 (울타리 위): 얼굴 + 닉네임 + 초당 수익
      setText(v.badgeInc, t('hud.perSec', { n: formatNum(v.peer.info.pw) }));
      const pc = plotToWorld(v.peer.seat, PLOT_LOCAL.pen.x, PLOT_LOCAL.pen.z);
      _v.set(pc.x, 7.5, pc.z).project(cam);
      on = _v.z < 1;
      v.badge.style.display = on ? '' : 'none';
      if (on) v.badge.style.transform = `translate(${(_v.x * 0.5 + 0.5) * W}px, ${(-_v.y * 0.5 + 0.5) * H}px) translate(-50%, -100%)`;
    }
  }
}
