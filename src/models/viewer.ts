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
const list = ANIMALS.filter((a) => hasAnimalModel(a.model));
const handles = list.map((a, i) => {
  const h = crowd.add(a.model, gold ? 'gold' : 'none');
  crowd.setTransform(h, (i % 6) * 2.6 - 6.5, 0, Math.floor(i / 6) * -3, 0.5, 1);
  return h;
});
GUNS.filter((g) => hasGunModel(g.model)).forEach((g, i) => {
  const m = makeGun(g.model, kit);
  m.position.set(i * 1.4 - 1.4, 1, 3);
  m.rotation.y = Math.PI / 2;
  stage.scene.add(m);
});
let moving = 0;
addEventListener('pointerdown', () => { moving = 1 - moving; for (const h of handles) crowd.setMoving(h, moving); });
let t = 0;
stage.onFrame((dt) => {
  t += dt * 0.2;
  AnimalCrowd.tick(dt);
  stage.camera.position.set(Math.sin(t) * 13, 6, Math.cos(t) * 13 - 2);
  stage.camera.lookAt(0, 0.8, -2);
});
stage.start();
(window as unknown as { __info: unknown }).__info = () => stage.renderer.info;
