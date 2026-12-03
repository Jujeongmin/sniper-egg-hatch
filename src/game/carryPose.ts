/**
 * 동물 안고 걷기 자세 (나·다른 유저 공용): 실제 크기, 큰 동물은 앞으로 내밀고 바닥에 박히지 않게 들어 올림.
 * 반환 = 쓴 크기 배율. 매 프레임 호출 (새 객체 없음).
 */
import * as THREE from 'three';
import { animalGeometry, ANIMAL_WORLD_SCALE, bodyScale, type AnimalCrowd, type AnimalHandle } from '../models/brickModel';
import type { HuntAvatar } from '../player/HuntAvatar';
import type { PenSlot } from '../sim/state.ts';
import type { BrickName, KitModel } from '../world/kit';

const _v = new THREE.Vector3();

export function placeCarried(crowd: AnimalCrowd, h: AnimalHandle, slot: PenSlot, avatar: HuntAvatar, yaw: number, kit: Record<BrickName, KitModel>): number {
  const r = avatar.carryPoint(_v);
  const bs = animalGeometry(slot.animal, kit).boundingSphere!;
  const fit = Math.max(bodyScale(slot.animal, slot.size), (r * 1.3) / (bs.radius * ANIMAL_WORLD_SCALE));
  const k = fit * ANIMAL_WORLD_SCALE, cy = Math.cos(yaw), sy = Math.sin(yaw);
  const R = bs.radius * k;
  const fwd = Math.max(0, R - r * 1.3) * 0.75;
  _v.x += sy * fwd; _v.z += cy * fwd;
  _v.y = Math.max(_v.y, R * 0.8 + 0.05);
  crowd.setTransform(h, _v.x - (bs.center.x * cy + bs.center.z * sy) * k, _v.y - bs.center.y * k, _v.z - (-bs.center.x * sy + bs.center.z * cy) * k, yaw, fit);
  crowd.setMoving(h, 0);
  return fit;
}
