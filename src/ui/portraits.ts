/**
 * 동물 초상 굽기: 브릭 동물을 오프스크린 렌더러로 한 장씩 그려 dataURL (처음 한 번, 64장).
 * 끝나면 renderer.dispose() + forceContextLoss() (WebGL 컨텍스트 수 제한). 못 잡은 동물은 CSS로 검게 (.sil).
 */
import * as THREE from 'three';
import { animalGeometry, hasAnimalModel } from '../models/brickModel';
import { ANIMALS } from '../sim/content.ts';
import type { BrickName, KitModel } from '../world/kit';

let cache: Map<string, string> | null = null;

export function animalPortraits(kit: Record<BrickName, KitModel>): Map<string, string> {
  if (cache) return cache;
  const W = 160, H = 160;
  const canvas = document.createElement('canvas');
  const r = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, preserveDrawingBuffer: true });
  r.setSize(W, H, false);
  r.outputColorSpace = THREE.SRGBColorSpace;
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight('#ffffff', '#8899aa', 2.3));
  const sun = new THREE.DirectionalLight('#ffffff', 1.5);
  sun.position.set(2, 3, 3);
  scene.add(sun);
  const cam = new THREE.PerspectiveCamera(32, 1, 0.01, 20);
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55 });
  const out = new Map<string, string>();
  const box = new THREE.Box3();
  const c = new THREE.Vector3(), sz = new THREE.Vector3();
  for (const a of ANIMALS) {
    if (!hasAnimalModel(a.model)) continue;
    const mesh = new THREE.Mesh(animalGeometry(a.model, kit), mat);
    mesh.rotation.y = 0.6;
    scene.add(mesh);
    box.setFromObject(mesh);
    box.getCenter(c);
    box.getSize(sz);
    const d = Math.max(sz.x, sz.y, sz.z) * 2.1;
    cam.position.set(c.x + d * 0.15, c.y + d * 0.25, c.z + d);
    cam.lookAt(c);
    r.render(scene, cam);
    out.set(a.id, canvas.toDataURL('image/png'));
    scene.remove(mesh); // 지오메트리는 종 캐시 공유 → dispose 안 함
  }
  mat.dispose();
  r.dispose();
  r.forceContextLoss();
  cache = out;
  return out;
}
