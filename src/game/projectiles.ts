/**
 * 총마다 다른 총알 (사용자 2026-12-02): 코르크 뽕총 = 코르크 마개, 완두콩 총 = 완두콩, 비눗방울 = 비눗방울, 나뭇가지 = 나무 다트,
 * 사탕 = 줄무늬 사탕, 서리 = 얼음 결정, 별 = 별, 번개 = 전기 구슬, 혜성 = 혜성, 드래곤 = 불덩이, 은하 = 별빛 구슬, 무지개 = 무지개 결정.
 * 길이 방향 = +y (BulletTrail이 진행 방향으로 돌림). 크기는 약 0.3~0.4m (뒤에서 따라가는 카메라에서 잘 보이게).
 * 모양·재질은 총 id마다 한 번만 만들어 캐시 (연출 객체가 다시 씀).
 */
import * as THREE from 'three';

export interface ProjectileDef { trail: string; glow: string }

/** 총마다 비행운 색 (총알 색과 맞춤) */
export const PROJECTILE_COLORS: Record<string, ProjectileDef> = {
  cork_popper: { trail: '#fff3c4', glow: '#ffe9b0' },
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

function std(color: string, o: Partial<THREE.MeshStandardMaterialParameters> = {}): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.4, ...o });
}

function stripeTex(a: string, b: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 64; c.height = 64;
  const g = c.getContext('2d')!;
  g.fillStyle = a; g.fillRect(0, 0, 64, 64);
  g.fillStyle = b;
  for (let i = -64; i < 128; i += 16) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i + 8, 0); g.lineTo(i + 8 + 64, 64); g.lineTo(i + 64, 64); g.closePath(); g.fill(); }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

function starShape(r1: number, r2: number, n = 5): THREE.Shape {
  const s = new THREE.Shape();
  for (let i = 0; i <= n * 2; i++) {
    const r = i % 2 ? r2 : r1, a = (i / (n * 2)) * Math.PI * 2 + Math.PI / 2;
    if (i === 0) s.moveTo(Math.cos(a) * r, Math.sin(a) * r); else s.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  return s;
}

function build(id: string): THREE.Group {
  const g = new THREE.Group();
  const add = (geo: THREE.BufferGeometry, mat: THREE.Material, y = 0, rx = 0): THREE.Mesh => {
    const m = new THREE.Mesh(geo, mat);
    m.position.y = y;
    m.rotation.x = rx;
    g.add(m);
    return m;
  };
  switch (id) {
    case 'cork_popper': {
      add(new THREE.CylinderGeometry(0.1, 0.075, 0.22, 20), std('#c98d55', { roughness: 0.9 }));
      // 고리는 코르크 윗면보다 살짝 아래 (윗면과 같은 높이면 일렁임)
      add(new THREE.CylinderGeometry(0.105, 0.105, 0.02, 20), std('#a8703f', { roughness: 0.9 }), 0.085);
      break;
    }
    case 'pea_shooter': {
      add(new THREE.SphereGeometry(0.11, 20, 14), std('#6cc04a', { roughness: 0.35 }));
      add(new THREE.SphereGeometry(0.035, 10, 8), std('#e8ffd0', { roughness: 0.2 }), 0.05).position.x = 0.05;
      break;
    }
    case 'bubble_rifle': {
      add(new THREE.SphereGeometry(0.15, 24, 16), new THREE.MeshStandardMaterial({ color: '#bfefff', transparent: true, opacity: 0.45, roughness: 0.05, metalness: 0.2, emissive: '#5fb8ff', emissiveIntensity: 0.35 }));
      add(new THREE.SphereGeometry(0.03, 8, 6), new THREE.MeshBasicMaterial({ color: '#ffffff' }), 0.07).position.x = -0.06;
      break;
    }
    case 'twig_sniper': {
      add(new THREE.CylinderGeometry(0.03, 0.035, 0.34, 10), std('#8a5a33', { roughness: 0.85 }));
      add(new THREE.ConeGeometry(0.045, 0.1, 10), std('#5a3a1f'), 0.21);
      const leaf = add(new THREE.SphereGeometry(0.06, 12, 8), std('#5fbf4a'), -0.12);
      leaf.scale.set(1.4, 0.4, 0.5);
      break;
    }
    case 'candy_carbine': {
      const t = stripeTex('#ffffff', '#e8305a');
      add(new THREE.CapsuleGeometry(0.07, 0.2, 8, 16), new THREE.MeshStandardMaterial({ map: t, roughness: 0.25 }));
      break;
    }
    case 'frost_longshot': {
      const m = add(new THREE.OctahedronGeometry(0.12, 0), new THREE.MeshStandardMaterial({ color: '#c8f2ff', roughness: 0.1, metalness: 0.1, emissive: '#4fb3ff', emissiveIntensity: 0.6, flatShading: true }));
      m.scale.set(0.8, 1.8, 0.8);
      break;
    }
    case 'star_marksman': {
      const geo = new THREE.ExtrudeGeometry(starShape(0.15, 0.065), { depth: 0.05, bevelEnabled: true, bevelSize: 0.015, bevelThickness: 0.015, bevelSegments: 2 });
      geo.center();
      add(geo, std('#ffd34d', { metalness: 0.5, roughness: 0.25, emissive: '#ffb020', emissiveIntensity: 0.5 }), 0, Math.PI / 2);
      break;
    }
    case 'thunder_bolt': {
      add(new THREE.IcosahedronGeometry(0.11, 1), new THREE.MeshStandardMaterial({ color: '#fff27a', emissive: '#ffd400', emissiveIntensity: 1.2, flatShading: true }));
      add(new THREE.SphereGeometry(0.17, 16, 12), new THREE.MeshBasicMaterial({ color: '#d8a8ff', transparent: true, opacity: 0.3, blending: THREE.AdditiveBlending, depthWrite: false }));
      break;
    }
    case 'comet_lancer': {
      add(new THREE.SphereGeometry(0.1, 18, 12), new THREE.MeshStandardMaterial({ color: '#ffffff', emissive: '#9fd8ff', emissiveIntensity: 1.0 }));
      const tail = add(new THREE.ConeGeometry(0.1, 0.35, 16, 1, true), new THREE.MeshBasicMaterial({ color: '#7fc8ff', transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }), -0.2, Math.PI);
      tail.scale.set(1, 1, 1);
      break;
    }
    case 'dragon_scope': {
      add(new THREE.IcosahedronGeometry(0.12, 2), new THREE.MeshStandardMaterial({ color: '#ffb020', emissive: '#ff5a00', emissiveIntensity: 1.3, flatShading: true }));
      add(new THREE.SphereGeometry(0.2, 16, 12), new THREE.MeshBasicMaterial({ color: '#ff6a00', transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false }));
      break;
    }
    case 'galaxy_piercer': {
      add(new THREE.IcosahedronGeometry(0.12, 2), new THREE.MeshStandardMaterial({ color: '#2b1a55', emissive: '#7b3fe4', emissiveIntensity: 0.9, metalness: 0.4, roughness: 0.3 }));
      for (let i = 0; i < 6; i++) {
        const st = add(new THREE.OctahedronGeometry(0.025, 0), new THREE.MeshBasicMaterial({ color: '#ffffff' }));
        const a = (i / 6) * Math.PI * 2;
        st.position.set(Math.cos(a) * 0.17, Math.sin(a * 2) * 0.05, Math.sin(a) * 0.17);
      }
      break;
    }
    case 'rainbow_ray': {
      const geo = new THREE.OctahedronGeometry(0.13, 0).toNonIndexed();
      const n = geo.getAttribute('position').count;
      const col = new Float32Array(n * 3);
      const c = new THREE.Color();
      for (let i = 0; i < n; i++) { c.setHSL((i / n) % 1, 1, 0.6); col.set([c.r, c.g, c.b], i * 3); }
      geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
      const m = add(geo, new THREE.MeshStandardMaterial({ vertexColors: true, emissive: '#ffffff', emissiveIntensity: 0.35, flatShading: true }));
      m.scale.set(0.9, 1.7, 0.9);
      break;
    }
    case 'candy_cannon': {
      // 줄무늬 사탕 공: 빨강·흰 줄 (세로 줄을 정점색으로)
      const geo = new THREE.SphereGeometry(0.13, 20, 14).toNonIndexed();
      const pos = geo.getAttribute('position');
      const col = new Float32Array(pos.count * 3);
      const red = new THREE.Color('#ff4d6d'), white = new THREE.Color('#ffffff');
      for (let i = 0; i < pos.count; i++) {
        const a = Math.atan2(pos.getZ(i), pos.getX(i)) + pos.getY(i) * 12;
        const c = Math.sin(a * 3) > 0 ? red : white;
        col.set([c.r, c.g, c.b], i * 3);
      }
      geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
      add(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.25, emissive: '#ff8fb3', emissiveIntensity: 0.2 }));
      break;
    }
    case 'nova_blaster': {
      add(new THREE.OctahedronGeometry(0.11, 0), new THREE.MeshStandardMaterial({ color: '#ffffff', emissive: '#4cc9f0', emissiveIntensity: 1.4, flatShading: true }));
      add(new THREE.SphereGeometry(0.22, 16, 12), new THREE.MeshBasicMaterial({ color: '#4cc9f0', transparent: true, opacity: 0.3, blending: THREE.AdditiveBlending, depthWrite: false }));
      for (let i = 0; i < 4; i++) {
        const st = add(new THREE.OctahedronGeometry(0.03, 0), new THREE.MeshBasicMaterial({ color: '#fff3b0' }));
        const a = (i / 4) * Math.PI * 2;
        st.position.set(Math.cos(a) * 0.2, 0, Math.sin(a) * 0.2);
      }
      break;
    }
    default: {
      // 기본: 황동 탄피 + 구리 탄두
      add(new THREE.CylinderGeometry(0.075, 0.075, 0.26, 20), std('#e0b04a', { metalness: 0.85, roughness: 0.28 }));
      const tip = new THREE.SphereGeometry(0.075, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2);
      tip.scale(1, 2, 1);
      add(tip, std('#d4743a', { metalness: 0.8, roughness: 0.25 }), 0.13);
    }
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
