/**
 * 좋은 동물 이펙트 (사용자 2026-12-02 "좋은 동물일수록 이펙트"). 참고작: 금색 동물은 노랗게 빛나며 반짝이가 튐.
 * - 오라: 희귀 이상 발밑에 등급 색 빛 원 (숨 쉬듯). 좋을수록 크고 밝게, 신화는 무지개로 돎.
 * - 반짝이: 에픽 이상 + 금·은 변이에서 별 반짝이가 위로 올라감. 좋을수록 많이.
 * - 더 화려하게 (사용자 2026-12-04 "이펙트가 약하다"): 오라 더 크고 밝게, 에픽 이상은 바깥으로 퍼지는 물결 링, 전설 이상은 빛기둥, 반짝이 2배.
 * 메모리: 오라(물결 포함) = InstancedMesh 하나, 빛기둥 = InstancedMesh 하나, 반짝이 = Points 하나 (버퍼 재사용, 매 프레임 객체 생성 없음). 텍스처·재질은 여기서만 만들고 dispose로 정리.
 * 쓰는 쪽(PenView·HubPeers)이 매 프레임 add()로 동물을 넣고, update()가 그 프레임 목록으로 그림.
 */
import * as THREE from 'three';
import { animalById, RARITY_ORDER } from '../sim/content.ts';
import type { Mutation } from '../sim/content.ts';
import { RARITY_COLOR } from './rarity';

const MAX_AURA = 64;
const MAX_SPARK = 1400;
/** 오라 인스턴스 = 동물당 바닥 원 1 + 물결 2 */
const MAX_RING = MAX_AURA * 3;
/** 오라 시작 등급 (rare) */
const AURA_FROM = RARITY_ORDER.indexOf('rare');
const EPIC = RARITY_ORDER.indexOf('epic');
const LEGEND = RARITY_ORDER.indexOf('legendary');
const MYTHIC = RARITY_ORDER.indexOf('mythic');
const TIER_COLOR = RARITY_ORDER.map((r) => new THREE.Color(RARITY_COLOR[r]));
const GOLD = new THREE.Color('#ffd23f');
const SILVER = new THREE.Color('#dfe8ff');

function radialTexture(ring: boolean): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  if (ring) {
    gr.addColorStop(0, 'rgba(255,255,255,0.25)');
    gr.addColorStop(0.62, 'rgba(255,255,255,0.45)');
    gr.addColorStop(0.8, 'rgba(255,255,255,1)');
    gr.addColorStop(1, 'rgba(255,255,255,0)');
  } else {
    gr.addColorStop(0, 'rgba(255,255,255,1)');
    gr.addColorStop(0.25, 'rgba(255,255,255,0.8)');
    gr.addColorStop(1, 'rgba(255,255,255,0)');
  }
  g.fillStyle = gr;
  g.fillRect(0, 0, 128, 128);
  if (!ring) {
    // 별 십자 빛줄기
    g.globalCompositeOperation = 'lighter';
    g.fillStyle = 'rgba(255,255,255,0.9)';
    g.fillRect(60, 8, 8, 112);
    g.fillRect(8, 60, 112, 8);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** 빛기둥 텍스처: 아래 밝고 위로 사라짐, 가운데 세로 줄 */
function pillarTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 64; c.height = 128;
  const g = c.getContext('2d')!;
  const v = g.createLinearGradient(0, 128, 0, 0);
  v.addColorStop(0, 'rgba(255,255,255,0.9)');
  v.addColorStop(0.35, 'rgba(255,255,255,0.35)');
  v.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = v;
  g.fillRect(0, 0, 64, 128);
  // 가로로 가장자리 흐리게 (원통 둘레 따라 줄무늬)
  g.globalCompositeOperation = 'destination-in';
  const h = g.createLinearGradient(0, 0, 64, 0);
  h.addColorStop(0, 'rgba(255,255,255,0.35)');
  h.addColorStop(0.5, 'rgba(255,255,255,1)');
  h.addColorStop(1, 'rgba(255,255,255,0.35)');
  g.fillStyle = h;
  g.fillRect(0, 0, 64, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  t.repeat.set(3, 1);
  return t;
}

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0));
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const _c = new THREE.Color();
const _col = new THREE.Color();
const _qy = new THREE.Quaternion();
const _up = new THREE.Vector3(0, 1, 0);

export class RarityFx {
  readonly root = new THREE.Group();
  private readonly ringTex = radialTexture(true);
  private readonly starTex = radialTexture(false);
  private readonly pillarTex = pillarTexture();
  private readonly aura: THREE.InstancedMesh;
  private readonly pillar: THREE.InstancedMesh;
  private readonly points: THREE.Points;
  private readonly pPos = new Float32Array(MAX_SPARK * 3);
  private readonly pCol = new Float32Array(MAX_SPARK * 3);
  /** 반짝이 상태: 속도 y, 남은 수명, 처음 수명, 기본색 rgb */
  private readonly pVy = new Float32Array(MAX_SPARK);
  private readonly pLife = new Float32Array(MAX_SPARK);
  private readonly pLife0 = new Float32Array(MAX_SPARK);
  private readonly pBase = new Float32Array(MAX_SPARK * 3);
  private pNext = 0;
  /** 이번 프레임 동물: x, z, scale, tier, mutation(0 없음 1 은 2 금), 생성 누적치 */
  private readonly ent = new Float32Array(MAX_AURA * 5);
  private n = 0;
  /** 동물 자리별 반짝이 생성 누적 (프레임 사이 유지, 자리 번호 기준) */
  private readonly acc = new Float32Array(MAX_AURA);
  private t = 0;

  constructor() {
    const auraMat = new THREE.MeshBasicMaterial({ map: this.ringTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false });
    this.aura = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), auraMat, MAX_RING);
    this.aura.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(MAX_RING * 3), 3);
    this.aura.count = 0;
    this.aura.frustumCulled = false;
    this.aura.renderOrder = 1;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pPos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('color', new THREE.BufferAttribute(this.pCol, 3).setUsage(THREE.DynamicDrawUsage));
    const pg = new THREE.CylinderGeometry(0.42, 0.55, 1, 20, 1, true).translate(0, 0.5, 0);
    const pMat = new THREE.MeshBasicMaterial({ map: this.pillarTex, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, toneMapped: false });
    this.pillar = new THREE.InstancedMesh(pg, pMat, MAX_AURA);
    this.pillar.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(MAX_AURA * 3), 3);
    this.pillar.count = 0;
    this.pillar.frustumCulled = false;
    this.pillar.renderOrder = 2;
    this.points = new THREE.Points(g, new THREE.PointsMaterial({ size: 0.6, map: this.starTex, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
    this.points.frustumCulled = false;
    for (let i = 0; i < MAX_SPARK; i++) this.pPos[i * 3 + 1] = -1000;
    this.root.add(this.aura, this.pillar, this.points);
  }

  /** 이번 프레임에 이펙트를 붙일 동물 (scale = 보이는 크기 배율). 희귀 미만·변이 없음이면 무시 */
  add(x: number, z: number, scale: number, species: string, mutation: Mutation): void {
    const a = animalById(species);
    if (!a || this.n >= MAX_AURA) return;
    const tier = RARITY_ORDER.indexOf(a.rarity);
    const mut = mutation === 'gold' ? 2 : mutation === 'silver' ? 1 : 0;
    if (tier < AURA_FROM && mut === 0) return;
    const o = this.n * 5;
    this.ent[o] = x; this.ent[o + 1] = z; this.ent[o + 2] = scale; this.ent[o + 3] = tier; this.ent[o + 4] = mut;
    this.n++;
  }

  update(dt: number, visible: boolean): void {
    this.t += dt;
    this.root.visible = visible;
    const n = visible ? this.n : 0;
    this.n = 0;
    // 오라
    let ai = 0, pi = 0;
    for (let i = 0; i < n; i++) {
      const o = i * 5;
      const tier = this.ent[o + 3]!, mut = this.ent[o + 4]!, sc = this.ent[o + 2]!;
      if (tier < AURA_FROM && mut < 2) continue;
      const lvl = Math.max(0, tier - AURA_FROM);
      const pulse = 1 + 0.08 * Math.sin(this.t * 2.4 + i);
      const r = sc * (2.4 + lvl * 0.5) * pulse;
      const x = this.ent[o]!, z = this.ent[o + 1]!;
      if (tier >= MYTHIC) _col.setHSL((this.t * 0.25 + i * 0.13) % 1, 1, 0.6);
      else if (tier < AURA_FROM) _col.copy(GOLD);
      else _col.copy(TIER_COLOR[tier]!);
      // 바닥 원: 좋을수록 밝게, 숨 쉬듯
      _p.set(x, 0.04 + ai * 0.002, z);
      _m.compose(_p, _q, _s.set(r, r, 1));
      this.aura.setMatrixAt(ai, _m);
      _c.copy(_col).multiplyScalar((0.6 + lvl * 0.2) * (0.8 + 0.2 * Math.sin(this.t * 2.4 + i)));
      this.aura.setColorAt(ai, _c);
      ai++;
      // 물결: 에픽 이상 (금 변이도) 바깥으로 퍼지며 사라지는 링 2개 (반 박자 어긋남)
      if (tier >= EPIC || mut === 2) {
        const speed = tier >= LEGEND ? 0.9 : 0.6;
        for (let w = 0; w < 2; w++) {
          const u = (this.t * speed + w * 0.5 + i * 0.37) % 1;
          const rr = r * (0.6 + u * 1.3);
          _p.set(x, 0.05 + ai * 0.002, z);
          _m.compose(_p, _q, _s.set(rr, rr, 1));
          this.aura.setMatrixAt(ai, _m);
          _c.copy(_col).multiplyScalar((1 - u) * (0.7 + lvl * 0.15));
          this.aura.setColorAt(ai, _c);
          ai++;
        }
      }
      // 빛기둥: 전설 이상
      if (tier >= LEGEND && pi < MAX_AURA) {
        const h = sc * (tier >= MYTHIC ? 7 : 5) * (0.92 + 0.08 * Math.sin(this.t * 3 + i));
        const pr = sc * 1.1;
        _p.set(x, 0, z);
        _m.compose(_p, _qy.setFromAxisAngle(_up, this.t * 0.6 + i), _s.set(pr, h, pr));
        this.pillar.setMatrixAt(pi, _m);
        _c.copy(_col).multiplyScalar(tier >= MYTHIC ? 0.7 : 0.55);
        this.pillar.setColorAt(pi, _c);
        pi++;
      }
    }
    this.aura.count = ai;
    if (ai > 0) {
      this.aura.instanceMatrix.needsUpdate = true;
      if (this.aura.instanceColor) this.aura.instanceColor.needsUpdate = true;
    }
    this.pillar.count = pi;
    if (pi > 0) {
      this.pillar.instanceMatrix.needsUpdate = true;
      if (this.pillar.instanceColor) this.pillar.instanceColor.needsUpdate = true;
    }
    // 반짝이 생성
    for (let i = 0; i < n; i++) {
      const o = i * 5;
      const tier = this.ent[o + 3]!, mut = this.ent[o + 4]!, sc = this.ent[o + 2]!;
      const rate = (tier >= MYTHIC ? 30 : tier >= LEGEND ? 18 : tier >= EPIC ? 9 : tier >= AURA_FROM ? 3 : 0) + (mut === 2 ? 14 : mut === 1 ? 6 : 0);
      if (rate <= 0) continue;
      this.acc[i] = (this.acc[i] ?? 0) + rate * Math.sqrt(sc) * dt;
      while (this.acc[i]! >= 1) {
        this.acc[i] = this.acc[i]! - 1;
        const k = this.pNext;
        this.pNext = (k + 1) % MAX_SPARK;
        const ang = Math.random() * Math.PI * 2, rad = sc * (0.5 + Math.random() * 0.9);
        this.pPos[k * 3] = this.ent[o]! + Math.cos(ang) * rad;
        this.pPos[k * 3 + 1] = Math.random() * sc * 1.3;
        this.pPos[k * 3 + 2] = this.ent[o + 1]! + Math.sin(ang) * rad;
        this.pVy[k] = 0.5 + Math.random() * 0.9;
        const life = 0.9 + Math.random() * 0.8;
        this.pLife[k] = life; this.pLife0[k] = life;
        // 색: 금 변이 = 금, 은 = 은, 신화 = 무지개, 그 외 등급 색 (반은 흰빛)
        if (mut === 2 && Math.random() < 0.7) _c.copy(GOLD);
        else if (mut === 1 && Math.random() < 0.7) _c.copy(SILVER);
        else if (tier >= MYTHIC) _c.setHSL(Math.random(), 1, 0.65);
        else _c.copy(TIER_COLOR[Math.max(0, tier)]!).lerp(SILVER, Math.random() * 0.5);
        this.pBase[k * 3] = _c.r; this.pBase[k * 3 + 1] = _c.g; this.pBase[k * 3 + 2] = _c.b;
      }
    }
    for (let i = n; i < MAX_AURA; i++) this.acc[i] = 0;
    // 반짝이 움직임: 위로 떠오르며 깜빡이다 사라짐 (가산 혼합이라 색을 줄여서 흐리게)
    let live = false;
    for (let k = 0; k < MAX_SPARK; k++) {
      if (this.pLife[k]! <= 0) continue;
      live = true;
      const l = (this.pLife[k] = this.pLife[k]! - dt);
      if (l <= 0) { this.pPos[k * 3 + 1] = -1000; continue; }
      this.pPos[k * 3 + 1] = this.pPos[k * 3 + 1]! + this.pVy[k]! * dt;
      const u = l / this.pLife0[k]!;
      const f = Math.min(1, u * 3) * Math.min(1, (1 - u) * 6) * (0.75 + 0.25 * Math.sin(this.t * 18 + k));
      this.pCol[k * 3] = this.pBase[k * 3]! * f; this.pCol[k * 3 + 1] = this.pBase[k * 3 + 1]! * f; this.pCol[k * 3 + 2] = this.pBase[k * 3 + 2]! * f;
    }
    if (live) {
      (this.points.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
      (this.points.geometry.getAttribute('color') as THREE.BufferAttribute).needsUpdate = true;
    }
  }

  dispose(): void {
    this.root.removeFromParent();
    this.aura.geometry.dispose();
    (this.aura.material as THREE.Material).dispose();
    this.aura.dispose();
    this.pillar.geometry.dispose();
    (this.pillar.material as THREE.Material).dispose();
    this.pillar.dispose();
    this.pillarTex.dispose();
    this.points.geometry.dispose();
    (this.points.material as THREE.Material).dispose();
    this.ringTex.dispose();
    this.starTex.dispose();
  }
}
