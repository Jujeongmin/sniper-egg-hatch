import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { CHARACTERS, type CharacterId } from '../config/characters';

export interface LoadedModel {
  /** 원본 장면 (공유: SkeletonUtils.clone으로 복제해서 쓰고 dispose하지 않음) */
  scene: THREE.Object3D;
  clips: THREE.AnimationClip[];
}

const loader = new GLTFLoader();
const chars = new Map<CharacterId, Promise<LoadedModel>>();

/** 캐릭터 GLB 받기 (한 번만, 실패하면 다음에 다시) */
export function loadCharacter(id: CharacterId): Promise<LoadedModel> {
  let p = chars.get(id);
  if (p) return p;
  p = loader.loadAsync(CHARACTERS[id].file).then((g) => {
    if (!g.scene.getObjectByProperty('type', 'SkinnedMesh')) throw new Error(`캐릭터 ${id}: SkinnedMesh 없음`);
    return { scene: g.scene, clips: g.animations };
  });
  p.catch(() => chars.delete(id));
  chars.set(id, p);
  return p;
}
