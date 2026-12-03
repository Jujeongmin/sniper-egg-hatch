/**
 * 맞는 순간 3D 폭발 (사용자 2026-12-03: PixelLab 그림은 3D 브릭 세계와 안 어울림 → 3D로).
 * 빛 구가 팍 커졌다 사라짐 + 사방으로 뻗는 빛 가시(원뿔) + 튀었다 떨어지는 작은 브릭 조각. 총 등급(0 흔함 … 5 신화)이 높을수록 크고 많게, 신화는 무지개.
 * 메모리: 메시·재질은 여기서 한 번만 만들어 게임 내내 재사용 (가시·조각 = InstancedMesh 하나씩, 매 프레임 객체 생성 없음).
 */
import * as THREE from 'three';

const MAX_SPIKES = 28;
const MAX_BITS = 48;

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const _c = new THREE.Color();
const _up = new THREE.Vector3(0, 1, 0);

export class ImpactBurst {
  private readonly flash: THREE.Mesh<THREE.SphereGeometry, THREE.MeshBasicMaterial>;
  private readonly spikes: THREE.InstancedMesh;
  private readonly bits: THREE.InstancedMesh;
  private readonly at = new THREE.Vector3();
  private readonly spikeDir: THREE.Vector3[] = Array.from({ length: MAX_SPIKES }, () => new THREE.Vector3());
  private readonly spikeLen = new Float32Array(MAX_SPIKES);
  private readonly bitPos: THREE.Vector3[] = Array.from({ length: MAX_BITS }, () => new THREE.Vector3());
  private readonly bitVel: THREE.Vector3[] = Array.from({ length: MAX_BITS }, () => new THREE.Vector3());
  private readonly bitRot: THREE.Euler[] = Array.from({ length: MAX_BITS }, () => new THREE.Euler());
  private nSpikes = 0;
  private nBits = 0;
  private t = -1;
  private size = 1;
  private dur = 0.6;

  constructor(scene: THREE.Object3D) {
    this.flash = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 16), new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
    this.flash.visible = false;
    this.flash.renderOrder = 5;
    // 가시: 밑이 원점, +y로 뻗는 길쭉한 원뿔 (길이 1)
    const cone = new THREE.ConeGeometry(0.09, 1, 6);
    cone.translate(0, 0.5, 0);
    this.spikes = new THREE.InstancedMesh(cone, new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }), MAX_SPIKES);
    this.spikes.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(MAX_SPIKES * 3), 3);
    this.spikes.count = 0;
    this.spikes.frustumCulled = false;
    this.spikes.renderOrder = 6;
    // 브릭 조각: 납작한 상자 (위에 스터드 느낌은 생략, 크기가 작아서 안 보임)
    this.bits = new THREE.InstancedMesh(new THREE.BoxGeometry(0.22, 0.13, 0.22), new THREE.MeshStandardMaterial({ roughness: 0.4, emissive: '#ffffff', emissiveIntensity: 0.25 }), MAX_BITS);
    this.bits.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(MAX_BITS * 3), 3);
    this.bits.count = 0;
    this.bits.frustumCulled = false;
    scene.add(this.flash, this.spikes, this.bits);
  }

  /** at에서 폭발. tier 0..5, color = 총 색 (신화는 무지개), scale = 동물 크기에 맞춤 */
  play(at: THREE.Vector3, tier: number, color: THREE.Color, scale = 1): void {
    this.at.copy(at);
    this.t = 0;
    // 맞는 순간 카메라가 동물 2~3m 앞이라 작게 (예전 1.2+0.35t는 신화에서 화면을 다 덮음)
    this.size = (0.42 + tier * 0.12) * scale;
    this.dur = 0.55 + tier * 0.08;
    const mythic = tier >= 5;
    this.flash.material.color.copy(color).lerp(_c.set('#ffffff'), 0.55);
    this.flash.visible = true;
    // 가시
    this.nSpikes = Math.min(MAX_SPIKES, 8 + tier * 4);
    for (let i = 0; i < this.nSpikes; i++) {
      // 고르게 퍼진 방향 (피보나치 구)
      const y = 1 - ((i + 0.5) / this.nSpikes) * 2, r = Math.sqrt(1 - y * y), a = i * 2.39996 + Math.random() * 0.4;
      this.spikeDir[i]!.set(Math.cos(a) * r, y, Math.sin(a) * r);
      this.spikeLen[i] = 0.6 + Math.random() * 0.6;
      if (mythic) _c.setHSL(i / this.nSpikes, 1, 0.65); else _c.copy(color).offsetHSL(0, 0, Math.random() * 0.2);
      this.spikes.setColorAt(i, _c);
    }
    this.spikes.count = this.nSpikes;
    if (this.spikes.instanceColor) this.spikes.instanceColor.needsUpdate = true;
    // 브릭 조각
    this.nBits = Math.min(MAX_BITS, 10 + tier * 7);
    for (let i = 0; i < this.nBits; i++) {
      const a = Math.random() * Math.PI * 2, up = 0.3 + Math.random() * 0.9, sp = (3 + Math.random() * 4) * (0.7 + tier * 0.15) * scale;
      this.bitPos[i]!.copy(at);
      this.bitVel[i]!.set(Math.cos(a) * sp, up * sp * 1.1, Math.sin(a) * sp);
      this.bitRot[i]!.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
      if (mythic) _c.setHSL(Math.random(), 0.9, 0.6);
      else if (Math.random() < 0.35) _c.set('#ffffff');
      else _c.copy(color).offsetHSL(0, 0, (Math.random() - 0.5) * 0.2);
      this.bits.setColorAt(i, _c);
    }
    this.bits.count = this.nBits;
    if (this.bits.instanceColor) this.bits.instanceColor.needsUpdate = true;
  }

  update(dt: number): void {
    if (this.t < 0) return;
    this.t += dt;
    const k = this.t / this.dur;
    if (k >= 1.6) { this.t = -1; this.flash.visible = false; this.spikes.count = 0; this.bits.count = 0; return; }
    // 빛 구: 0.12초에 최대, 그 뒤 빠르게 꺼짐
    const fk = Math.min(1, this.t / 0.12);
    this.flash.position.copy(this.at);
    this.flash.scale.setScalar(this.size * 0.55 * (0.3 + 0.7 * fk));
    this.flash.material.opacity = 0.8 * Math.max(0, 1 - Math.max(0, this.t - 0.06) / (this.dur * 0.35));
    this.flash.visible = this.flash.material.opacity > 0.01;
    // 가시: 확 뻗었다가 가늘어지며 사라짐
    const grow = 1 - (1 - Math.min(1, k * 3)) ** 3;
    const thin = Math.max(0, 1 - k);
    for (let i = 0; i < this.nSpikes; i++) {
      const len = this.spikeLen[i]! * this.size * 1.6 * grow;
      _q.setFromUnitVectors(_up, this.spikeDir[i]!);
      _p.copy(this.at).addScaledVector(this.spikeDir[i]!, this.size * 0.3 * grow);
      _s.set(thin * this.size * 0.7, Math.max(0.001, len), thin * this.size * 0.7);
      this.spikes.setMatrixAt(i, _m.compose(_p, _q, _s));
    }
    this.spikes.instanceMatrix.needsUpdate = true;
    // 조각: 중력으로 떨어지며 돌고, 끝에 작아짐
    const shrink = Math.max(0, 1 - Math.max(0, k - 0.9) / 0.7);
    for (let i = 0; i < this.nBits; i++) {
      const v = this.bitVel[i]!, p = this.bitPos[i]!, r = this.bitRot[i]!;
      v.y -= 14 * dt;
      p.addScaledVector(v, dt);
      r.x += dt * 8; r.z += dt * 6;
      _q.setFromEuler(r);
      _s.setScalar(shrink * (0.5 + this.size * 0.35));
      this.bits.setMatrixAt(i, _m.compose(p, _q, _s));
    }
    this.bits.instanceMatrix.needsUpdate = true;
  }
}
