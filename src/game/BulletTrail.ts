/**
 * 총알 꼬리 (참고작: 하얀 비행운 + 둘레를 감는 바람 소용돌이). 지난 자리 40개로 카메라를 보는 띠를 매 프레임 다시 그림.
 * 띠 = 앞(총알)은 굵고 진하고 뒤로 갈수록 가늘고 투명. 소용돌이 = 같은 길을 나선으로 감는 가는 띠.
 * 지오메트리·재질은 이 객체 것 (연출 객체가 게임 내내 재사용, dispose 없음).
 */
import * as THREE from 'three';
import { projectileFor } from './projectiles';

const N = 40;
const _X = new THREE.Vector3(1, 0, 0), _Y = new THREE.Vector3(0, 1, 0), _U = new THREE.Vector3(), _V = new THREE.Vector3();

function ribbonMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { uColor: { value: new THREE.Color('#ffffff') }, uOpacity: { value: 1 } },
    vertexShader: `
      attribute float aA;
      attribute float aSide;
      varying float vA;
      varying float vSide;
      void main() { vA = aA; vSide = aSide; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `
      uniform vec3 uColor;
      uniform float uOpacity;
      varying float vA;
      varying float vSide;
      void main() {
        // 가운데가 하얗고 가장자리로 갈수록 색·투명 (부드러운 띠)
        float edge = 1.0 - abs(vSide);
        float a = vA * smoothstep(0.0, 0.9, edge) * uOpacity;
        vec3 c = mix(uColor, vec3(1.0), smoothstep(0.55, 1.0, edge) * 0.8);
        gl_FragColor = vec4(c * a, a);
      }`,
    transparent: true,
    depthWrite: false,
    // 일반 합성 (미리 곱한 알파): 더하기 합성은 밝은 하늘 위에서 거의 안 보여 첫 총 꼬리가 없어 보였음 (사용자 2026-12-03)
    blending: THREE.NormalBlending,
    premultipliedAlpha: true,
    side: THREE.DoubleSide,
  });
}

class Ribbon {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly pos: Float32Array;

  constructor() {
    const g = new THREE.BufferGeometry();
    this.pos = new Float32Array(N * 2 * 3);
    const a = new Float32Array(N * 2), side = new Float32Array(N * 2);
    const idx: number[] = [];
    for (let i = 0; i < N; i++) {
      side[i * 2] = -1; side[i * 2 + 1] = 1;
      a[i * 2] = a[i * 2 + 1] = 1 - i / (N - 1);
      if (i < N - 1) { const k = i * 2; idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
    }
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aA', new THREE.BufferAttribute(a, 1));
    g.setAttribute('aSide', new THREE.BufferAttribute(side, 1));
    g.setIndex(idx);
    this.mesh = new THREE.Mesh(g, ribbonMaterial());
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
  }

  /** pts[0] = 머리. width(i) = 그 자리 폭 */
  set(pts: THREE.Vector3[], cam: THREE.Vector3, width: (i: number) => number): void {
    const p = this.pos;
    const t = new THREE.Vector3(), v = new THREE.Vector3(), s = new THREE.Vector3();
    for (let i = 0; i < N; i++) {
      const a = pts[i]!, b = pts[Math.min(N - 1, i + 1)]!, c = pts[Math.max(0, i - 1)]!;
      t.subVectors(c, b);
      if (t.lengthSq() < 1e-8) t.set(0, 0, 1);
      v.subVectors(cam, a);
      s.crossVectors(t, v).normalize().multiplyScalar(width(i));
      p[i * 6] = a.x - s.x; p[i * 6 + 1] = a.y - s.y; p[i * 6 + 2] = a.z - s.z;
      p[i * 6 + 3] = a.x + s.x; p[i * 6 + 4] = a.y + s.y; p[i * 6 + 5] = a.z + s.z;
    }
    (this.mesh.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
  }
}

export class BulletTrail {
  readonly group = new THREE.Group();
  /** 총알 모델: 황동 탄피 + 구리 탄두 (부드러운 금속) */
  readonly bullet = new THREE.Group();
  private readonly body = new Ribbon();
  private readonly swirl = new Ribbon();
  private readonly hist: THREE.Vector3[] = [];
  private readonly sw: THREE.Vector3[] = [];
  private spin = 0;
  private width = 1;
  private readonly from = new THREE.Vector3();

  constructor() {
    const brass = new THREE.MeshStandardMaterial({ color: '#e0b04a', metalness: 0.85, roughness: 0.28 });
    const copper = new THREE.MeshStandardMaterial({ color: '#d4743a', metalness: 0.8, roughness: 0.25 });
    // 길이 방향 = +y (lookAt 뒤 rotateX로 맞춤)
    const casing = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.26, 20), brass);
    const rim = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.085, 0.03, 20), brass);
    rim.position.y = -0.14;
    const tipG = new THREE.SphereGeometry(0.075, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2);
    tipG.scale(1, 2.0, 1);
    const tip = new THREE.Mesh(tipG, copper);
    tip.position.y = 0.13;
    this.bullet.add(casing, rim, tip);
    this.bullet.visible = false;
    this.group.add(this.body.mesh, this.swirl.mesh, this.bullet);
    for (let i = 0; i < N; i++) { this.hist.push(new THREE.Vector3()); this.sw.push(new THREE.Vector3()); }
  }

  /** 총마다 다른 총알 모델로 바꿈 (projectiles.ts) */
  setModel(gunId: string): void {
    this.bullet.clear();
    this.bullet.add(projectileFor(gunId));
  }

  start(at: THREE.Vector3, color: THREE.Color, width: number): void {
    for (const h of this.hist) h.copy(at);
    this.from.copy(at);
    this.body.mesh.material.uniforms.uColor.value.copy(color);
    this.swirl.mesh.material.uniforms.uColor.value.copy(color).lerp(new THREE.Color('#ffffff'), 0.4);
    this.width = width;
    this.body.mesh.visible = this.swirl.mesh.visible = this.bullet.visible = true;
  }

  /** 총알을 at·dir로 두고 꼬리를 따라 그림 */
  update(dt: number, at: THREE.Vector3, dir: THREE.Vector3, cam: THREE.Vector3): void {
    // 꼬리 = 총알 뒤 직선 위 고른 간격 (곧게 날아가므로). 예전 프레임 lerp는 총알이 빨라 첫 칸이 10m+ 벌어져 머리가 뚝 잘려 보였음 (사용자 2026-12-03)
    const len = Math.min(5 + this.width * 1.5, at.distanceTo(this.from));
    for (let i = 0; i < N; i++) this.hist[i]!.copy(at).addScaledVector(dir, -(0.2 + (len * i) / (N - 1)));
    this.bullet.position.copy(at);
    this.bullet.lookAt(at.x + dir.x, at.y + dir.y, at.z + dir.z);
    this.bullet.rotateX(Math.PI / 2);
    this.spin += dt * 30;
    this.bullet.rotateY(this.spin);
    const w = this.width;
    // 머리는 0에서 부드럽게 굵어짐 (뚝 끊긴 모서리 없게), 뒤로 가늘어짐
    this.body.set(this.hist, cam, (i) => (0.05 + 0.04 * w) * Math.min(1, i / 4) ** 0.5 * (1 - i / N) ** 0.6);
    // 나선: 진행 방향에 수직인 두 축으로 원을 그리며 감음 (뒤로 갈수록 넓게)
    // 매 프레임 새 벡터를 만들지 않음 (메모리 체크리스트)
    const up = Math.abs(dir.y) > 0.9 ? _X : _Y;
    const u = _U.crossVectors(dir, up).normalize();
    const v = _V.crossVectors(dir, u).normalize();
    for (let i = 0; i < N; i++) {
      const r = (0.1 + i * 0.006) * (0.8 + 0.25 * w);
      const ang = this.spin * 0.35 - i * 0.55;
      this.sw[i]!.copy(this.hist[i]!).addScaledVector(u, Math.cos(ang) * r).addScaledVector(v, Math.sin(ang) * r);
    }
    this.swirl.set(this.sw, cam, (i) => 0.035 * Math.min(1, i / 4) * (1 - i / N));
  }

  hide(): void {
    this.body.mesh.visible = this.swirl.mesh.visible = this.bullet.visible = false;
  }

  /** 주사위 동안: 총알만 보이고 제자리에서 빙글 */
  hold(at: THREE.Vector3, dir: THREE.Vector3, dt: number): void {
    this.bullet.visible = true;
    this.bullet.position.copy(at);
    this.bullet.lookAt(at.x + dir.x, at.y + dir.y, at.z + dir.z);
    this.bullet.rotateX(Math.PI / 2);
    this.spin += dt * 6;
    this.bullet.rotateY(this.spin);
  }
}
