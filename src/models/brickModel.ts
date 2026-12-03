/**
 * 브릭 모델 → three.
 * - 동물: 종마다 합친 지오메트리 하나 + InstancedMesh 하나(AnimalCrowd). 그리기 호출 = 보이는 종 수.
 *   다리·머리·꼬리 움직임은 정점 셰이더(부위별 aPivot·aSwing, 개체별 aPhase·aMove·aTint).
 * - 총: 합친 지오메트리 Mesh (길이 1로 정규화, 총구 -z, PlayerAvatar 장착값 SNIPER_MOUNT 기준).
 * 공유 리소스(합친 지오메트리, 재질)는 모듈 캐시: 개체를 지울 때 dispose하지 않음.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { animalById, type Mutation } from '../sim/content.ts';
import type { KitModel } from '../world/kit';
import { CELL_H, type BrickModelDef, type BrickName, type BrickPart, type PartGroup } from './modelDef.ts';

/** 키트 원본 단위: 스터드 간격, 플레이트 높이 */
export const STUD = 0.079;
export const PLATE = 0.032;

const ANIMAL_DEFS = import.meta.glob<BrickModelDef>('./animals/*.json', { eager: true, import: 'default' });
const GUN_DEFS = import.meta.glob<BrickModelDef>('./guns/*.json', { eager: true, import: 'default' });
const PROP_DEFS = import.meta.glob<BrickModelDef>('./props/*.json', { eager: true, import: 'default' });
const byId = (m: Record<string, BrickModelDef>): Map<string, BrickModelDef> => new Map(Object.values(m).map((d) => [d.id, d]));
const animalDefs = byId(ANIMAL_DEFS);
const gunDefs = byId(GUN_DEFS);

export function hasAnimalModel(id: string): boolean { return animalDefs.has(id); }
export function hasGunModel(id: string): boolean { return gunDefs.has(id); }

const SWING: Record<PartGroup, number> = { body: 0, legA: 1, legB: -1, head: 2, tail: 3 };
const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3(1, 1, 1);
const _c = new THREE.Color();

function partHeight(b: BrickName): number {
  if (b === 'cell') return CELL_H;
  if (b === 'stud') return CELL_H * 0.22;
  return b.startsWith('plate') ? 1 : 3;
}

function legKey(p: BrickPart): string {
  const g = p.group ?? 'body';
  return p.brick === 'cell' || p.brick === 'stud' ? `${g}|${Math.sign(p.x)}|${Math.sign(p.z)}` : `${g}|${p.x}|${p.z}`;
}

/** 부위별 회전 중심: 다리 = 그 다리 기둥 꼭대기, 머리 = 머리 아래 뒤, 꼬리 = 꼬리 앞, 몸 = 원점 (스터드·플레이트 단위) */
function pivots(parts: readonly BrickPart[]): Array<[number, number, number]> {
  const groupBox = new Map<PartGroup, { minY: number; maxY: number; minZ: number; maxZ: number }>();
  const legTop = new Map<string, number>();
  /** 작은 브릭 다리: 다리 하나 = 여러 칸 기둥이라 다리 전체가 한 축으로 돌게 (앞뒤·좌우 부호로 묶고 z 평균) */
  const legZ = new Map<string, [number, number]>();
  for (const p of parts) {
    const g = p.group ?? 'body';
    const top = p.y + partHeight(p.brick);
    if (g === 'legA' || g === 'legB') {
      const k = legKey(p);
      legTop.set(k, Math.max(legTop.get(k) ?? -1e9, top));
      if (p.brick === 'cell' || p.brick === 'stud') { const z = legZ.get(k) ?? [0, 0]; z[0] += p.z; z[1]++; legZ.set(k, z); }
    }
    const b = groupBox.get(g) ?? { minY: 1e9, maxY: -1e9, minZ: 1e9, maxZ: -1e9 };
    b.minY = Math.min(b.minY, p.y); b.maxY = Math.max(b.maxY, top);
    b.minZ = Math.min(b.minZ, p.z); b.maxZ = Math.max(b.maxZ, p.z);
    groupBox.set(g, b);
  }
  return parts.map((p) => {
    const g = p.group ?? 'body';
    if (g === 'legA' || g === 'legB') {
      const k = legKey(p), z = legZ.get(k);
      return [p.x, legTop.get(k)!, z ? z[0] / z[1] : p.z];
    }
    const b = groupBox.get(g)!;
    if (g === 'head') return [0, b.minY, b.minZ - 0.5];
    if (g === 'tail') return [0, (b.minY + b.maxY) / 2, b.maxZ + 0.5];
    return [0, 0, 0];
  });
}

/** 정의 → 합친 지오메트리 (position, normal, color, aPivot, aSwing). 키트 단위, y 바닥 = 0 */
/**
 * 부품마다 부풀림 단계: 닿거나 겹치는 부품끼리는 같은 단계가 안 되게 (탐욕 색칠) → 같은 평면 면이 늘 0.67mm(월드 2.7mm) 이상 떨어짐.
 * 상자 = 부품 원점 ± 키트 경계 상자 × 크기 (회전 90° 단위는 x·z를 바꿈)
 */
const LEVELS = 29;
function zLevels(def: BrickModelDef, kit: Record<BrickName, KitModel>): number[] {
  const boxes = def.parts.map((p) => {
    const g = kit[p.brick].geometry;
    if (!g.boundingBox) g.computeBoundingBox();
    const b = g.boundingBox!;
    const sc = p.scale ?? 1;
    const swap = ((p.rotY ?? 0) % 2) !== 0;
    const ex = (swap ? Math.max(-b.min.z, b.max.z) : Math.max(-b.min.x, b.max.x)) * sc;
    const ez = (swap ? Math.max(-b.min.x, b.max.x) : Math.max(-b.min.z, b.max.z)) * sc;
    const x = p.x * STUD, y = p.y * PLATE, z = p.z * STUD;
    return [x - ex, x + ex, y + b.min.y * sc, y + b.max.y * sc, z - ez, z + ez] as const;
  });
  const out: number[] = [];
  const e = 1e-4;
  for (let i = 0; i < boxes.length; i++) {
    const a = boxes[i]!;
    const used = new Set<number>();
    for (let j = 0; j < i; j++) {
      const b = boxes[j]!;
      if (a[0] <= b[1] + e && b[0] <= a[1] + e && a[2] <= b[3] + e && b[2] <= a[3] + e && a[4] <= b[5] + e && b[4] <= a[5] + e) used.add(out[j]!);
    }
    // 가장 작은 빈 단계 (닿는 부품이 보통 몇 개뿐이라 대부분 0~4단계 → 튀어나옴 최소)
    let lvl = 0;
    while (used.has(lvl) && lvl < LEVELS - 1) lvl++;
    out.push(lvl);
  }
  return out;
}

/** 부품 깊이 단계만큼 깊이를 앞당김 (부품별 polygon offset). 화면 깊이 기준이라 거리와 상관없이 같은 평면 면이 갈림 */
// 15m에서 단계당 약 1.7mm (깊이 정밀도 0.13mm보다 훨씬 큼, 진짜로 앞뒤인 면은 안 뒤집힐 만큼 작음)
const DEPTH_BIAS = '0.0000015';
export function depthBiasChunk(): { decl: string; body: string } {
  return { decl: 'attribute float aLevel;', body: `gl_Position.z -= aLevel * ${DEPTH_BIAS} * gl_Position.w;` };
}
export function addDepthBias(m: THREE.Material, key: string): void {
  const prev = m.onBeforeCompile;
  m.onBeforeCompile = (shader, r) => {
    prev?.call(m, shader, r);
    const c = depthBiasChunk();
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
${c.decl}`)
      .replace('#include <project_vertex>', `#include <project_vertex>
${c.body}`);
  };
  m.customProgramCacheKey = () => key;
}

export function buildBrickGeometry(def: BrickModelDef, kit: Record<BrickName, KitModel>): THREE.BufferGeometry {
  const piv = pivots(def.parts);
  const levels = zLevels(def, kit);
  // 작은 칸(cell)은 인덱스 없는 지오메트리 → 같이 합치는 다른 부품(눈 등)도 인덱스를 풀어 맞춤
  const flat = def.parts.some((p) => p.brick === 'cell');
  const geos = def.parts.map((p, i) => {
    const src = kit[p.brick].geometry;
    let g = new THREE.BufferGeometry();
    g.setAttribute('position', src.getAttribute('position').clone());
    g.setAttribute('normal', src.getAttribute('normal').clone());
    if (src.index) g.setIndex(src.index.clone());
    if (flat && g.index) { const f = g.toNonIndexed(); g.dispose(); g = f; }
    _q.setFromEuler(_e.set(0, ((p.rotY ?? 0) * Math.PI) / 2, 0));
    // 같은 면이 겹치면 Z-파이팅(일렁임, 예: 뿔·눈이 머리 옆면과 같은 평면). 모양은 그대로 두고
    // 부품마다 깊이 단계(aLevel)를 줘서 셰이더가 깊이를 조금씩 앞당김 (addDepthBias): 닿는 부품끼리 다른 단계 → 늘 한쪽이 이김
    const ps = p.scale ?? 1;
    _m.compose(_p.set(p.x * STUD, p.y * PLATE, p.z * STUD), _q, _s.set(ps, ps, ps));
    _s.set(1, 1, 1);
    g.applyMatrix4(_m);
    const n = g.getAttribute('position').count;
    _c.set(p.color);
    const col = new Float32Array(n * 3), pv = new Float32Array(n * 3), sw = new Float32Array(n);
    const lv = new Float32Array(n).fill(levels[i]!);
    const [px, py, pz] = piv[i]!;
    const swing = SWING[p.group ?? 'body'];
    for (let v = 0; v < n; v++) {
      col[v * 3] = _c.r; col[v * 3 + 1] = _c.g; col[v * 3 + 2] = _c.b;
      pv[v * 3] = px * STUD; pv[v * 3 + 1] = py * PLATE; pv[v * 3 + 2] = pz * STUD;
      sw[v] = swing;
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setAttribute('aPivot', new THREE.BufferAttribute(pv, 3));
    g.setAttribute('aSwing', new THREE.BufferAttribute(sw, 1));
    g.setAttribute('aLevel', new THREE.BufferAttribute(lv, 1));
    return g;
  });
  const merged = mergeGeometries(geos)!;
  for (const g of geos) g.dispose();
  merged.computeBoundingSphere();
  return merged;
}

// ---------- 동물 ----------

const animalGeoCache = new Map<string, THREE.BufferGeometry>();
let animalMaterial: THREE.MeshStandardMaterial | null = null;
const uTime = { value: 0 };

function getAnimalMaterial(): THREE.MeshStandardMaterial {
  if (animalMaterial) return animalMaterial;
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0 });
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = uTime;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        uniform float uTime;
        attribute vec3 aPivot;
        attribute float aSwing;
        attribute float aPhase;
        attribute float aMove;
        attribute vec4 aTint;
        attribute float aFx;
        varying float vFx;
        varying vec3 vFxPos;
        vec3 rotX(vec3 p, vec3 c, float a) { p -= c; float s = sin(a), k = cos(a); return vec3(p.x, p.y * k - p.z * s, p.y * s + p.z * k) + c; }
        vec3 rotY(vec3 p, vec3 c, float a) { p -= c; float s = sin(a), k = cos(a); return vec3(p.x * k + p.z * s, p.y, -p.x * s + p.z * k) + c; }`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        float tt = uTime * 9.0 + aPhase;
        if (abs(aSwing) > 0.5 && abs(aSwing) < 1.5) transformed = rotX(transformed, aPivot, sin(tt) * 0.65 * aMove * aSwing);
        else if (aSwing > 1.5 && aSwing < 2.5) transformed = rotX(transformed, aPivot, sin(uTime * 2.0 + aPhase) * 0.06 + aMove * sin(tt * 2.0) * 0.05);
        else if (aSwing > 2.5) transformed = rotY(transformed, aPivot, sin(uTime * 6.0 + aPhase) * (0.35 + 0.25 * aMove));
        transformed.y += aMove * abs(sin(tt)) * 0.018 + (1.0 - aMove) * (sin(uTime * 2.4 + aPhase) * 0.5 + 0.5) * 0.004;`)
      .replace('#include <color_vertex>', `#include <color_vertex>
        vColor.rgb = mix(vColor.rgb, aTint.rgb, aTint.a);
        vFx = aFx;
        vFxPos = position;`);
    // 등급 효과: 영웅 = 보랏빛 맥동, 전설 = 금빛 발광 맥동, 신화 = 무지개 색 순환 발광
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform float uTime;
        varying float vFx;
        varying vec3 vFxPos;`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        if (vFx > 0.5) {
          float pulse = 0.5 + 0.5 * sin(uTime * 3.0 + vFxPos.y * 6.0);
          vec3 fxc = vFx < 1.5 ? vec3(0.55, 0.25, 0.95) : vFx < 2.5 ? vec3(1.0, 0.78, 0.25)
            : 0.5 + 0.5 * cos(6.2831 * (uTime * 0.3 + vFxPos.y * 4.0 + vec3(0.0, 0.33, 0.67)));
          totalEmissiveRadiance += fxc * (vFx < 1.5 ? 0.12 + 0.18 * pulse : 0.22 + 0.38 * pulse);
        }`);
  };
  m.customProgramCacheKey = () => 'brick-animal-v2';
  addDepthBias(m, 'brick-animal-v3');
  animalMaterial = m;
  return m;
}

export function animalGeometry(id: string, kit: Record<BrickName, KitModel>): THREE.BufferGeometry {
  let g = animalGeoCache.get(id);
  if (!g) {
    const def = animalDefs.get(id);
    if (!def) throw new Error(`동물 모델 없음: ${id}`);
    g = buildBrickGeometry(def, kit);
    // 등급 효과 단계 (종마다 고정): 영웅 1, 전설 2, 신화 3
    const r = animalById(id)?.rarity;
    const fx = r === 'epic' ? 1 : r === 'legendary' ? 2 : r === 'mythic' ? 3 : 0;
    g.setAttribute('aFx', new THREE.BufferAttribute(new Float32Array(g.getAttribute('position').count).fill(fx), 1));
    animalGeoCache.set(id, g);
  }
  return g;
}

/** 종별 기본 크기: 앞 지역은 작고 뒤 지역일수록 큼 (1지역 0.75 → 8지역 1.8) */
export function speciesScale(id: string): number {
  const z = animalById(id)?.zone ?? 1;
  // 지역 8(×1.8)에서 멈춤: 9·10 지역 동물까지 더 키우면 울타리를 꽉 메움 (2026-12-02)
  return 0.75 + Math.min(z - 1, 7) * 0.15;
}

/** 크기별 보이는 배율 */
// 참고작: 큰 등급은 엄청 큼 (사용자 2026-12-02). 예전 1.35 / 1.8 / 2.5
export const SIZE_SCALE = { normal: 1, big: 1.6, huge: 2.4, colossal: 3.6 } as const;
/** 등급별 최소 크기: 작은 동물(1지역 토끼 등)도 HUGE·거대면 확실히 커 보이게 (사용자 2026-12-02 "우와 할 정도") */
export const SIZE_MIN = { normal: 0, big: 1.5, huge: 2.6, colossal: 4 } as const;
/** 동물 보이는 크기 = 종 기본 × 등급, 등급별 최소값 이상 */
export function bodyScale(species: string, size: keyof typeof SIZE_SCALE): number {
  return Math.max(SIZE_SCALE[size] * speciesScale(species), SIZE_MIN[size]);
}
/** 키트 단위 → 월드: 스터드 0.079 × 4 ≈ 0.32m, 몸길이 4스터드 ≈ 1.3m */
export const ANIMAL_WORLD_SCALE = 4;
const TINT: Record<Mutation, [number, number, number, number]> = {
  none: [1, 1, 1, 0],
  // 은빛: 살짝만 섞음 (0.55는 무늬가 다 지워져 색 없는 동물처럼 보였음, 사용자 2026-12-03)
  silver: [0.82, 0.88, 1, 0.3],
  gold: [1, 0.78, 0.18, 0.6],
};

export interface AnimalHandle { species: string; index: number }

/** 무리 사본 지오메트리 해제: 종 캐시와 공유하는 정점 속성·인덱스는 먼저 떼어 냄 (dispose가 공유 GPU 버퍼를 지우지 않게) */
const OWN_ATTRS = new Set(['aPhase', 'aMove', 'aTint']);
function disposeBucketGeometry(g: THREE.BufferGeometry): void {
  for (const k of Object.keys(g.attributes)) if (!OWN_ATTRS.has(k)) g.deleteAttribute(k);
  g.setIndex(null);
  g.dispose();
}

interface Bucket {
  mesh: THREE.InstancedMesh;
  phase: THREE.InstancedBufferAttribute;
  move: THREE.InstancedBufferAttribute;
  tint: THREE.InstancedBufferAttribute;
  handles: AnimalHandle[];
}

/** 같은 종을 InstancedMesh 하나로. add/remove는 칸 재배치만 (지오메트리·재질 공유) */
export class AnimalCrowd {
  readonly root = new THREE.Group();
  private readonly buckets = new Map<string, Bucket>();
  private readonly kit: Record<BrickName, KitModel>;
  private nextPhase = 0;

  constructor(kit: Record<BrickName, KitModel>) {
    this.kit = kit;
  }

  private bucket(species: string, need: number): Bucket {
    let b = this.buckets.get(species);
    if (b && b.mesh.instanceMatrix.count >= need) return b;
    const cap = Math.max(4, need * 2);
    // 얕은 사본: 정점 속성·인덱스는 종 캐시 것을 그대로 참조하고 개체별 속성만 이 사본에 붙임
    const base = animalGeometry(species, this.kit);
    const geo = new THREE.BufferGeometry();
    for (const k of Object.keys(base.attributes)) geo.setAttribute(k, base.getAttribute(k));
    geo.setIndex(base.index);
    geo.boundingSphere = base.boundingSphere;
    const phase = new THREE.InstancedBufferAttribute(new Float32Array(cap), 1);
    const move = new THREE.InstancedBufferAttribute(new Float32Array(cap), 1);
    const tint = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4);
    phase.setUsage(THREE.DynamicDrawUsage); move.setUsage(THREE.DynamicDrawUsage); tint.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aPhase', phase); geo.setAttribute('aMove', move); geo.setAttribute('aTint', tint);
    const mesh = new THREE.InstancedMesh(geo, getAnimalMaterial(), cap);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    mesh.count = 0;
    const handles: AnimalHandle[] = [];
    if (b) {
      // 옮겨 담기
      for (let i = 0; i < b.handles.length; i++) {
        b.mesh.getMatrixAt(i, _m); mesh.setMatrixAt(i, _m);
        phase.setX(i, b.phase.getX(i)); move.setX(i, b.move.getX(i));
        tint.setXYZW(i, b.tint.getX(i), b.tint.getY(i), b.tint.getZ(i), b.tint.getW(i));
        handles.push(b.handles[i]!);
      }
      mesh.count = b.mesh.count;
      this.root.remove(b.mesh);
      disposeBucketGeometry(b.mesh.geometry);
      b.mesh.dispose();
    }
    this.root.add(mesh);
    b = { mesh, phase, move, tint, handles };
    this.buckets.set(species, b);
    return b;
  }

  add(species: string, mutation: Mutation = 'none'): AnimalHandle {
    const cur = this.buckets.get(species)?.handles.length ?? 0;
    const b = this.bucket(species, cur + 1);
    const h: AnimalHandle = { species, index: b.handles.length };
    b.handles.push(h);
    b.mesh.count = b.handles.length;
    b.mesh.visible = true;
    b.phase.setX(h.index, (this.nextPhase = (this.nextPhase + 2.399) % (Math.PI * 2)));
    b.move.setX(h.index, 0);
    b.phase.needsUpdate = b.move.needsUpdate = true;
    this.setTint(h, mutation);
    return h;
  }

  setTransform(h: AnimalHandle, x: number, y: number, z: number, yaw: number, scale: number): void {
    const b = this.buckets.get(h.species)!;
    _q.setFromEuler(_e.set(0, yaw, 0));
    const s = scale * ANIMAL_WORLD_SCALE;
    b.mesh.setMatrixAt(h.index, _m.compose(_p.set(x, y, z), _q, _s.set(s, s, s)));
    _s.set(1, 1, 1);
    b.mesh.instanceMatrix.needsUpdate = true;
  }

  setMoving(h: AnimalHandle, v: number): void {
    const b = this.buckets.get(h.species)!;
    if (b.move.getX(h.index) === v) return;
    b.move.setX(h.index, v);
    b.move.needsUpdate = true;
  }

  setTint(h: AnimalHandle, mutation: Mutation): void {
    const b = this.buckets.get(h.species)!;
    const t = TINT[mutation];
    b.tint.setXYZW(h.index, t[0], t[1], t[2], t[3]);
    b.tint.needsUpdate = true;
  }

  /** 조준 하이라이트: 흰빛을 k만큼 섞음 (0 = 원래 색, 변이 없는 개체 전용) */
  setHighlight(h: AnimalHandle, k: number): void {
    const b = this.buckets.get(h.species);
    if (!b || h.index < 0) return;
    if (b.tint.getW(h.index) === k) return;
    b.tint.setXYZW(h.index, 1, 1, 0.92, k);
    b.tint.needsUpdate = true;
  }

  remove(h: AnimalHandle): void {
    const b = this.buckets.get(h.species);
    if (!b || b.handles[h.index] !== h) return;
    const last = b.handles.length - 1;
    if (h.index !== last) {
      const moved = b.handles[last]!;
      b.mesh.getMatrixAt(last, _m); b.mesh.setMatrixAt(h.index, _m);
      b.phase.setX(h.index, b.phase.getX(last)); b.move.setX(h.index, b.move.getX(last));
      b.tint.setXYZW(h.index, b.tint.getX(last), b.tint.getY(last), b.tint.getZ(last), b.tint.getW(last));
      moved.index = h.index;
      b.handles[h.index] = moved;
    }
    b.handles.pop();
    h.index = -1;
    b.mesh.count = b.handles.length;
    b.mesh.visible = b.mesh.count > 0;
    b.mesh.instanceMatrix.needsUpdate = b.phase.needsUpdate = b.move.needsUpdate = b.tint.needsUpdate = true;
  }

  /** 모든 무리가 같은 시계 (uTime 공유) */
  static tick(dt: number): void {
    uTime.value += dt;
  }

  dispose(): void {
    for (const b of this.buckets.values()) {
      disposeBucketGeometry(b.mesh.geometry);
      b.mesh.dispose();
    }
    this.buckets.clear();
    this.root.removeFromParent();
  }
}

// ---------- 총 ----------

const gunGeoCache = new Map<string, THREE.BufferGeometry>();
let gunMaterial: THREE.MeshStandardMaterial | null = null;

export function gunGeometry(id: string, kit: Record<BrickName, KitModel>): THREE.BufferGeometry {
  let g = gunGeoCache.get(id);
  if (g) return g;
  const def = gunDefs.get(id);
  if (!def) throw new Error(`총 모델 없음: ${id}`);
  g = buildBrickGeometry(def, kit);
  g.deleteAttribute('aPivot');
  g.deleteAttribute('aSwing');
  g.computeBoundingBox();
  const bb = g.boundingBox!;
  const len = bb.max.z - bb.min.z;
  g.translate(-(bb.min.x + bb.max.x) / 2, -(bb.min.y + bb.max.y) / 2, -(bb.min.z + bb.max.z) / 2);
  g.scale(1 / len, 1 / len, 1 / len);
  g.computeBoundingSphere();
  gunGeoCache.set(id, g);
  return g;
}

/** 손에 들거나 진열할 총 (지오메트리·재질 공유: 이 Mesh를 버릴 때 dispose하지 말 것. PlayerAvatar는 재질을 복제해서 씀) */
export function makeGun(id: string, kit: Record<BrickName, KitModel>): THREE.Mesh {
  if (!gunMaterial) { gunMaterial = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5 }); addDepthBias(gunMaterial, 'brick-gun-v1'); }
  const mesh = new THREE.Mesh(gunGeometry(id, kit), gunMaterial);
  mesh.castShadow = true;
  mesh.userData.gunId = id;
  return mesh;
}

// ---------- 소품 (알) ----------

let eggGeo: THREE.BufferGeometry | null = null;

/** 층층이 쌓은 브릭 알 (흰 계열 정점 색, 재질 color로 등급 색을 곱함). 바닥 = y 0, 키트 단위 */
/** 동물 모델에서 가장 많이 쓴 색 두 개 (몸 색, 무늬 색). 종마다 캐시 */
const animalPalette = new Map<string, [THREE.Color, THREE.Color]>();
export function paletteOf(species: string, kit: Record<BrickName, KitModel>): [THREE.Color, THREE.Color] {
  let p = animalPalette.get(species);
  if (p) return p;
  const col = animalGeometry(species, kit).getAttribute('color');
  const count = new Map<string, number>();
  if (col) for (let i = 0; i < col.count; i++) {
    const k = `${Math.round(col.getX(i) * 20)},${Math.round(col.getY(i) * 20)},${Math.round(col.getZ(i) * 20)}`;
    count.set(k, (count.get(k) ?? 0) + 1);
  }
  const top = [...count.entries()].sort((a, b) => b[1] - a[1]).map(([k]) => { const [r, g, b] = k.split(',').map((v) => Number(v) / 20); return new THREE.Color(r, g, b); });
  const main = top[0] ?? new THREE.Color('#ffffff');
  // 무늬 색: 몸 색과 충분히 다른 것 (없으면 몸 색을 진하게)
  const accent = top.find((c) => Math.abs(c.r - main.r) + Math.abs(c.g - main.g) + Math.abs(c.b - main.b) > 0.35) ?? main.clone().multiplyScalar(0.6);
  p = [main, accent];
  animalPalette.set(species, p);
  return p;
}

/** 알을 그 동물 색으로: 몸 색 바탕에 가운데 굵은 띠 + 아래 얇은 띠 (참고작: 북극곰 알 = 흰 바탕 빨간 목도리 띠) */
export function paintEgg(egg: THREE.Mesh, main: THREE.Color, accent: THREE.Color): void {
  const geo = egg.geometry as THREE.BufferGeometry;
  const pos = geo.getAttribute('position');
  const col = geo.getAttribute('color') as THREE.BufferAttribute;
  if (!col) return;
  geo.computeBoundingBox();
  const bb = geo.boundingBox!;
  const h = bb.max.y - bb.min.y || 1;
  for (let i = 0; i < pos.count; i++) {
    const y = (pos.getY(i) - bb.min.y) / h;
    const band = (y > 0.38 && y < 0.52) || (y > 0.2 && y < 0.25);
    const c = band ? accent : main;
    // 아래쪽은 조금 어둡게 (입체감)
    const shade = 0.82 + 0.18 * Math.min(1, y * 1.6);
    col.setXYZ(i, c.r * shade, c.g * shade, c.b * shade);
  }
  col.needsUpdate = true;
}

export function makeEgg(kit: Record<BrickName, KitModel>): THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial> {
  if (!eggGeo) {
    const def = Object.values(PROP_DEFS).find((d) => d.id === 'egg');
    if (!def) throw new Error('알 모델 없음');
    eggGeo = buildBrickGeometry(def, kit);
    eggGeo.deleteAttribute('aPivot');
    eggGeo.deleteAttribute('aSwing');
  }
  // 알은 연출당 하나: 지오메트리를 복제해 정점 색을 잡은 동물 색으로 다시 칠함 (paintEgg). 게임 내내 재사용
  const eggMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45 });
  addDepthBias(eggMat, 'brick-egg-v1');
  const mesh = new THREE.Mesh(eggGeo.clone(), eggMat);
  mesh.castShadow = true;
  return mesh;
}
