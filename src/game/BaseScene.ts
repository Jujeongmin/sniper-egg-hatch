import * as THREE from 'three';
import { BrickBatch, type BrickName, type KitModel } from '../world/kit';
import { studGround } from '../world/studTexture';
import { BASE_LAYOUT as L, EDGE_Z, ENTRANCE, HUB, PLOT_LOCAL, PLOTS, plotToWorld, RANGE_Y } from './layout';

/** 기지 구조물 스케일: 동물과 같은 배율 (스터드 ≈ 0.32m) */
export const BUILD_SCALE = 4;
const STUD = 0.079 * BUILD_SCALE;
const BRICK_H = 0.096 * BUILD_SCALE;
/** 큰 구조물(언덕·아치·계단) 스케일: 스터드 ≈ 1.2m */
const BIG = 15;
const BIG_LEN = 0.318 * BIG;
const BIG_H = 0.096 * BIG;

/** 차분한 브릭 색 (원작처럼 너무 화려하지 않게) */
export const PALETTE = {
  grass: '#79b04f',
  path: '#c9b48a',
  hillA: '#8a5a3c',
  hillB: '#7a4e33',
  hillTop: '#6aa04a',
  hillTop2: '#5e9442',
  fence: '#e8dcc4',
  fence2: '#c9b08a',
  post: '#b5543c',
  wood: '#a0703f',
  woodDark: '#6e4a2a',
  stone: '#9aa0a8',
  stone2: '#868c95',
} as const;

/**
 * 기지 구역: 스터드 바닥, 가운데 길, 양옆·뒤 체크 브릭 언덕, 기지 자리 8칸(울타리), 내 자리 훈련 과녁,
 * 총 상점, 저격대 계단, 사냥터 입구 큰 아치. 정적 브릭은 BrickBatch 두 개(작은·큰 스케일).
 */
/** 흰 점선 원 텍스처 (고리 UV를 따라 끊긴 줄) */
function dashTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 8;
  const g = c.getContext('2d')!;
  for (let i = 0; i < 16; i++) { g.fillStyle = i % 2 ? 'rgba(255,255,255,0)' : 'rgba(255,255,255,.95)'; g.fillRect(i * 16, 0, 16, 8); }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class BaseScene {
  readonly root = new THREE.Group();
  /** 훈련 표적 몸통 (맞으면 흔들림) */
  readonly dummyBody = new THREE.Group();
  private dummyShake = 0;
  /** 표적+받침 (훈련 들어가면 뒤로 물러남), 책상+의자 (솟아오름) */
  private readonly dummyGroup = new THREE.Group();
  private readonly deskGroup = new THREE.Group();
  private ring: THREE.Mesh | null = null;
  /** 0 = 평소, 1 = 훈련 자리 (애니메이션 목표·현재) */
  private trainGoal = 0;
  private trainK = 0;
  private edge: THREE.Mesh | null = null;
  private edgeT = 0;
  private readonly owned: Array<{ dispose(): void }> = [];

  constructor(kit: Record<BrickName, KitModel>) {
    // 바닥: 기지 구역 + 가운데 길 (길은 살짝 위: 같은 높이 평면이 겹치지 않게 바닥판을 길 부분에서 나눔)
    const w = HUB.x1 - HUB.x0, d = HUB.z1 - HUB.z0, cz = (HUB.z0 + HUB.z1) / 2;
    const sideW = (w - HUB.pathHalf * 2) / 2;
    for (const sx of [-1, 1]) {
      const g = studGround(sideW, d, PALETTE.grass, 1);
      g.position.set(sx * (HUB.pathHalf + sideW / 2), 0, cz);
      this.addOwned(g);
    }
    const path = studGround(HUB.pathHalf * 2, d, PALETTE.path, 1);
    path.position.set(0, 0, cz);
    this.addOwned(path);

    const small = new BrickBatch();
    const big = new BrickBatch();
    const add = (name: BrickName, x: number, y: number, z: number, color: string, rot = 0): void => small.add(name, x, y, z, color, rot, BUILD_SCALE);
    const addBig = (name: BrickName, x: number, y: number, z: number, color: string, rot = 0): void => big.add(name, x, y, z, color, rot, BIG);

    // 언덕 벽: 체크 무늬 갈색 + 위 풀 (양옆, 뒤, 입구 쪽 좁아지는 벽)
    const hillRows = 7;
    const wallAlongZ = (x: number, z0: number, z1: number): void => {
      let i = 0;
      for (let z = z0 + BIG_LEN / 2; z <= z1; z += BIG_LEN, i++) {
        for (let r = 0; r < hillRows; r++) addBig('brick-2x4', x, r * BIG_H, z, r === hillRows - 1 ? ((i + r) % 2 ? PALETTE.hillTop : PALETTE.hillTop2) : (i + r) % 2 ? PALETTE.hillA : PALETTE.hillB, Math.PI / 2);
      }
    };
    const wallAlongX = (z: number, x0: number, x1: number): void => {
      let i = 0;
      for (let x = x0 + BIG_LEN / 2; x <= x1; x += BIG_LEN, i++) {
        for (let r = 0; r < hillRows; r++) addBig('brick-2x4', x, r * BIG_H, z, r === hillRows - 1 ? ((i + r) % 2 ? PALETTE.hillTop : PALETTE.hillTop2) : (i + r) % 2 ? PALETTE.hillA : PALETTE.hillB);
      }
    };
    wallAlongZ(HUB.x0 - 1.2, HUB.z0, EDGE_Z);
    wallAlongZ(HUB.x1 + 1.2, HUB.z0, EDGE_Z);
    wallAlongX(HUB.z0 - 1.2, HUB.x0, HUB.x1);
    // 입구 양옆: 기지 폭(±32)에서 사냥터 폭(±15)으로 막는 벽
    wallAlongX(EDGE_Z - 1.2, HUB.x0, -ENTRANCE.pillarX - 2.5);
    wallAlongX(EDGE_Z - 1.2, ENTRANCE.pillarX + 2.5, HUB.x1);

    // 사냥터 입구 큰 아치: 돌 기둥 두 개 + 가로대 + 지붕 경사
    for (const sx of [-1, 1]) {
      for (let r = 0; RANGE_Y + r * BIG_H < ENTRANCE.height; r++) {
        addBig('brick-2x2', sx * ENTRANCE.pillarX, RANGE_Y + r * BIG_H, ENTRANCE.z, r % 2 ? PALETTE.stone : PALETTE.stone2);
      }
    }
    const topY = RANGE_Y + Math.ceil((ENTRANCE.height - RANGE_Y) / BIG_H) * BIG_H;
    for (let x = -ENTRANCE.pillarX; x <= ENTRANCE.pillarX + 0.01; x += BIG_LEN) {
      addBig('brick-2x4', x, topY, ENTRANCE.z, PALETTE.woodDark);
      addBig('brick-2x4', x, topY + BIG_H, ENTRANCE.z, PALETTE.post);
    }

    // 기지 자리 8칸: 울타리 (입구 = 길 쪽 가운데)
    // 내 자리 울타리는 PenView가 재질 단계 색으로 따로 만듦
    for (let pi = 0; pi < PLOTS.length; pi++) if (pi !== L.myPlot) this.buildPlotFence(pi, add);

    // 내 자리 훈련: 평소엔 받침 위 로봇 표적만. 점선 원에 들어가면 표적이 뒤로 물러나고 책상·의자가 솟아오름 (setTraining)
    const dmy = L.dummy;
    const pedestal = new BrickBatch();
    pedestal.add('brick-2x4', 0, 0, 0, PALETTE.woodDark, 0, BUILD_SCALE);
    pedestal.add('brick-2x2', 0, BRICK_H, 0, PALETTE.wood, 0, BUILD_SCALE);
    pedestal.add('round-1x1', 0, 2 * BRICK_H, 0, PALETTE.wood, 0, BUILD_SCALE);
    this.dummyGroup.add(pedestal.build(kit));
    this.dummyGroup.position.set(dmy.x, 0, dmy.z);
    this.root.add(this.dummyGroup);
    const desk = new BrickBatch();
    for (const dx of [-0.65, 0.65]) desk.add('brick-2x2', dx, 0, -1.1, '#8fbce8', 0, BUILD_SCALE);
    desk.add('brick-2x4', 0, BRICK_H, -1.1, '#c9a878', 0, BUILD_SCALE);
    desk.add('brick-2x2', 0, 0, 0.7, '#8fbce8', 0, BUILD_SCALE);
    desk.add('brick-2x2', 0, BRICK_H, 1.3, '#7aa9d9', 0, BUILD_SCALE);
    desk.add('brick-2x2', 0, BRICK_H * 2, 1.3, '#7aa9d9', 0, BUILD_SCALE);
    this.deskGroup.add(desk.build(kit));
    this.deskGroup.position.set(dmy.x, 0, dmy.z + dmy.seat);
    this.deskGroup.scale.set(1, 0.001, 1);
    this.deskGroup.visible = false;
    this.root.add(this.deskGroup);
    // 점선 원 (훈련 자리 표시)
    const ringGeo = new THREE.RingGeometry(1.45, 1.7, 64, 1);
    // UV를 원둘레 각도로 (점선이 고리를 따라 돌게)
    const rp = ringGeo.getAttribute('position'), ruv = ringGeo.getAttribute('uv');
    for (let i = 0; i < rp.count; i++) ruv.setXY(i, (Math.atan2(rp.getY(i), rp.getX(i)) / (Math.PI * 2) + 0.5) * 2, 0.5);
    const ring = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ map: dashTexture(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -8 }));
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(dmy.x, 0.02, dmy.z + dmy.seat);
    this.ring = ring;
    this.addOwned(ring);

    // 총 상점 가판대: 카운터 + 기둥 + 줄무늬 차양
    const s = L.shop;
    for (let x = -2.5; x <= 2.51; x += 4 * STUD) { add('brick-2x4', s.x + x, 0, s.z, PALETTE.wood); add('brick-2x4', s.x + x, BRICK_H, s.z, PALETTE.wood); add('brick-2x4', s.x + x, BRICK_H * 2, s.z, PALETTE.woodDark); }
    for (const side of [-1, 1]) for (let i = 0; i < 8; i++) add('round-1x1', s.x + side * 2.8, i * BRICK_H, s.z - 0.8, PALETTE.fence);
    for (let x = -3; x <= 3.01; x += 2 * STUD) add('slope-2x4', s.x + x, 8 * BRICK_H, s.z - 0.6, Math.round((x + 3) / (2 * STUD)) % 2 ? '#c0503a' : PALETTE.fence, 0);

    for (const bt of [small, big]) this.root.add(bt.build(kit));
    // 기지 끝 가장자리 노란 빛 선 (여기 닿으면 사격 시작)
    const edge = new THREE.Mesh(new THREE.PlaneGeometry(ENTRANCE.pillarX * 2, 0.9), new THREE.MeshBasicMaterial({ color: '#ffe066', transparent: true, opacity: 0.95, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -8 }));
    edge.rotation.x = -Math.PI / 2;
    edge.position.set(0, 0.01, EDGE_Z - 0.6);
    this.edge = edge;
    this.addOwned(edge);

    // 표적: 받침대 위 작은 브릭 로봇 (흰·파랑 몸, 가슴 빨간 십자, XX 눈, 안테나). 맞으면 뒤로 젖혀졌다 흔들림
    const tb = new BrickBatch();
    const RS = BUILD_SCALE * 0.7, RST = 0.079 * RS, RH = 0.096 * RS;
    const BODY = '#eef2f7', BLUE = '#7fb2e5', DARK = '#3d4a63', RED = '#d9433f';
    for (const sx of [-0.5, 0.5]) tb.add('round-1x1', sx * RST, 0, 0, BLUE, 0, RS); // 다리
    tb.add('brick-2x2', 0, RH, 0, BLUE, 0, RS); // 골반
    tb.add('brick-2x2', 0, RH * 2, 0, BODY, 0, RS); // 몸통
    tb.add('brick-2x2', 0, RH * 3, 0, BODY, 0, RS);
    for (const sx of [-1.5, 1.5]) { tb.add('round-1x1', sx * RST, RH * 3, 0, BLUE, 0, RS); tb.add('round-1x1', sx * RST, RH * 2, 0, BLUE, 0, RS * 0.9); } // 팔
    // 가슴 빨간 십자 (앞면 = +z)
    tb.add('plate-1x2', 0, RH * 2.5, RST * 1.05, RED, Math.PI / 2, RS * 0.45);
    tb.add('plate-1x2', 0, RH * 2.62, RST * 1.05, RED, 0, RS * 0.45);
    tb.add('brick-2x2', 0, RH * 4, 0, BODY, 0, RS); // 머리
    // XX 눈: 점 다섯 개씩 X 모양
    for (const ex of [-0.5, 0.5]) for (const [dx, dy] of [[-1, -1], [1, 1], [0, 0], [-1, 1], [1, -1]] as const) {
      tb.add('round-1x1', (ex + dx * 0.16) * RST, RH * 4.45 + dy * RH * 0.16, RST * 1.0, DARK, 0, RS * 0.14);
    }
    tb.add('round-1x1', 0, RH * 5, 0, DARK, 0, RS * 0.4); // 안테나
    tb.add('round-1x1', 0, RH * 5.4, 0, RED, 0, RS * 0.3);
    this.dummyBody.add(tb.build(kit));
    this.dummyBody.position.set(0, BRICK_H * 3, 0);
    this.dummyGroup.add(this.dummyBody);
  }

  private addOwned(m: THREE.Mesh): void {
    this.root.add(m);
    this.owned.push(m.geometry, m.material as THREE.Material);
  }

  /** 자리 울타리: 1x4 두 줄 + 모서리 기둥, 길 쪽 가운데는 입구 */
  private buildPlotFence(pi: number, add: (n: BrickName, x: number, y: number, z: number, c: string, rot?: number) => void): void {
    const p = PLOT_LOCAL.pen;
    const len = 4 * STUD;
    const put = (lx: number, lz: number, row: number, alongX: boolean): void => {
      const w = plotToWorld(pi, lx, lz);
      add('brick-1x4', w.x, row * BRICK_H, w.z, row ? PALETTE.fence2 : PALETTE.fence, alongX ? 0 : Math.PI / 2);
    };
    for (let row = 0; row < 2; row++) {
      for (let x = p.x - p.hx + len / 2; x <= p.x + p.hx - len / 2 + 0.01; x += len) {
        put(x, p.z - p.hz, row, true);
        put(x, p.z + p.hz, row, true);
      }
      for (let z = p.z - p.hz + len / 2; z <= p.z + p.hz - len / 2 + 0.01; z += len) {
        put(p.x - p.hx, z, row, false);
        if (Math.abs(z - p.z) > len) put(p.x + p.hx, z, row, false); // 길 쪽 가운데 = 입구
      }
    }
    for (const [cx, cz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) {
      const w = plotToWorld(pi, p.x + cx * p.hx, p.z + cz * p.hz);
      for (let i = 0; i < 3; i++) add('round-1x1', w.x, i * BRICK_H, w.z, PALETTE.post);
    }
  }

  /** 훈련 자리 펼치기/접기 */
  setTraining(on: boolean): void {
    this.trainGoal = on ? 1 : 0;
  }

  /** 표적 맞음 → 흔들림 */
  hitDummy(): void {
    this.dummyShake = 1;
  }

  /** 표적 가운데 (숫자 팝업·탄착 자리) */
  dummyTop(out: THREE.Vector3): THREE.Vector3 {
    return out.set(this.dummyGroup.position.x + 0.6, BRICK_H * 7.5, this.dummyGroup.position.z + 0.4);
  }

  update(dt: number): void {
    // 가장자리 선 반짝임
    this.edgeT += dt;
    if (this.edge) (this.edge.material as THREE.MeshBasicMaterial).opacity = 0.65 + Math.sin(this.edgeT * 4) * 0.3;
    // 훈련 자리 애니메이션: 표적이 뒤로 3m 미끄러지고, 책상은 바닥에서 튀어오르듯 솟음
    if (this.trainK !== this.trainGoal) {
      const sp = dt / 0.55;
      this.trainK = this.trainGoal > this.trainK ? Math.min(1, this.trainK + sp) : Math.max(0, this.trainK - sp);
      const k = this.trainK;
      const e = 1 - (1 - k) ** 3;
      this.dummyGroup.position.z = L.dummy.z - 3 * e;
      const pop = k < 1 ? Math.min(1.12, e * 1.12) - Math.max(0, e - 0.88) * 0.9 : 1;
      this.deskGroup.visible = k > 0.01;
      this.deskGroup.scale.set(1, Math.max(0.001, pop), 1);
      if (this.ring) (this.ring.material as THREE.MeshBasicMaterial).opacity = 1 - k;
    }
    if (this.dummyShake > 0) {
      this.dummyShake = Math.max(0, this.dummyShake - dt * 3);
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
