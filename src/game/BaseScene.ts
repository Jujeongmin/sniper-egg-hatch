import * as THREE from 'three';
import { BrickBatch, type BrickName, type KitModel } from '../world/kit';
import { studGround } from '../world/studTexture';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { fontFamily, t } from '../i18n/i18n';
import { GUNS } from '../sim/content.ts';
import { buildPad, buildShopStall } from './ShopStall';
import { BASE_LAYOUT as L, EDGE_Z, ENTRANCE, fenceBricks, HUB, PLOT_LOCAL, PLOTS, plotToWorld, RANGE_Y } from './layout';

/** 기지 구조물 스케일: 동물과 같은 배율 (스터드 ≈ 0.32m) */
export const BUILD_SCALE = 4;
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
  // 흰 점선 원 (정사각형 캔버스에 둥근 끝 점선 고리, 그림자처럼 살짝 테두리)
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d')!;
  g.lineCap = 'round';
  g.setLineDash([22, 18]);
  g.lineWidth = 16;
  g.strokeStyle = 'rgba(43,58,103,.25)';
  g.beginPath(); g.arc(128, 130, 108, 0, Math.PI * 2); g.stroke();
  g.lineWidth = 12;
  g.strokeStyle = 'rgba(255,255,255,.95)';
  g.beginPath(); g.arc(128, 128, 108, 0, Math.PI * 2); g.stroke();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

const _ray = new THREE.Ray();
const _rayHit = new THREE.Vector3();

/** 훈련 책상 부품 (게임 내내 공유: 내 자리 + 남의 자리 책상이 같이 씀, dispose 안 함). 등급마다 한 벌 (최대 6벌) */
type DeskPart = { geo: THREE.BufferGeometry; mat: THREE.Material; x: number; y: number; z: number };
const deskParts = new Map<string, DeskPart[]>();
const deskMats = new Map<string, THREE.MeshStandardMaterial>();
function deskMat(color: string, rough = 0.6, metal = 0, emissive?: string, ei = 0): THREE.MeshStandardMaterial {
  const key = `${color}|${rough}|${metal}|${emissive ?? ''}|${ei}`;
  let m = deskMats.get(key);
  if (!m) {
    m = new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal });
    if (emissive) { m.emissive.set(emissive); m.emissiveIntensity = ei; }
    deskMats.set(key, m);
  }
  return m;
}
/** 등급별 책상 꾸밈 (사용자 2026-12-04 "좋은 총일수록 테이블도 더 멋있고 커지고, 다른 사람에게도 보이게") */
const DESK_STYLE: Record<string, { top: string; leg: string; trim?: string; panel?: string; gem?: string; legMetal?: number; topMetal?: number }> = {
  common: { top: '#d9b27c', leg: '#8fbce8' },
  uncommon: { top: '#d9b27c', leg: '#5cc26a', trim: '#ffffff', panel: '#7ed98a' },
  rare: { top: '#6b4a2f', leg: '#4c86d9', trim: '#9fd4ff', panel: '#3f6fc0', gem: '#4fb8ff', legMetal: 0.5 },
  epic: { top: '#7b3fb8', leg: '#3a2458', trim: '#ffcf4a', panel: '#9b59e0', gem: '#d77bff', legMetal: 0.3 },
  legendary: { top: '#f4efe6', leg: '#e6b53a', trim: '#ffd84a', panel: '#ff9f2e', gem: '#ffb21e', legMetal: 0.8, topMetal: 0.1 },
  mythic: { top: '#20243a', leg: '#ff66c4', trim: '#5ff3ff', panel: '#ff4fa8', gem: '#ff7af0', legMetal: 0.6, topMetal: 0.3 },
};
function deskPartsFor(rarity: string): DeskPart[] {
  const hit = deskParts.get(rarity);
  if (hit) return hit;
  const st = DESK_STYLE[rarity] ?? DESK_STYLE.common!;
  const P: DeskPart[] = [];
  const part = (w: number, h: number, d: number, mat: THREE.Material, x: number, y: number, z: number): void => {
    P.push({ geo: new RoundedBoxGeometry(w, h, d, 3, Math.min(w, h, d) * 0.25), mat, x, y: y + h / 2, z });
  };
  const top = deskMat(st.top, 0.55, st.topMetal ?? 0), leg = deskMat(st.leg, 0.5, st.legMetal ?? 0);
  part(1.5, 0.09, 0.62, top, 0, 0.46, -0.62); // 상판
  for (const dx of [-0.64, 0.64]) for (const dz of [-0.84, -0.4]) part(0.1, 0.46, 0.1, leg, dx, 0, dz); // 다리
  part(1.36, 0.06, 0.08, leg, 0, 0.16, -0.62); // 다리 가로대
  if (st.trim) {
    // 상판 테두리 띠 (앞·뒤·옆)
    const trim = deskMat(st.trim, 0.35, 0.6, st.trim, rarity === 'mythic' ? 0.9 : 0.15);
    part(1.56, 0.05, 0.05, trim, 0, 0.44, -0.31);
    part(1.56, 0.05, 0.05, trim, 0, 0.44, -0.93);
    for (const dx of [-0.77, 0.77]) part(0.05, 0.05, 0.66, trim, dx, 0.44, -0.62);
  }
  if (st.panel) {
    // 앞 가림판 (캐릭터·카메라 쪽에서 보임) + 가운데 문장
    part(1.2, 0.26, 0.04, deskMat(st.panel, 0.6, 0.1), 0, 0.18, -0.38);
    if (st.gem) part(0.16, 0.16, 0.05, deskMat(st.gem, 0.2, 0.2, st.gem, 1.2), 0, 0.23, -0.35);
  }
  if (st.gem) {
    // 앞 모서리 빛나는 보석 (희귀 이상), 전설 이상은 뒤 모서리에도
    const gem = deskMat(st.gem, 0.15, 0.2, st.gem, rarity === 'rare' ? 0.8 : 1.4);
    const zs = rarity === 'legendary' || rarity === 'mythic' ? [-0.36, -0.88] : [-0.36];
    for (const dx of [-0.66, 0.66]) for (const dz of zs) part(0.14, 0.14, 0.14, gem, dx, 0.55, dz);
  }
  if (st.gem && (rarity === 'epic' || rarity === 'legendary' || rarity === 'mythic')) {
    // 에픽 이상: 뒤 모서리에 솟은 기둥 + 꼭대기 빛 구슬, 신화는 두 기둥을 잇는 빛 아치
    const post = deskMat(st.trim ?? st.leg, 0.35, 0.6, st.trim, 0.2);
    const orb = deskMat(st.gem, 0.15, 0.2, st.gem, 1.6);
    const ph = rarity === 'epic' ? 0.45 : rarity === 'legendary' ? 0.65 : 0.85;
    for (const dx of [-0.7, 0.7]) {
      part(0.09, ph, 0.09, post, dx, 0.55, -0.88);
      part(0.22, 0.22, 0.22, orb, dx, 0.55 + ph, -0.88);
    }
    if (rarity === 'mythic') part(1.3, 0.07, 0.07, deskMat(st.trim!, 0.3, 0.4, st.trim, 1.2), 0, 0.55 + ph + 0.075, -0.88);
  }
  if (rarity === 'legendary' || rarity === 'mythic') {
    // 기둥 받침 (다리 아래 넓은 발)
    for (const dx of [-0.64, 0.64]) for (const dz of [-0.84, -0.4]) part(0.2, 0.06, 0.2, leg, dx, 0, dz);
  }
  deskParts.set(rarity, P);
  return P;
}
/**
 * 훈련 책상 (브릭이 아닌 매끈한 둥근 상자). 로컬 -z(상판)가 표적 쪽.
 * 참고작: 의자 없이 서서 쏘는 허리 높이 책상 (캐릭터 키 ≈ 1m에 맞춤), 캐릭터 바로 앞. 지오메트리·재질은 공유 (메시만 새로)
 * gun = 총 번호: 등급이 오를수록 꾸밈이 화려해지고, 총 번호가 클수록 넓고 깊어짐 (캐릭터 쪽 가장자리는 그대로)
 */
export function makeTrainDesk(gun = 0): THREE.Group {
  const g = new THREE.Group();
  const inner = new THREE.Group();
  for (const p of deskPartsFor(GUNS[gun]?.rarity ?? 'common')) {
    const m = new THREE.Mesh(p.geo, p.mat);
    m.position.set(p.x, p.y, p.z);
    m.castShadow = true;
    m.receiveShadow = true;
    inner.add(m);
  }
  const k = 1 + Math.max(0, gun - 2) * 0.1;
  inner.scale.set(k, 1, k);
  // 캐릭터 쪽 가장자리(z = -0.31)를 그대로 두고 표적 쪽으로 커짐
  inner.position.z = 0.31 * (k - 1);
  g.add(inner);
  return g;
}

export class BaseScene {
  readonly root = new THREE.Group();
  /** 머리 위 HTML 이름표를 가리는 고정 물체 (표지판·가판대·랭킹판). 상자로만 검사 */
  private readonly occluders: THREE.Object3D[] = [];
  private occBoxes: THREE.Box3[] | null = null;
  /** 훈련 표적 몸통 (맞으면 흔들림) */
  readonly dummyBody = new THREE.Group();
  private dummyShake = 0;
  /** 표적+받침 (훈련 들어가면 뒤로 물러남), 책상+의자 (솟아오름) */
  private readonly dummyGroup = new THREE.Group();
  private readonly deskGroup = new THREE.Group();
  private trainDesk = true;
  private readonly pads: Array<THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>> = [];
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
    // 뒤 벽은 양옆 벽 두께(2.4)까지 늘림: 안 그러면 브릭 길이가 딱 안 맞아 뒤 오른쪽 모서리에 하늘이 보이는 틈 (사용자 2026-12-03 "벽 제대로 막아")
    wallAlongX(HUB.z0 - 1.2, HUB.x0 - 2.4, HUB.x1 + 2.4);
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
    const beamN = Math.round((ENTRANCE.pillarX * 2) / BIG_LEN);
    const beamStep = (ENTRANCE.pillarX * 2) / beamN;
    for (let i = 0; i <= beamN; i++) {
      const x = -ENTRANCE.pillarX + i * beamStep;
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
    // 표적은 앉는 자리(길 쪽)를 봄
    this.dummyGroup.rotation.y = Math.atan2(dmy.dx, dmy.dz);
    this.root.add(this.dummyGroup);
    this.deskGroup.add(makeTrainDesk());
    this.deskGroup.position.set(dmy.x + dmy.dx * dmy.seat, 0, dmy.z + dmy.dz * dmy.seat);
    // 책상 로컬 -z(상판)가 표적 쪽
    this.deskGroup.rotation.y = Math.atan2(dmy.dx, dmy.dz);
    this.deskGroup.scale.set(1, 0.001, 1);
    this.deskGroup.visible = false;
    this.root.add(this.deskGroup);
    // 점선 원 (훈련 자리 표시)
    const ringGeo = new THREE.PlaneGeometry(3.6, 3.6);
    const ring = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ map: dashTexture(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -8 }));
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(dmy.x + dmy.dx * dmy.seat, 0.02, dmy.z + dmy.dz * dmy.seat);
    this.ring = ring;
    this.addOwned(ring);

    // 총 상점 가판대 (브릭 아님): 사격장 입구 오른쪽 앞, 가운데 길 쪽(-x)을 봄
    const stall = buildShopStall(kit);
    stall.position.set(L.shop.x + 3.3, 0, L.shop.z);
    stall.rotation.y = -Math.PI / 2;
    this.root.add(stall);
    // 동물 팔기 가판대: 입구 왼쪽 앞, 길(+x) 쪽을 봄
    const sellStall = buildShopStall(kit, 'sell');
    sellStall.position.set(L.sell.x - 3.3, 0, L.sell.z);
    sellStall.rotation.y = Math.PI / 2;
    this.root.add(sellStall);
    this.addOccluder(stall);
    this.addOccluder(sellStall);
    // 발판: 위에 서면 창이 열림
    for (const [at, label, color] of [[L.shop, t('shop.title'), '#4cc94a'], [L.sell, t('sell.title'), '#ff5a5a']] as const) {
      const pad = buildPad(label, color);
      pad.position.x = at.x;
      pad.position.z = at.z;
      // 글자 위쪽이 가판대 쪽 (길에서 다가가며 읽힘)
      pad.rotation.z = at.x > 0 ? -Math.PI / 2 : Math.PI / 2;
      this.root.add(pad);
      this.pads.push(pad);
    }

    for (const bt of [small, big]) this.root.add(bt.build(kit));
    // 사격 시작 구분선 (참고작): 넓은 노랑·주황 체크 띠 + 앞 끝의 하얗게 빛나는 선. 여기 닿으면 사격 시작
    const strip = document.createElement('canvas');
    strip.width = 256; strip.height = 32;
    const sg = strip.getContext('2d')!;
    for (let i = 0; i < 16; i++) for (let j = 0; j < 2; j++) { sg.fillStyle = (i + j) % 2 ? '#ffb020' : '#ffd84d'; sg.fillRect(i * 16, j * 16, 16, 16); }
    const stripTex = new THREE.CanvasTexture(strip);
    stripTex.colorSpace = THREE.SRGBColorSpace;
    stripTex.wrapS = THREE.RepeatWrapping;
    stripTex.repeat.set((ENTRANCE.pillarX * 2) / 12, 1);
    stripTex.magFilter = THREE.NearestFilter;
    const band = new THREE.Mesh(new THREE.PlaneGeometry(ENTRANCE.pillarX * 2, 3.2), new THREE.MeshBasicMaterial({ map: stripTex, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -8 }));
    band.rotation.x = -Math.PI / 2;
    band.position.set(0, 0.012, EDGE_Z - 1.6);
    this.addOwned(band);
    const edge = new THREE.Mesh(new THREE.PlaneGeometry(ENTRANCE.pillarX * 2, 0.45), new THREE.MeshBasicMaterial({ color: '#fffbe0', transparent: true, opacity: 0.95, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -10 }));
    edge.rotation.x = -Math.PI / 2;
    edge.position.set(0, 0.016, EDGE_Z - 0.25);
    this.edge = edge;
    this.buildGate();
    this.addOwned(edge);

    // 표적: 받침대 위 작은 브릭 로봇 (흰·파랑 몸, 가슴 빨간 십자, XX 눈, 안테나). 맞으면 뒤로 젖혀졌다 흔들림
    this.kitRef = kit;
    this.setTargetTier(0);
    this.dummyBody.position.set(0, BRICK_H * 3, 0);
    this.dummyGroup.add(this.dummyBody);
  }

  private kitRef: Record<BrickName, KitModel> | null = null;
  private targetTier = -1;
  private targetMesh: THREE.Group | null = null;

  /** 훈련 과녁 단계마다 색이 바뀌는 로봇 (참고작: KNIGHT → PIRATE → ICE → CORAL). 바뀔 때만 다시 만듦 (인스턴스 버퍼만 해제) */
  setTargetTier(tier: number): void {
    if (tier === this.targetTier || !this.kitRef) return;
    this.targetTier = tier;
    if (this.targetMesh) {
      this.targetMesh.traverse((o) => { if ((o as THREE.InstancedMesh).isInstancedMesh) (o as THREE.InstancedMesh).dispose(); });
      this.targetMesh.removeFromParent();
    }
    this.targetMesh = buildTargetRobot(this.kitRef, tier);
    this.dummyBody.add(this.targetMesh);
  }

  /**
   * 사격장 문 (밤에 닫힘, 데이즈팝 러쉬처럼 실제로 닫히는 문): 출발선 뒤에 양쪽에서 미끄러져 가운데로 모이는 두 짝.
   * 나무 판자 + 노랑·검정 경고 띠 + 가운데 "밤에는 닫혀요" 판. 매끈한 둥근 상자 (브릭 아님)
   */
  private readonly gateL = new THREE.Group();
  private readonly gateR = new THREE.Group();
  private gateK = 0;
  private gateGoal = 0;
  static readonly GATE_Z = EDGE_Z - 3.6;

  private buildGate(): void {
    const half = ENTRANCE.pillarX;
    const plank = document.createElement('canvas');
    plank.width = 256; plank.height = 128;
    const pg = plank.getContext('2d')!;
    for (let i = 0; i < 8; i++) { pg.fillStyle = i % 2 ? '#8a5a33' : '#9c6a3e'; pg.fillRect(0, i * 16, 256, 16); }
    pg.fillStyle = 'rgba(0,0,0,.18)';
    for (let i = 1; i < 8; i++) pg.fillRect(0, i * 16 - 1, 256, 2);
    // 경고 띠 (가운데 높이)
    for (let i = -4; i < 20; i++) { pg.fillStyle = i % 2 ? '#1b2036' : '#ffd34d'; pg.beginPath(); pg.moveTo(i * 16, 54); pg.lineTo(i * 16 + 16, 54); pg.lineTo(i * 16 + 32, 74); pg.lineTo(i * 16 + 16, 74); pg.closePath(); pg.fill(); }
    const tex = new THREE.CanvasTexture(plank);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.repeat.set(half / 4, 1);
    const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.75 });
    const frame = new THREE.MeshStandardMaterial({ color: '#4a3526', roughness: 0.8 });
    const H = 3.4;
    for (const [grp, side] of [[this.gateL, -1], [this.gateR, 1]] as const) {
      const panel = new THREE.Mesh(new RoundedBoxGeometry(half, H, 0.35, 2, 0.08), mat);
      panel.position.set((side * half) / 2, H / 2, 0);
      const top = new THREE.Mesh(new RoundedBoxGeometry(half + 0.2, 0.3, 0.5, 2, 0.1), frame);
      top.position.set((side * half) / 2, H + 0.05, 0);
      for (const m of [panel, top]) { m.castShadow = true; m.receiveShadow = true; grp.add(m); this.owned.push(m.geometry); }
      grp.position.set(side * half, 0, BaseScene.GATE_Z);
      grp.visible = false;
      this.root.add(grp);
    }
    this.owned.push(mat, frame, tex);
    // 가운데 표지 (오른쪽 문짝에 붙음): 글 대신 달 + 남은 밤 시간 (사용자 2026-12-03 "글 쓰지 말고 밤 표시하고 남은 시간")
    // 문 전체를 덮는 밤하늘 띠 (사용자 2026-12-03 "벽을 다 덮게"). 오른쪽 문짝에 붙어 닫히면 두 문짝을 가로지름
    const SW = half * 2 * 0.96, SH = H * 0.86;
    const sc = document.createElement('canvas');
    sc.width = 2048; sc.height = Math.round(2048 * SH / SW);
    const st = new THREE.CanvasTexture(sc);
    st.colorSpace = THREE.SRGBColorSpace;
    st.anisotropy = 4;
    this.gateSign = { canvas: sc, tex: st, shown: -1 };
    this.drawGateSign(0);
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(SW, SH), new THREE.MeshBasicMaterial({ map: st }));
    sign.position.set(0, H * 0.5, -0.19);
    sign.rotation.y = Math.PI;
    this.gateR.add(sign);
    this.owned.push(sign.geometry, sign.material as THREE.Material, st);
  }

  private gateSign: { canvas: HTMLCanvasElement; tex: THREE.CanvasTexture; shown: number } | null = null;

  /** 닫힌 문 표지: 남은 밤 시간(초). 바뀔 때만 다시 그림 */
  setGateTimer(sec: number): void {
    const g = this.gateSign;
    if (!g || g.shown === sec) return;
    this.drawGateSign(sec);
  }

  private drawGateSign(sec: number): void {
    const g = this.gateSign!;
    g.shown = sec;
    const W = g.canvas.width, Hh = g.canvas.height;
    const c = g.canvas.getContext('2d')!;
    // 밤하늘 띠 + 흩어진 별 (자리는 고정: 매번 같은 무늬)
    const grd = c.createLinearGradient(0, 0, 0, Hh);
    grd.addColorStop(0, '#1d2550'); grd.addColorStop(1, '#2f3d78');
    c.fillStyle = grd; c.fillRect(0, 0, W, Hh);
    c.lineWidth = 10; c.strokeStyle = '#141a38'; c.strokeRect(5, 5, W - 10, Hh - 10);
    c.fillStyle = '#fff3b0';
    for (let i = 0; i < 46; i++) {
      const x = ((i * 0.6180339) % 1) * W, y = ((i * 0.381966 + 0.13) % 1) * Hh, r = 2 + (i % 3) * 1.6;
      if (Math.abs(x - W / 2) < Hh * 1.9) continue;
      c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.fill();
    }
    // 가운데: 큰 초승달 + 남은 시간
    const cy = Hh / 2, R = Hh * 0.36, mx = W / 2 - Hh * 0.95;
    c.save();
    c.beginPath(); c.arc(mx, cy, R, 0, Math.PI * 2); c.fillStyle = '#ffd34d'; c.fill();
    c.globalCompositeOperation = 'destination-out';
    c.beginPath(); c.arc(mx + R * 0.5, cy - R * 0.35, R * 0.9, 0, Math.PI * 2); c.fill();
    c.restore();
    // 지운 자리를 다시 하늘색으로 (destination-out은 투명이 됨)
    c.save();
    c.globalCompositeOperation = 'destination-over';
    c.fillStyle = grd; c.fillRect(0, 0, W, Hh);
    c.restore();
    const m = Math.floor(sec / 60), ss = sec % 60;
    const txt = `${m}:${String(ss).padStart(2, '0')}`;
    c.font = `${Math.round(Hh * 0.62)}px ${fontFamily}`; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.lineJoin = 'round'; c.lineWidth = Hh * 0.08; c.strokeStyle = '#141a38'; c.strokeText(txt, W / 2 + Hh * 0.45, cy + Hh * 0.04);
    c.fillStyle = '#ffffff'; c.fillText(txt, W / 2 + Hh * 0.45, cy + Hh * 0.04);
    g.tex.needsUpdate = true;
  }


  /** 밤 = 닫힘 (양쪽 문이 가운데로 미끄러져 모임) */
  setGateClosed(closed: boolean, instant = false): void {
    this.gateGoal = closed ? 1 : 0;
    if (instant) this.gateK = this.gateGoal;
  }

  get gateClosed(): boolean {
    return this.gateK > 0.5;
  }

  addOccluder(o: THREE.Object3D): void {
    this.occluders.push(o);
    this.occBoxes = null;
  }

  /** 카메라(eye)에서 p 사이를 가리는 물체가 있나 (이름표 숨김용) */
  occluded(eye: THREE.Vector3, p: THREE.Vector3): boolean {
    if (!this.occBoxes) {
      this.root.updateMatrixWorld(true);
      this.occBoxes = this.occluders.map((o) => new THREE.Box3().setFromObject(o));
    }
    const d = eye.distanceTo(p) - 0.2;
    _ray.origin.copy(eye);
    _ray.direction.copy(p).sub(eye).normalize();
    for (const b of this.occBoxes) {
      if (b.containsPoint(eye) || b.containsPoint(p)) continue;
      if (_ray.intersectBox(b, _rayHit) && eye.distanceTo(_rayHit) < d) return true;
    }
    return false;
  }

  private addOwned(m: THREE.Mesh): void {
    this.root.add(m);
    this.owned.push(m.geometry, m.material as THREE.Material);
  }

  /** 자리 울타리: 1x4 두 줄 + 모서리 기둥, 길 쪽 가운데는 입구 */
  private buildPlotFence(pi: number, add: (n: BrickName, x: number, y: number, z: number, c: string, rot?: number) => void): void {
    const p = PLOT_LOCAL.pen;
    const put = (lx: number, lz: number, row: number, alongX: boolean): void => {
      const w = plotToWorld(pi, lx, lz);
      add('brick-1x4', w.x, row * BRICK_H, w.z, row ? PALETTE.fence2 : PALETTE.fence, alongX ? 0 : Math.PI / 2);
    };
    for (let row = 0; row < 2; row++) for (const f of fenceBricks()) put(f.lx, f.lz, row, f.alongX);
    for (const [cx, cz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) {
      const w = plotToWorld(pi, p.x + cx * p.hx, p.z + cz * p.hz);
      for (let i = 0; i < 3; i++) add('round-1x1', w.x, i * BRICK_H, w.z, PALETTE.post);
    }
  }

  /** 훈련 자리 펼치기/접기 */
  setTraining(on: boolean, desk = true, gun = 0): void {
    this.trainGoal = on ? 1 : 0;
    if (on) this.trainDesk = desk;
    // 총이 바뀌었으면 그 등급 책상으로 (메시만 새로, 부품은 공유라 dispose 안 함)
    if (on && gun !== this.deskGun) {
      this.deskGun = gun;
      this.deskGroup.clear();
      this.deskGroup.add(makeTrainDesk(gun));
    }
  }
  private deskGun = 0;

  /** 표적 맞음 → 흔들림 */
  hitDummy(): void {
    this.dummyShake = 1;
  }

  /** 표적 가운데 (숫자 팝업·탄착 자리) */
  dummyTop(out: THREE.Vector3): THREE.Vector3 {
    return out.set(this.dummyGroup.position.x + L.dummy.dx * 0.4, BRICK_H * 7.5, this.dummyGroup.position.z + L.dummy.dz * 0.4);
  }

  update(dt: number): void {
    // 가장자리 선 반짝임
    this.edgeT += dt;
    if (this.edge) (this.edge.material as THREE.MeshBasicMaterial).opacity = 0.65 + Math.sin(this.edgeT * 4) * 0.3;
    for (const p of this.pads) p.material.opacity = 0.75 + Math.sin(this.edgeT * 3) * 0.25;
    // 사격장 문: 1.2초에 걸쳐 닫힘·열림 (끝에 살짝 튕김)
    if (this.gateK !== this.gateGoal) this.gateK = this.gateGoal > this.gateK ? Math.min(1, this.gateK + dt / 1.2) : Math.max(0, this.gateK - dt / 1.2);
    {
      const k = this.gateK, e = k < 1 ? 1 - (1 - k) ** 3 : 1;
      const half = ENTRANCE.pillarX;
      this.gateL.visible = this.gateR.visible = k > 0.001;
      // 열림(e=0) = 양쪽 기둥 밖, 닫힘(e=1) = 가운데에서 맞닿음
      this.gateL.position.x = -half * (1 - e);
      this.gateR.position.x = half * (1 - e);
    }
    // 훈련 자리 애니메이션: 표적이 뒤로 3m 미끄러지고, 책상은 바닥에서 튀어오르듯 솟음
    if (this.trainK !== this.trainGoal) {
      const sp = dt / 0.55;
      this.trainK = this.trainGoal > this.trainK ? Math.min(1, this.trainK + sp) : Math.max(0, this.trainK - sp);
      const k = this.trainK;
      const e = 1 - (1 - k) ** 3;
      // 표적이 세 번 깡충 뛰며 3m 뒤로 (참고작처럼 통통)
      const back = 3 * e;
      this.dummyGroup.position.set(L.dummy.x - L.dummy.dx * back, Math.abs(Math.sin(k * Math.PI * 3)) * 0.9 * (1 - k * 0.3), L.dummy.z - L.dummy.dz * back);
      const pop = k < 1 ? Math.min(1.12, e * 1.12) - Math.max(0, e - 0.88) * 0.9 : 1;
      this.deskGroup.visible = this.trainDesk && k > 0.01;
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

/**
 * 훈련 과녁 로봇 (단계마다 색). BaseScene(내 자리)·HubPeers(남의 자리)가 같이 씀. 인스턴스 버퍼만 소유 (키트 공유).
 * 11단계부터 (사용자 2026-12-04 "20단계로") 조금씩 커지고 장식이 붙음: 어깨 받침 → 가슴 보석 → 등 지느러미 → 머리 후광 → 왕관.
 */
export function buildTargetRobot(kit: Record<BrickName, KitModel>, tier: number): THREE.Group {
  // [몸, 팔·다리, 가슴 십자] 단계별 (0~20)
  const LOOKS: ReadonlyArray<readonly [string, string, string]> = [
    ['#c89a62', '#8a5a33', '#d9433f'], ['#b5b9c2', '#6e7480', '#d9433f'], ['#d98b4a', '#8a4b22', '#ffe066'],
    ['#9aa3ad', '#3d4a63', '#4fb3ff'], ['#ffd34d', '#c99a00', '#ffffff'], ['#bfe9ff', '#4fb3ff', '#ffffff'],
    ['#ff8a80', '#e2445c', '#ffe066'], ['#d7b8ff', '#9b5cff', '#ffffff'], ['#e8fbff', '#7fe0ff', '#4fb3ff'],
    ['#ff9de0', '#7ef06a', '#ffd34d'], ['#2b2140', '#b98cff', '#7fe0ff'],
    // 11 용암, 12 번개, 13 비취, 14 루비, 15 사파이어
    ['#3a2a26', '#ff6a1f', '#ffd34d'], ['#2f3b66', '#ffe04d', '#ffffff'], ['#5fc28e', '#1f7a52', '#e8fff2'],
    ['#e0284a', '#8c1030', '#ffd34d'], ['#2f6bff', '#143a9e', '#bfe9ff'],
    // 16 흑요석, 17 태양, 18 은하, 19 전설, 20 왕관
    ['#1d1a24', '#6a3cff', '#ff4fd8'], ['#ffb02e', '#ff5a1f', '#fff6c2'], ['#1a1446', '#ff7ae0', '#7fe0ff'],
    ['#f4f1ff', '#ffd34d', '#ff4f6a'], ['#ffd34d', '#ffffff', '#ff3b5c'],
  ];
  const [BODY, BLUE, RED] = LOOKS[Math.min(tier, LOOKS.length - 1)]!;
  const DARK = '#3d4a63';
  const GOLD = '#ffd34d';
  const tb = new BrickBatch();
  const grow = 1 + Math.max(0, tier - 10) * 0.03;
  const RS = BUILD_SCALE * 0.7 * grow, RST = 0.079 * RS, RH = 0.096 * RS;
  for (const sx of [-0.5, 0.5]) tb.add('round-1x1', sx * RST, 0, 0, BLUE, 0, RS); // 다리
  tb.add('brick-2x2', 0, RH, 0, BLUE, 0, RS); // 골반
  tb.add('brick-2x2', 0, RH * 2, 0, BODY, 0, RS); // 몸통
  tb.add('brick-2x2', 0, RH * 3, 0, BODY, 0, RS);
  for (const sx of [-1.5, 1.5]) { tb.add('round-1x1', sx * RST, RH * 3, 0, BLUE, 0, RS); tb.add('round-1x1', sx * RST, RH * 2, 0, BLUE, 0, RS * 0.9); } // 팔
  // 가슴 십자 (앞면 = +z)
  tb.add('plate-1x2', 0, RH * 2.5, RST * 1.05, RED, Math.PI / 2, RS * 0.45);
  tb.add('plate-1x2', 0, RH * 2.62, RST * 1.05, RED, 0, RS * 0.45);
  tb.add('brick-2x2', 0, RH * 4, 0, BODY, 0, RS); // 머리
  // XX 눈: 점 다섯 개씩 X 모양
  for (const ex of [-0.5, 0.5]) for (const [dx, dy] of [[-1, -1], [1, 1], [0, 0], [-1, 1], [1, -1]] as const) {
    tb.add('round-1x1', (ex + dx * 0.16) * RST, RH * 4.45 + dy * RH * 0.16, RST * 1.0, DARK, 0, RS * 0.14);
  }
  if (tier < 20) {
    tb.add('round-1x1', 0, RH * 5, 0, DARK, 0, RS * 0.4); // 안테나
    tb.add('round-1x1', 0, RH * 5.4, 0, RED, 0, RS * 0.3);
  }
  // 높은 단계는 모자(챙) 하나 더
  if (tier >= 2) tb.add('plate-2x2', 0, RH * 5, 0, BLUE, 0, RS * 1.1);
  // 11+: 어깨 받침
  if (tier >= 11) for (const sx of [-1.5, 1.5]) tb.add('plate-2x2', sx * RST, RH * 4, 0, RED, 0, RS * 0.62);
  // 13+: 가슴 네 귀퉁이 보석
  if (tier >= 13) for (const [gx, gy] of [[-0.62, 2.2], [0.62, 2.2], [-0.62, 3.25], [0.62, 3.25]] as const) {
    tb.add('round-1x1', gx * RST, RH * gy, RST * 1.02, RED, 0, RS * 0.22);
  }
  // 15+: 무릎·팔꿈치 금테
  if (tier >= 15) for (const sx of [-1.5, 1.5]) tb.add('round-1x1', sx * RST, RH * 2.7, 0, GOLD, 0, RS * 0.95);
  // 16+: 등 지느러미 세 장 (뒤 = -z)
  if (tier >= 16) for (const [fy, fs] of [[2, 0.7], [3, 0.9], [4, 0.7]] as const) tb.add('brick-1x2', 0, RH * fy, -RST * 1.25, BLUE, Math.PI / 2, RS * fs);
  // 18~19: 머리 위 후광 (작은 구슬 고리, 20은 왕관)
  if (tier >= 18 && tier < 20) for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    tb.add('round-1x1', Math.cos(a) * RST * 1.0, RH * 5.75, Math.sin(a) * RST * 1.0, tier >= 19 ? GOLD : RED, 0, RS * 0.2);
  }
  // 20: 왕관 (금 받침 + 다섯 뾰족 + 보석)
  if (tier >= 20) {
    tb.add('plate-2x2', 0, RH * 5.35, 0, GOLD, 0, RS * 1.0);
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2 + Math.PI / 2;
      tb.add('round-1x1', Math.cos(a) * RST * 0.62, RH * 5.55, Math.sin(a) * RST * 0.62, GOLD, 0, RS * 0.34);
      tb.add('round-1x1', Math.cos(a) * RST * 0.62, RH * 5.95, Math.sin(a) * RST * 0.62, i === 0 ? RED : GOLD, 0, RS * 0.2);
    }
  }
  return tb.build(kit);
}
