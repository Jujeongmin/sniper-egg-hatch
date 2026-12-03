/** 개발용 모델 보기: 동물 전부(걷기/서기 전환) + 총 전부 */
import * as THREE from 'three';
import { Stage3D } from '../core/Stage3D';
import { loadBricks } from '../world/kit';
import { ANIMALS, GUNS } from '../sim/content.ts';
import { AnimalCrowd, hasAnimalModel, hasGunModel, makeGun } from './brickModel';

const stage = new Stage3D(document.getElementById('view') as HTMLCanvasElement);
const kit = await loadBricks();
const ground = new THREE.Mesh(new THREE.PlaneGeometry(80, 80), new THREE.MeshStandardMaterial({ color: '#7cd35a' }));
ground.rotation.x = -Math.PI / 2;
ground.receiveShadow = true;
stage.scene.add(ground);
const crowd = new AnimalCrowd(kit);
stage.scene.add(crowd.root);
const gold = new URLSearchParams(location.search).has('gold');
const one = new URLSearchParams(location.search).get('gun');
// ?from=64 = 그 번호부터 (새로 넣은 지역만 볼 때)
// ?grid = 4×2 고정 카메라 (지역 하나 8마리를 비스듬히 앞에서), ?n=8 = 몇 마리
const qs = new URLSearchParams(location.search);
const grid = qs.has('grid');
// ?compare=deer,bunny,badger = 위 줄 지금 모델, 아래 줄 작은 브릭 시험 모델 (<id>_fine)
const compare = qs.get('compare')?.split(',') ?? null;
const list = compare
  ? [...compare.map((id) => ({ model: id })), ...compare.map((id) => ({ model: `${id}_fine` }))].filter((a) => hasAnimalModel(a.model))
  : ANIMALS.filter((a) => hasAnimalModel(a.model)).slice(Number(qs.get('from') ?? 0)).slice(0, Number(qs.get('n') ?? 999));
const handles = (one !== null ? [] : list).map((a, i) => {
  const h = crowd.add(a.model, gold ? 'gold' : 'none');
  if (compare) crowd.setTransform(h, (i % compare.length) * 3.4 - (compare.length - 1) * 1.7, 0, Math.floor(i / compare.length) * 4.2, Number(qs.get('yaw') ?? 0.9), 1.4);
  else if (grid) crowd.setTransform(h, (i % 4) * 3.2 - 4.8, 0, Math.floor(i / 4) * -4.5, 0.6, 1.4);
  else crowd.setTransform(h, (i % 6) * 2.6 - 6.5, 0, Math.floor(i / 6) * -3, 0.5, 1);
  return h;
});
const gunMode = new URLSearchParams(location.search).has('guns');
GUNS.filter((g) => !grid && !compare && hasGunModel(g.model)).forEach((g, i) => {
  const m = makeGun(g.model, kit);
  if (one !== null) {
    m.visible = String(i) === one;
    m.scale.setScalar(7);
    m.position.set(0, 3, 0);
    m.rotation.set(0.1, -Math.PI / 2 + 0.35, 0);
  } else if (gunMode) {
    m.scale.setScalar(2.4);
    m.position.set((i % 3) * 2.8 - 2.8, 4.6 - Math.floor(i / 3) * 1.15, 0);
    m.rotation.y = -Math.PI / 2;
  } else {
    m.position.set(i * 1.4 - 1.4, 1, 3);
    m.rotation.y = Math.PI / 2;
  }
  stage.scene.add(m);
});
let moving = 0;
addEventListener('pointerdown', () => { moving = 1 - moving; for (const h of handles) crowd.setMoving(h, moving); });
let t = 0;
stage.onFrame((dt) => {
  if (one !== null) { stage.camera.position.set(0, 3.6, 8); stage.camera.lookAt(0, 3, 0); return; }
  if (gunMode) { stage.camera.position.set(0, 2.9, 9); stage.camera.lookAt(0, 2.9, 0); return; }
  AnimalCrowd.tick(dt);
  if (compare) { stage.camera.position.set(0, 3.4, 9.6); stage.camera.lookAt(0, 1.3, 2.4); return; }
  if (grid) { const row = list.length <= 4; stage.camera.position.set(0.6, row ? 3.4 : 4.2, row ? 9.5 : 8.5); stage.camera.lookAt(0, row ? 1 : 0.9, row ? 0 : -2.2); return; }
  t += dt * 0.2;
  stage.camera.position.set(Math.sin(t) * 13, 6, Math.cos(t) * 13 - 2);
  stage.camera.lookAt(0, 0.8, -2);
});
stage.start();
(window as unknown as { __info: unknown }).__info = () => stage.renderer.info;
