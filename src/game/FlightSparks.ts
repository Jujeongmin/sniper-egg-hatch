/**
 * 총알 비행 불꽃 (사용자 2026-12-03 "좋은 총일수록 우와 잘 샀다"): 총알 뒤로 흩어지는 빛 알갱이. 총 등급이 높을수록 많고 크게.
 * Points 하나, 버퍼 재사용 (매 프레임 객체 생성 없음). 게임 내내 연출 객체가 씀 (dispose 없음, 텍스처는 여기 것).
 */
import * as THREE from 'three';

const MAX = 400;

function whiteGlow(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,1)');
  gr.addColorStop(0.3, 'rgba(255,255,255,.7)');
  gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

const _u = new THREE.Vector3();
const _v = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);
const _x = new THREE.Vector3(1, 0, 0);
const _c = new THREE.Color();

export class FlightSparks {
  readonly points: THREE.Points;
  private readonly pos = new Float32Array(MAX * 3);
  private readonly col = new Float32Array(MAX * 3);
  private readonly vel = new Float32Array(MAX * 3);
  private readonly base = new Float32Array(MAX * 3);
  private readonly life = new Float32Array(MAX);
  private readonly life0 = new Float32Array(MAX);
  private next = 0;
  private live = false;

  constructor(scene: THREE.Object3D) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    this.points = new THREE.Points(g, new THREE.PointsMaterial({ size: 0.22, map: whiteGlow(), vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
    this.points.frustumCulled = false;
    for (let i = 0; i < MAX; i++) this.pos[i * 3 + 1] = -1000;
    scene.add(this.points);
  }

  /** n개를 at 둘레에서 진행 방향 옆·뒤로 흩뿌림. color(i)는 0..1 rgb */
  emit(at: THREE.Vector3, dir: THREE.Vector3, n: number, spread: number, color: (out: THREE.Color) => void): void {
    _u.crossVectors(dir, Math.abs(dir.y) > 0.9 ? _x : _up).normalize();
    _v.crossVectors(dir, _u).normalize();
    const c = _c;
    for (let k = 0; k < n; k++) {
      const i = this.next;
      this.next = (i + 1) % MAX;
      const a = Math.random() * Math.PI * 2, r = (0.3 + Math.random()) * spread;
      const ox = Math.cos(a), oy = Math.sin(a);
      this.pos[i * 3] = at.x - dir.x * 0.25 + (_u.x * ox + _v.x * oy) * 0.08;
      this.pos[i * 3 + 1] = at.y - dir.y * 0.25 + (_u.y * ox + _v.y * oy) * 0.08;
      this.pos[i * 3 + 2] = at.z - dir.z * 0.25 + (_u.z * ox + _v.z * oy) * 0.08;
      this.vel[i * 3] = (_u.x * ox + _v.x * oy) * r - dir.x * 2;
      this.vel[i * 3 + 1] = (_u.y * ox + _v.y * oy) * r - dir.y * 2;
      this.vel[i * 3 + 2] = (_u.z * ox + _v.z * oy) * r - dir.z * 2;
      const l = 0.35 + Math.random() * 0.45;
      this.life[i] = l; this.life0[i] = l;
      color(c);
      this.base[i * 3] = c.r; this.base[i * 3 + 1] = c.g; this.base[i * 3 + 2] = c.b;
    }
    this.live = true;
  }

  setSize(s: number): void {
    (this.points.material as THREE.PointsMaterial).size = s;
  }

  update(dt: number): void {
    if (!this.live) return;
    let any = false;
    const drag = Math.exp(-dt * 3);
    for (let i = 0; i < MAX; i++) {
      if (this.life[i]! <= 0) continue;
      const l = (this.life[i] = this.life[i]! - dt);
      if (l <= 0) { this.pos[i * 3 + 1] = -1000; continue; }
      any = true;
      for (let k = 0; k < 3; k++) {
        this.vel[i * 3 + k] = this.vel[i * 3 + k]! * drag;
        this.pos[i * 3 + k] = this.pos[i * 3 + k]! + this.vel[i * 3 + k]! * dt;
      }
      const f = l / this.life0[i]!;
      this.col[i * 3] = this.base[i * 3]! * f; this.col[i * 3 + 1] = this.base[i * 3 + 1]! * f; this.col[i * 3 + 2] = this.base[i * 3 + 2]! * f;
    }
    (this.points.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    (this.points.geometry.getAttribute('color') as THREE.BufferAttribute).needsUpdate = true;
    this.live = any;
  }
}
