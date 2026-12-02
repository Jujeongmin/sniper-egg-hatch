import * as THREE from 'three';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { LoadedModel } from '../assets/loadAssets';
import type { CharacterId } from '../config/characters';
import { SNIPER_MOUNT } from '../config/weapons';
import { PlayerAvatar, type AvatarFrame } from './PlayerAvatar';

const RUN_FROM = 4.5;

/** 플레이어 캐릭터 + 손에 든 총 (총 모델은 브릭 모델 root, 바꾸면 setGun) */
export class HuntAvatar {
  readonly root: THREE.Group;
  private readonly avatar: PlayerAvatar;
  private gun: THREE.Object3D;
  private readonly frame: AvatarFrame;

  constructor(src: LoadedModel, char: CharacterId, gun: THREE.Object3D) {
    this.gun = gun;
    this.avatar = new PlayerAvatar(SkeletonUtils.clone(src.scene), src.clips, gun, SNIPER_MOUNT, char);
    this.root = this.avatar.root;
    this.frame = {
      dt: 0, feet: new THREE.Vector3(), bodyYaw: 0, aimDir: new THREE.Vector3(0, 0, 1), pitch: 0,
      mode: 'ground', grounded: true, sprinting: false, velocity: new THREE.Vector3(),
      justJumped: false, justLanded: false, landedAirTime: 0, dead: false, strafing: false,
      weaponKick: 0, weaponRaise: 1, reloadProgress: 0,
    };
  }

  /** 손에 든 총 보이기/숨기기 (던져 받기 연출) */
  setGunVisible(v: boolean): void {
    this.gun.visible = v;
  }

  setGun(model: THREE.Object3D): void {
    const old = this.gun;
    this.avatar.setWeapon(model, SNIPER_MOUNT);
    this.avatar.releaseWeapon(old);
    this.gun = model;
  }

  /** aimDir가 null이면 몸 방향 앞으로 */
  update(dt: number, pos: THREE.Vector3, yaw: number, velocity: THREE.Vector3, kick = 0, aimDir: THREE.Vector3 | null = null): void {
    const f = this.frame;
    f.dt = dt;
    f.feet.copy(pos);
    f.bodyYaw = yaw;
    f.velocity.copy(velocity);
    f.sprinting = Math.hypot(velocity.x, velocity.z) > RUN_FROM;
    f.weaponKick = kick;
    if (aimDir) {
      f.aimDir.copy(aimDir);
      f.pitch = Math.asin(THREE.MathUtils.clamp(aimDir.y, -1, 1));
      f.strafing = true;
    } else {
      f.aimDir.set(Math.sin(yaw), 0, Math.cos(yaw));
      f.pitch = -0.1;
      f.strafing = false;
    }
    this.avatar.update(f);
  }

  getMuzzle(out: THREE.Vector3): void {
    this.avatar.getMuzzle(out);
  }

  dispose(): void {
    this.avatar.dispose();
  }
}
