/**
 * 총알 (사용자 2026-12-03 "다 총알처럼 생겨야"): 모든 총이 진짜 총알 모양 (탄피 + 뾰족한 탄두 + 테두리).
 * 좋은 총일수록 재질·색·빛이 화려해짐: 황동 → 색 탄두 → 빛나는 탄두 → 빛 고리 → 무지개. 날아갈 때 BulletTrail이 빙글 돌림.
 * 길이 방향 = +y. 크기 약 0.4m. 모양·재질은 총 id마다 한 번만 만들어 캐시 (연출 객체가 다시 씀).
 */
import * as THREE from 'three';

export interface ProjectileDef { trail: string; glow: string }

/** 총마다 비행운 색 (총알 색과 맞춤) */
export const PROJECTILE_COLORS: Record<string, ProjectileDef> = {
  cork_popper: { trail: '#ffc266', glow: '#ffe9b0' },
  pea_shooter: { trail: '#9ef07a', glow: '#c8ffb0' },
  bubble_rifle: { trail: '#9fe3ff', glow: '#e0f7ff' },
  twig_sniper: { trail: '#b8f08a', glow: '#e0ffc8' },
  candy_carbine: { trail: '#ff8fb3', glow: '#ffd0e0' },
  frost_longshot: { trail: '#8fd8ff', glow: '#e8fbff' },
  star_marksman: { trail: '#ffd84d', glow: '#fff3b0' },
  thunder_bolt: { trail: '#c77dff', glow: '#f0d8ff' },
  comet_lancer: { trail: '#7fc8ff', glow: '#e0f0ff' },
  dragon_scope: { trail: '#ff9a2e', glow: '#ffe0a0' },
  galaxy_piercer: { trail: '#b07dff', glow: '#e8d8ff' },
  rainbow_ray: { trail: '#ff6ad5', glow: '#ffffff' },
  candy_cannon: { trail: '#ff4d6d', glow: '#ffe0ea' },
  nova_blaster: { trail: '#4cc9f0', glow: '#fff3b0' },
};

const cache = new Map<string, THREE.Group>();

interface BulletSpec {
  /** 탄피 색, 탄두 색 */
  casing: string; tip: string;
  /** 탄두 발광 (0 = 금속) */
  glow?: number;
  /** 탄두 둘레 빛 (가산) 색 */
  halo?: string;
  /** 탄피를 감는 빛 고리 색 */
  ring?: string;
  /** 탄두 무지개 */
  rainbow?: boolean;
}
/** 총 순서대로: 흔한 황동 → 색 탄두 → 빛나는 탄두 → 빛 고리 → 무지개 */
const SPEC: Record<string, BulletSpec> = {
  cork_popper: { casing: '#d9a441', tip: '#c8683a' },
  pea_shooter: { casing: '#d9a441', tip: '#5fbf4a' },
  bubble_rifle: { casing: '#c9ced6', tip: '#4fc3ff', glow: 0.3 },
  twig_sniper: { casing: '#b8913c', tip: '#2f9e5a', glow: 0.3 },
  candy_carbine: { casing: '#e8e8ee', tip: '#ff5c9a', glow: 0.5 },
  frost_longshot: { casing: '#b9d6ee', tip: '#8fe3ff', glow: 0.8, halo: '#9fe6ff' },
  star_marksman: { casing: '#f1c84b', tip: '#fff06a', glow: 0.9, halo: '#ffe86b' },
  thunder_bolt: { casing: '#3b3550', tip: '#c77dff', glow: 1.1, halo: '#b06cff' },
  comet_lancer: { casing: '#dfe6f0', tip: '#7fc8ff', glow: 1.1, halo: '#9fd8ff', ring: '#7fc8ff' },
  dragon_scope: { casing: '#6a1a12', tip: '#ff8a1e', glow: 1.4, halo: '#ff6a00', ring: '#ffb020' },
  galaxy_piercer: { casing: '#1c1430', tip: '#a46bff', glow: 1.3, halo: '#8a5cff', ring: '#e0c8ff' },
  rainbow_ray: { casing: '#ffffff', tip: '#ffffff', glow: 0.6, halo: '#ff9ad5', ring: '#ffffff', rainbow: true },
  candy_cannon: { casing: '#fff0f5', tip: '#ff4d6d', glow: 1.2, halo: '#ff7a9a', ring: '#ffd670' },
  nova_blaster: { casing: '#12163a', tip: '#7ff0ff', glow: 1.6, halo: '#4cc9f0', ring: '#fff3b0', rainbow: false },
};

let haloTex: THREE.CanvasTexture | null = null;
function haloTexture(): THREE.CanvasTexture {
  if (haloTex) return haloTex;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,1)');
  gr.addColorStop(0.4, 'rgba(255,255,255,.45)');
  gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, 64, 64);
  haloTex = new THREE.CanvasTexture(c);
  return haloTex;
}

/** 탄두: 끝이 둥글게 뾰족한 회전체 (오지브) */
function ogive(r: number, len: number): THREE.LatheGeometry {
  const pts: THREE.Vector2[] = [];
  for (let i = 0; i <= 12; i++) {
    const t = i / 12;
    pts.push(new THREE.Vector2(Math.max(0.0005, r * Math.pow(Math.cos((t * Math.PI) / 2), 0.75)), t * len));
  }
  return new THREE.LatheGeometry(pts, 24);
}

function build(id: string): THREE.Group {
  const g = new THREE.Group();
  const sp = SPEC[id] ?? SPEC.cork_popper!;
  const add = (geo: THREE.BufferGeometry, mat: THREE.Material, y = 0): THREE.Mesh => {
    const m = new THREE.Mesh(geo, mat);
    m.position.y = y;
    g.add(m);
    return m;
  };
  const R = 0.075;
  const metal = (color: string, o: Partial<THREE.MeshStandardMaterialParameters> = {}): THREE.MeshStandardMaterial =>
    new THREE.MeshStandardMaterial({ color, metalness: 0.55, roughness: 0.3, emissive: color, emissiveIntensity: 0.12, ...o });
  // 탄피 + 아래 테두리 + 탄두 이음 홈
  add(new THREE.CylinderGeometry(R, R, 0.24, 24), metal(sp.casing), -0.04);
  add(new THREE.CylinderGeometry(R * 1.1, R * 1.1, 0.03, 24), metal(sp.casing, { color: new THREE.Color(sp.casing).multiplyScalar(0.8) }), -0.165);
  add(new THREE.CylinderGeometry(R * 1.01, R * 1.01, 0.018, 24), metal('#3a2c20', { metalness: 0.2, emissiveIntensity: 0 }), 0.07);
  // 탄두
  let tipMat: THREE.Material;
  if (sp.rainbow) {
    const geo = ogive(R, 0.2).toNonIndexed();
    const pos = geo.getAttribute('position');
    const col = new Float32Array(pos.count * 3);
    const c = new THREE.Color();
    for (let i = 0; i < pos.count; i++) { c.setHSL((pos.getY(i) / 0.2 + Math.atan2(pos.getZ(i), pos.getX(i)) / (Math.PI * 2)) % 1, 1, 0.62); col.set([c.r, c.g, c.b], i * 3); }
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    tipMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.25, emissive: '#ffffff', emissiveIntensity: 0.35 });
    add(geo, tipMat, 0.08);
  } else {
    tipMat = metal(sp.tip, { emissiveIntensity: sp.glow ?? 0.15, metalness: sp.glow ? 0.2 : 0.7 });
    add(ogive(R, 0.2), tipMat, 0.08);
  }
  // 탄두 둘레 빛
  if (sp.halo) {
    const h = new THREE.Sprite(new THREE.SpriteMaterial({ map: haloTexture(), color: sp.halo, transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending }));
    h.scale.setScalar(0.42 + (sp.glow ?? 0) * 0.12);
    h.position.y = 0.12;
    g.add(h);
  }
  // 빛 고리 두 개 (탄피를 감음, 같이 돎)
  if (sp.ring) {
    const rm = new THREE.MeshBasicMaterial({ color: sp.ring, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false });
    for (const y of [-0.1, 0.0]) { const r = add(new THREE.TorusGeometry(R * 1.45, 0.009, 8, 32), rm, y); r.rotation.x = Math.PI / 2; }
  }
  g.traverse((o) => { o.castShadow = false; });
  return g;
}

/** 총알 모델 (총 id마다 하나, 공유: 돌려받은 그룹을 다른 부모에 붙이면 이전 부모에서 빠짐) */
export function projectileFor(gunId: string): THREE.Group {
  let g = cache.get(gunId);
  if (!g) { g = build(gunId); cache.set(gunId, g); }
  return g;
}

/** 도감 지역 보상 총알 꼬리 색 (지역 1~8: 건초, 나뭇잎, 모래, 덩굴, 눈송이, 늪 거품, 구름, 용암) */
export const TRAIL_COLORS: readonly string[] = ['', '#f2d16b', '#7ed957', '#ffcf6b', '#3fbf6f', '#dff6ff', '#8fd18a', '#ffffff', '#ff6a2e', '#ff8fc7', '#b9a7ff'];
export const TRAIL_KEYS: readonly string[] = ['', 'hay', 'leaf', 'sand', 'vine', 'snow', 'bubble', 'cloud', 'lava', 'sprinkle', 'stardust'];
