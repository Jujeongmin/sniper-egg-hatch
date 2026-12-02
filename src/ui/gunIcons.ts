/**
 * 총 그림 굽기: 브릭 총을 작은 오프스크린 렌더러로 한 장씩 그려 dataURL로 (처음 한 번).
 * 끝나면 renderer.dispose() + forceContextLoss() (WebGL 컨텍스트 수 제한, 메모리 체크리스트).
 * 모델이 아직 없는 총(M3)은 첫 총 모양을 검은 실루엣으로.
 */
import * as THREE from 'three';
import { gunGeometry, hasGunModel } from '../models/brickModel';
import { GUNS } from '../sim/content.ts';
import type { BrickName, KitModel } from '../world/kit';

let cache: string[] | null = null;

export function gunIcons(kit: Record<BrickName, KitModel>): string[] {
  if (cache) return cache;
  const W = 256, H = 196;
  const canvas = document.createElement('canvas');
  const r = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, preserveDrawingBuffer: true });
  r.setSize(W, H, false);
  r.outputColorSpace = THREE.SRGBColorSpace;
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight('#ffffff', '#8899aa', 2.2));
  const sun = new THREE.DirectionalLight('#ffffff', 1.6);
  sun.position.set(2, 3, 2);
  scene.add(sun);
  const cam = new THREE.PerspectiveCamera(30, W / H, 0.1, 10);
  cam.position.set(1.6, 0.5, 0);
  cam.lookAt(0, 0, 0);
  const colorMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5 });
  const blackMat = new THREE.MeshBasicMaterial({ color: '#1b2036' });
  const out: string[] = [];
  for (const g of GUNS) {
    const has = hasGunModel(g.model);
    const mesh = new THREE.Mesh(gunGeometry(has ? g.model : GUNS[0]!.model, kit), has ? colorMat : blackMat);
    mesh.rotation.set(0.25, 0, 0.15);
    scene.add(mesh);
    r.render(scene, cam);
    out.push(canvas.toDataURL('image/png'));
    scene.remove(mesh); // 지오메트리는 총 캐시 공유 → dispose 안 함
  }
  colorMat.dispose();
  blackMat.dispose();
  r.dispose();
  r.forceContextLoss();
  cache = out;
  return out;
}
