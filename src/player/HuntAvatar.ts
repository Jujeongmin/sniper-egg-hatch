import * as THREE from 'three';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { LoadedModel } from '../assets/loadAssets';
import type { CharacterId } from '../config/characters';
import { PISTOL_MOUNT, SNIPER_MOUNT, type WeaponMount } from '../config/weapons';
import { GUNS } from '../sim/content.ts';
import { PlayerAvatar, type AvatarFrame } from './PlayerAvatar';

const RUN_FROM = 4.5;

// ---------------- 둥근 손 (손가락 숨기고 공 모양 주먹) ----------------
// 손가락 본을 접어 넣고(크기 ~0) 손 본을 줄인 뒤, 손 색 공을 붙임. 공 지오메트리·재질은 캐릭터 색마다 공유 (dispose 안 함)
const FIST_R = 0.052;
const HAND_SHRINK = 0.4;
const FINGER_RE = /^(Index|Middle|Ring|Thumb)1_[LR]$/;
let fistGeo: THREE.SphereGeometry | null = null;
const fistMats = new Map<string, THREE.MeshStandardMaterial>();

/** 손(Hand_L + 손가락)에 묶인 정점들의 텍스처 평균색. 못 읽으면 살색 */
function handColor(model: THREE.Object3D): THREE.Color {
  const fallback = new THREE.Color(0xf5c8ac);
  let sm: THREE.SkinnedMesh | null = null;
  model.traverse((o) => { if (!sm && (o as THREE.SkinnedMesh).isSkinnedMesh) sm = o as THREE.SkinnedMesh; });
  const mesh = sm as THREE.SkinnedMesh | null;
  const mat = mesh?.material as THREE.MeshStandardMaterial | undefined;
  const img = mat?.map?.image as CanvasImageSource & { width: number; height: number } | undefined;
  const g = mesh?.geometry;
  if (!mesh || !img || !g?.attributes.uv || !g.attributes.skinIndex) return fallback;
  try {
    const bones = mesh.skeleton.bones;
    const want = new Set<number>();
    bones.forEach((b, i) => { if (b.name === 'Hand_L' || /^(Index|Middle|Ring|Thumb)d_L$/.test(b.name)) want.add(i); });
    const W = 64, H = 64;
    const cv = document.createElement('canvas');
    cv.width = W; cv.height = H;
    const cx = cv.getContext('2d', { willReadFrequently: true });
    if (!cx) return fallback;
    cx.drawImage(img, 0, 0, W, H);
    const data = cx.getImageData(0, 0, W, H).data;
    const si = g.attributes.skinIndex, sw = g.attributes.skinWeight!, uv = g.attributes.uv;
    const flip = mat!.map!.flipY;
    let r = 0, gg = 0, b = 0, n = 0;
    for (let v = 0; v < si.count; v++) {
      let w = 0;
      for (let k = 0; k < 4; k++) if (want.has(si.getComponent(v, k))) w += sw.getComponent(v, k);
      if (w < 0.8) continue;
      const px = Math.min(W - 1, Math.max(0, Math.floor(uv.getX(v) * W)));
      const py = Math.min(H - 1, Math.max(0, Math.floor((flip ? 1 - uv.getY(v) : uv.getY(v)) * H)));
      const o = (py * W + px) * 4;
      r += data[o]!; gg += data[o + 1]!; b += data[o + 2]!; n++;
    }
    cv.width = 0;
    if (n === 0) return fallback;
    return new THREE.Color().setRGB(r / n / 255, gg / n / 255, b / n / 255, THREE.SRGBColorSpace);
  } catch {
    return fallback;
  }
}

function roundHands(model: THREE.Object3D, char: string): void {
  // 공 가운데 = 손 본 자리 (총 손잡이가 주먹 가운데를 지나게 장착값 rightGrip = 손잡이 중심)
  let mat = fistMats.get(char);
  if (!mat) {
    mat = new THREE.MeshStandardMaterial({ color: handColor(model), roughness: 0.7 });
    fistMats.set(char, mat);
  }
  fistGeo ??= new THREE.SphereGeometry(FIST_R, 20, 14);
  model.traverse((o) => {
    if (!(o as THREE.Bone).isBone) return;
    if (FINGER_RE.test(o.name)) o.scale.setScalar(0.05);
    else if (o.name === 'Hand_L' || o.name === 'Hand_R') {
      o.scale.setScalar(HAND_SHRINK);
      const ball = new THREE.Mesh(fistGeo!, mat);
      ball.scale.setScalar(1 / HAND_SHRINK);
      ball.castShadow = true;
      o.add(ball);
    }
  });
}

/**
 * 브릭 총마다 장착값: 둥근 오른손 = 손잡이 중심, 왼손 = 총열 아래. 정렬 공간(Y 180° 돌림: x,z 부호 반대, 길이 1, 총구 +Z).
 * 손잡이 = 아래쪽 1/4 높이에 있는 뒤쪽 정점 평균, 왼손 = 손잡이 앞 0.25~0.45 구간 바닥 아래 (주먹 반지름만큼).
 */
const mountCache = new WeakMap<THREE.BufferGeometry, WeaponMount>();
export function brickGunMount(gun: THREE.Object3D): WeaponMount {
  const geo = (gun as THREE.Mesh).geometry as THREE.BufferGeometry | undefined;
  if (!geo?.attributes.position) return SNIPER_MOUNT;
  const hit = mountCache.get(geo);
  if (hit) return hit;
  const p = geo.attributes.position;
  let minY = Infinity, maxY = -Infinity;
  for (let i = 0; i < p.count; i++) { const y = p.getY(i); if (y < minY) minY = y; if (y > maxY) maxY = y; }
  const low = minY + (maxY - minY) * 0.25;
  let gx = 0, gy = 0, gz = 0, n = 0;
  for (let i = 0; i < p.count; i++) {
    const z = -p.getZ(i);
    if (p.getY(i) > low || z > 0.1) continue;
    gx -= p.getX(i); gy += p.getY(i); gz += z; n++;
  }
  if (n === 0) return SNIPER_MOUNT;
  gx /= n; gy /= n; gz /= n;
  // 손잡이 폭: 주먹을 손잡이 오른쪽 겉면에 붙임 (가운데에 두면 두꺼운 브릭 손잡이 속에 묻혀 손이 안 보임)
  let halfW = 0;
  for (let i = 0; i < p.count; i++) {
    if (p.getY(i) > low || -p.getZ(i) > 0.1) continue;
    halfW = Math.max(halfW, Math.abs(-p.getX(i) - gx));
  }
  let under = Infinity;
  for (let i = 0; i < p.count; i++) {
    const z = -p.getZ(i);
    if (z >= gz + 0.2 && z <= gz + 0.36) under = Math.min(under, p.getY(i));
  }
  if (!Number.isFinite(under)) under = gy + 0.05;
  const oneHand = GUNS.find((g) => g.model === gun.userData.gunId)?.hands === 1;
  const base = oneHand ? PISTOL_MOUNT : SNIPER_MOUNT;
  const scale = oneHand ? 0.4 : SNIPER_MOUNT.scale;
  const ballR = FIST_R / scale;
  const m: WeaponMount = {
    ...base,
    scale,
    fitAs: oneHand ? 'pistol' : 'sniper',
    // 권총은 한 손 (참고작: 오른팔로만 들고 다니고 쏨)
    leftHandIk: !oneHand,
    // 두 손 총 견착 (훈련 책상, 참고작): 오른손을 어깨 높이로 올림. adsBlend로 섞음
    // 몸 가운데(0.11)면 큰 머리·몸통에 가려 총이 안 보여서 오른쪽 바깥으로 뺌 (사용자 2026-12-03 "내 총이 보여야")
    // 권총은 훈련 때 오른팔을 앞으로 쭉 뻗어 겨눔 (사용자 2026-12-03 "총을 앞으로 안 내밀고 쏨")
    adsHoldOffset: (oneHand ? [0.26, 0.12, 0.42] : [0.24, 0.16, 0.3]) as [number, number, number],
    rightGrip: [gx - halfW - ballR * 0.25, gy, gz],
    supportGrip: [0, under - ballR * 0.6, gz + 0.28],
    muzzle: [0, (maxY + minY) / 2 + (maxY - minY) * 0.2, 0.5],
  };
  mountCache.set(geo, m);
  return m;
}

/** 플레이어 캐릭터 + 손에 든 총 (총 모델은 브릭 모델 root, 바꾸면 setGun) */
export class HuntAvatar {
  readonly root: THREE.Group;
  private readonly avatar: PlayerAvatar;
  private gun: THREE.Object3D;
  private readonly frame: AvatarFrame;

  constructor(src: LoadedModel, char: CharacterId, gun: THREE.Object3D) {
    this.gun = gun;
    this.avatar = new PlayerAvatar(SkeletonUtils.clone(src.scene), src.clips, gun, brickGunMount(gun), char);
    this.root = this.avatar.root;
    roundHands(this.root, char);
    this.avatar.handScale = HAND_SHRINK;
    this.avatar.applyMount();
    this.frame = {
      dt: 0, feet: new THREE.Vector3(), bodyYaw: 0, aimDir: new THREE.Vector3(0, 0, 1), pitch: 0,
      mode: 'ground', grounded: true, sprinting: false, velocity: new THREE.Vector3(),
      justJumped: false, justLanded: false, landedAirTime: 0, dead: false, strafing: false,
      weaponKick: 0, weaponRaise: 1, reloadProgress: 0,
    };
  }

  /** 동물을 두 팔로 안고 걷기 (총은 숨김). 안은 자리 = hugCenter, 크기 = hugRadius */
  setCarry(on: boolean): void {
    this.avatar.hug = on;
    this.gun.visible = !on;
  }

  carryPoint(out: THREE.Vector3): number {
    out.copy(this.avatar.hugCenter);
    return this.avatar.hugRadius;
  }

  /** 손에 든 총 보이기/숨기기 (던져 받기 연출) */
  setGunVisible(v: boolean): void {
    this.gun.visible = v;
  }

  setGun(model: THREE.Object3D): void {
    const old = this.gun;
    this.avatar.setWeapon(model, brickGunMount(model));
    this.avatar.releaseWeapon(old);
    this.gun = model;
  }

  /** aimDir가 null이면 몸 방향 앞으로 */
  /** shoulder = 견착 0..1 (두 손 총만, 장착값 adsHoldOffset) */
  update(dt: number, pos: THREE.Vector3, yaw: number, velocity: THREE.Vector3, kick = 0, aimDir: THREE.Vector3 | null = null, shoulder = 0): void {
    const f = this.frame;
    f.adsBlend = shoulder;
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
