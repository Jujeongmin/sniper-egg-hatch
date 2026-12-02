import * as THREE from 'three';
import { BrickBatch, type BrickName, type KitModel } from '../world/kit';
import { BASE_LAYOUT as L } from './layout';

/** 기지 구조물 스케일: 동물과 같은 배율 (스터드 ≈ 0.32m) */
export const BUILD_SCALE = 4;
const STUD = 0.079 * BUILD_SCALE;
const BRICK_H = 0.096 * BUILD_SCALE;

/** 기지: 바닥, 울타리, 훈련 표적, 사격장 문, 총 상점 가판대. 정적 브릭은 BrickBatch 하나 */
export class BaseScene {
  readonly root = new THREE.Group();
  /** 훈련 표적 몸통 (맞으면 흔들림) */
  readonly dummyBody = new THREE.Group();
  private dummyShake = 0;
  private readonly owned: Array<{ dispose(): void }> = [];

  constructor(kit: Record<BrickName, KitModel>) {
    // 바깥 풀밭은 고리 (안쪽 기지 판과 겹치지 않게: 같은 높이 평면 두 장이 겹치면 Z-파이팅)
    const ground = new THREE.Mesh(new THREE.RingGeometry(L.walkRadius, L.walkRadius + 60, 64, 1), new THREE.MeshStandardMaterial({ color: '#86d65f' }));
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    this.root.add(ground);
    this.owned.push(ground.geometry, ground.material as THREE.Material);
    // 기지 바닥판 (밝은 원)
    const pad = new THREE.Mesh(new THREE.CircleGeometry(L.walkRadius, 64), new THREE.MeshStandardMaterial({ color: '#a4e27a' }));
    pad.rotation.x = -Math.PI / 2;
    pad.receiveShadow = true;
    this.root.add(pad);
    this.owned.push(pad.geometry, pad.material as THREE.Material);

    const b = new BrickBatch();
    const add = (name: BrickName, x: number, y: number, z: number, color: string, rot = 0): void => b.add(name, x, y, z, color, rot, BUILD_SCALE);
    // 울타리: 둘레에 1x4 브릭 두 줄 + 모서리 기둥
    const p = L.pen;
    const fenceColor = ['#ffffff', '#ffd6a5'];
    const len = 4 * STUD;
    for (let row = 0; row < 2; row++) {
      for (let x = p.x - p.hx + len / 2; x <= p.x + p.hx - len / 2 + 0.01; x += len) {
        add('brick-1x4', x, row * BRICK_H, p.z - p.hz, fenceColor[row]!);
        if (Math.abs(x - p.x) > len) add('brick-1x4', x, row * BRICK_H, p.z + p.hz, fenceColor[row]!); // 앞쪽 가운데는 입구
      }
      for (let z = p.z - p.hz + len / 2; z <= p.z + p.hz - len / 2 + 0.01; z += len) {
        add('brick-1x4', p.x - p.hx, row * BRICK_H, z, fenceColor[row]!, Math.PI / 2);
        add('brick-1x4', p.x + p.hx, row * BRICK_H, z, fenceColor[row]!, Math.PI / 2);
      }
    }
    for (const [cx, cz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) {
      for (let i = 0; i < 3; i++) add('round-1x1', p.x + cx * p.hx, i * BRICK_H, p.z + cz * p.hz, '#ff6b6b');
    }
    // 사격장 문: 기둥 두 개 + 위 가로대
    const g = L.gate;
    for (const side of [-1, 1]) for (let i = 0; i < 9; i++) add('brick-2x2', g.x + side * 2.2, i * BRICK_H, g.z, i % 2 ? '#ffd34d' : '#ff8a5b');
    for (let x = -2.2; x <= 2.21; x += 4 * STUD) add('brick-2x4', g.x + x, 9 * BRICK_H, g.z, '#7cc4ff');
    // 총 상점 가판대: 카운터 + 기둥 + 지붕
    const s = L.shop;
    for (let x = -1.5; x <= 1.51; x += 4 * STUD) { add('brick-2x4', s.x + x, 0, s.z, '#c68b59'); add('brick-2x4', s.x + x, BRICK_H, s.z, '#c68b59'); add('brick-2x4', s.x + x, BRICK_H * 2, s.z, '#8b5a2b'); }
    for (const side of [-1, 1]) for (let i = 0; i < 7; i++) add('round-1x1', s.x + side * 1.8, i * BRICK_H, s.z - 0.8, '#ffffff');
    for (let x = -2; x <= 2.01; x += 2 * STUD) add('slope-2x4', s.x + x, 7 * BRICK_H, s.z - 0.6, Math.round((x + 2) / (2 * STUD)) % 2 ? '#ff6b6b' : '#ffffff', 0);
    // 훈련 표적 받침
    const d = L.dummy;
    // 받침: 2x4 판 두 장 + 다리 기둥
    add('brick-2x4', d.x, 0, d.z, '#6b4a2b');
    add('brick-2x2', d.x, BRICK_H, d.z, '#8b5a2b');
    add('round-1x1', d.x, 2 * BRICK_H, d.z, '#8b5a2b');
    // 훈련 책상 (앉는 자리 앞)
    for (const dx of [-0.65, 0.65]) add('brick-2x2', d.x + dx, 0, d.z + d.seat - 1.1, '#c68b59');
    add('brick-2x4', d.x, BRICK_H, d.z + d.seat - 1.1, '#e07a3f');
    const batch = b.build(kit);
    this.root.add(batch);
    // 표적 몸통 (흔들리게 따로)
    const tb = new BrickBatch();
    // 과녁판: 브릭을 세워 쌓은 7×7 픽셀 과녁 (앞 = +z, 플레이어 쪽). 가운데부터 노랑·빨강·흰·빨강·흰 고리
    const TS = BUILD_SCALE * 0.65, TSTUD = 0.079 * TS, TH = 0.096 * TS;
    const RINGS = ['#ffd34d', '#ff4d55', '#ffffff', '#ff4d55', '#ffffff'];
    for (let row = 0; row < 7; row++) {
      for (let col = 0; col < 7; col++) {
        const dx = col - 3, dy = row - 3;
        const r = Math.round(Math.hypot(dx, dy * (TH / TSTUD)));
        if (r > 4) continue; // 모서리는 비워 둥글게
        tb.add('brick-1x2', dx * TSTUD, row * TH, 0, RINGS[Math.min(r, 4)]!, Math.PI / 2, TS);
      }
    }
    // 테두리 나무틀 + 뒤 받침대
    for (const side of [-1, 1]) for (let row = 1; row < 6; row++) tb.add('round-1x1', side * 4 * TSTUD, row * TH, -0.5 * TSTUD, '#8b5a2b', 0, TS);
    this.dummyBody.add(tb.build(kit));
    this.dummyBody.position.set(d.x, BRICK_H * 3, d.z);
    this.root.add(this.dummyBody);
  }

  /** 표적 맞음 → 흔들림 */
  hitDummy(): void {
    this.dummyShake = 1;
  }

  /** 표적 가운데 (숫자 팝업 자리) */
  dummyTop(out: THREE.Vector3): THREE.Vector3 {
    return out.set(L.dummy.x, BRICK_H * 8.5, L.dummy.z + 0.4);
  }

  update(dt: number): void {
    if (this.dummyShake > 0) {
      this.dummyShake = Math.max(0, this.dummyShake - dt * 3);
      // 맞으면 뒤로 젖혀졌다 흔들리며 돌아옴
      const k = this.dummyShake;
      this.dummyBody.rotation.x = -Math.sin(k * Math.PI) * 0.25 * k - Math.sin(k * 28) * 0.05 * k;
      this.dummyBody.rotation.z = Math.sin(k * 21) * 0.04 * k;
    }
  }

  dispose(): void {
    // BrickBatch InstancedMesh: 지오메트리·재질은 키트 공유 → 인스턴스 버퍼만
    this.root.traverse((o) => { if ((o as THREE.InstancedMesh).isInstancedMesh) (o as THREE.InstancedMesh).dispose(); });
    for (const r of this.owned) r.dispose();
    this.root.removeFromParent();
  }
}
