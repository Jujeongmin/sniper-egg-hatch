/**
 * 사격 효과 (사격장·훈련 공용): 총구 불꽃, 탄환 궤적, 탄착 브릭 파편 + 먼지, 발사음.
 * 메시·재질·텍스처는 처음 한 번 만들고 재사용 (매 발사마다 new 금지, 메모리 체크리스트).
 * 소리는 WebAudio로 짧은 버퍼를 한 번 합성 (파일 없음, 첫 입력 뒤에만 재생).
 */
import * as THREE from 'three';
import { PROJECTILE_COLORS } from './projectiles';
import type { BrickName, KitModel } from '../world/kit';
import { getVolume, onVolume } from './audioPrefs';

/** 슬라이더 값 → 소리 크기 (제곱: 가운데 = 체감 절반쯤) */
const sfxGain = (v: number): number => v * v;

const SHARDS = 14;
const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _s = new THREE.Vector3();
const _d = new THREE.Vector3();
const _c = new THREE.Color();

let glowCache: THREE.CanvasTexture | null = null;
/** 둥근 빛 텍스처 (공유: dispose하지 않음) */
export function glowTexture(): THREE.CanvasTexture {
  if (glowCache) return glowCache;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,230,1)');
  gr.addColorStop(0.35, 'rgba(255,210,90,.9)');
  gr.addColorStop(1, 'rgba(255,140,40,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  glowCache = t;
  return t;
}

/** 총 등급별 총알 모양 (좋은 총일수록 굵고 화려하게): 궤적 색·굵기·섬광 색·크기 배율 */
export const TRACER_STYLE: Record<string, { color: string; width: number; flash: string; flashMul: number; rainbow?: boolean }> = {
  common: { color: '#ffd27a', width: 1.3, flash: '#ffffff', flashMul: 1 },
  uncommon: { color: '#8ef07a', width: 1.4, flash: '#c8ffb8', flashMul: 1.15 },
  rare: { color: '#5ab8ff', width: 1.9, flash: '#bfe4ff', flashMul: 1.3 },
  epic: { color: '#c77dff', width: 2.6, flash: '#e6c8ff', flashMul: 1.5 },
  legendary: { color: '#ffd34d', width: 3.4, flash: '#fff0b0', flashMul: 1.8 },
  mythic: { color: '#ff6ad5', width: 4.2, flash: '#ffffff', flashMul: 2.1, rainbow: true },
};

export class ShotFx {
  /** 지금 든 총의 등급 (GameApp이 상태가 바뀔 때 맞춤) */
  tier = 'common';
  /** 지금 든 총 id (총알 모델·색) */
  gunId = 'cork_popper';
  private readonly flash: THREE.Sprite;
  private readonly tracer: THREE.Mesh;
  private readonly dust: THREE.Sprite;
  private readonly shards: THREE.InstancedMesh;
  private readonly vel: THREE.Vector3[] = [];
  private readonly pos: THREE.Vector3[] = [];
  private flashT = 1;
  private tracerT = 1;
  private tracerW = 1;
  private shardT = -1;
  private readonly from = new THREE.Vector3();
  private readonly to = new THREE.Vector3();
  private audio: AudioContext | null = null;
  private shotBuf: AudioBuffer | null = null;
  /** 효과음 전체 크기 (설정의 효과음 슬라이더) */
  private out: GainNode | null = null;

  constructor(scene: THREE.Scene, kit: Record<BrickName, KitModel>) {
    const tex = glowTexture();
    const flashMat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    this.flash = new THREE.Sprite(flashMat);
    this.flash.visible = false;
    this.flash.renderOrder = 20;
    scene.add(this.flash);
    this.dust = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, color: '#d9c7a0', transparent: true, depthWrite: false, opacity: 0.8 }));
    this.dust.visible = false;
    scene.add(this.dust);
    // 궤적: 길이 1인 가는 원기둥을 늘려 씀 (+y가 길이 방향)
    const tg = new THREE.CylinderGeometry(0.03, 0.03, 1, 6, 1, true);
    tg.translate(0, 0.5, 0);
    this.tracer = new THREE.Mesh(tg, new THREE.MeshBasicMaterial({ color: '#fff3c4', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.tracer.visible = false;
    this.tracer.frustumCulled = false;
    scene.add(this.tracer);
    const kb = kit['brick-1x2'];
    this.shards = new THREE.InstancedMesh(kb.geometry, kb.material, SHARDS);
    this.shards.visible = false;
    this.shards.frustumCulled = false;
    for (let i = 0; i < SHARDS; i++) { this.vel.push(new THREE.Vector3()); this.pos.push(new THREE.Vector3()); }
    scene.add(this.shards);
    // 첫 사용자 입력 때 오디오 준비 (자동 재생 제한)
    const unlock = (): void => { this.ensureAudio(); window.removeEventListener('pointerdown', unlock); };
    window.addEventListener('pointerdown', unlock);
  }

  private ensureAudio(): void {
    if (this.audio) return;
    try {
      const ctx = new AudioContext();
      // 발사음: 짧은 노이즈 탁 + 낮은 쿵 (0.22초, 모노)
      const len = Math.floor(ctx.sampleRate * 0.22);
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) {
        const tt = i / ctx.sampleRate;
        const noise = (Math.random() * 2 - 1) * Math.exp(-tt * 38);
        const thump = Math.sin(2 * Math.PI * (90 - tt * 160) * tt) * Math.exp(-tt * 22);
        d[i] = (noise * 0.55 + thump * 0.6) * 0.8;
      }
      const out = ctx.createGain();
      out.gain.value = sfxGain(getVolume('sfx'));
      out.connect(ctx.destination);
      this.out = out;
      onVolume((ch, v) => { if (ch === 'sfx') out.gain.value = sfxGain(v); });
      this.audio = ctx;
      this.shotBuf = buf;
    } catch { /* 오디오 없음 */ }
  }

  private playShot(): void {
    const ctx = this.audio, buf = this.shotBuf;
    if (!ctx || !buf || getVolume('sfx') <= 0) return;
    if (ctx.state === 'suspended') void ctx.resume();
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = 0.92 + Math.random() * 0.16;
    const gain = ctx.createGain();
    gain.gain.value = 0.5;
    src.connect(gain).connect(this.out!);
    src.start();
  }

  private noiseBuf: AudioBuffer | null = null;

  private noise(ctx: AudioContext): AudioBuffer {
    if (this.noiseBuf) return this.noiseBuf;
    const b = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    this.noiseBuf = b;
    return b;
  }

  private ctx(): AudioContext | null {
    this.ensureAudio();
    const c = this.audio;
    if (!c || getVolume('sfx') <= 0) return null;
    if (c.state === 'suspended') void c.resume();
    return c;
  }

  /** 총알 비행 바람 소리: 노이즈를 대역 필터로 훑어 올림 (dur 초) */
  whoosh(dur: number): void {
    const c = this.ctx();
    if (!c) return;
    const src = c.createBufferSource();
    src.buffer = this.noise(c);
    src.loop = true;
    const bp = c.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = 1.4;
    bp.frequency.setValueAtTime(500, c.currentTime);
    bp.frequency.exponentialRampToValueAtTime(2600, c.currentTime + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, c.currentTime);
    g.gain.exponentialRampToValueAtTime(0.35, c.currentTime + 0.15);
    g.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + dur);
    src.connect(bp).connect(g).connect(this.out!);
    src.start();
    src.stop(c.currentTime + dur + 0.05);
  }

  /** 주사위 멈춤 딸깍 (높이 = 몇 번째) */
  tick(n = 0): void {
    const c = this.ctx();
    if (!c) return;
    const o = c.createOscillator();
    o.type = 'triangle';
    o.frequency.value = 660 + n * 180;
    const g = c.createGain();
    g.gain.setValueAtTime(0.25, c.currentTime);
    g.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + 0.12);
    o.connect(g).connect(this.out!);
    o.start();
    o.stop(c.currentTime + 0.13);
  }

  /** 맞음: 낮은 쿵 + 짧은 쨍 */
  boom(): void {
    const c = this.ctx();
    if (!c) return;
    const o = c.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(140, c.currentTime);
    o.frequency.exponentialRampToValueAtTime(40, c.currentTime + 0.5);
    const g = c.createGain();
    g.gain.setValueAtTime(0.7, c.currentTime);
    g.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + 0.55);
    o.connect(g).connect(this.out!);
    o.start();
    o.stop(c.currentTime + 0.6);
    const src = c.createBufferSource();
    src.buffer = this.noise(c);
    const hp = c.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 2500;
    const g2 = c.createGain();
    g2.gain.setValueAtTime(0.4, c.currentTime);
    g2.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + 0.25);
    src.connect(hp).connect(g2).connect(this.out!);
    src.start();
    src.stop(c.currentTime + 0.3);
  }

  /**
   * 한 발: muzzle(월드) → hit(월드). shards = 탄착 자리에 브릭 파편 (맞힌 색), dust = 흙먼지.
   */
  fire(muzzle: THREE.Vector3, hit: THREE.Vector3, opts: { shardColor?: string; dust?: boolean; flashSize?: number } = {}): void {
    this.playShot();
    this.from.copy(muzzle);
    this.to.copy(hit);
    this.flash.position.copy(muzzle);
    const st = TRACER_STYLE[this.tier] ?? TRACER_STYLE.common!;
    this.tracerW = st.width;
    const tm = this.tracer.material as THREE.MeshBasicMaterial;
    if (st.rainbow) tm.color.setHSL(Math.random(), 1, 0.65); else tm.color.set(PROJECTILE_COLORS[this.gunId]?.trail ?? st.color);
    this.flash.material.color.set(st.flash);
    this.flash.scale.setScalar((opts.flashSize ?? 0.6) * st.flashMul);
    this.flash.material.rotation = Math.random() * Math.PI;
    this.flash.visible = true;
    this.flashT = 0;
    this.tracerT = 0;
    this.tracer.visible = true;
    if (opts.dust) {
      this.dust.position.copy(hit);
      this.dust.scale.setScalar(0.5);
      this.dust.visible = true;
    }
    if (opts.shardColor) {
      _c.set(opts.shardColor);
      for (let i = 0; i < SHARDS; i++) {
        this.pos[i]!.copy(hit);
        this.vel[i]!.set((Math.random() - 0.5) * 5, 2 + Math.random() * 4, (Math.random() - 0.5) * 5);
        this.shards.setColorAt(i, i % 3 ? _c : _c.clone().offsetHSL(0, 0, 0.15));
      }
      if (this.shards.instanceColor) this.shards.instanceColor.needsUpdate = true;
      this.shards.visible = true;
      this.shardT = 0;
    }
  }

  update(dt: number): void {
    if (this.flashT < 1) {
      this.flashT += dt / 0.08;
      if (this.flashT >= 1) this.flash.visible = false;
      else this.flash.material.opacity = 1 - this.flashT;
    }
    if (this.tracerT < 1) {
      this.tracerT += dt / 0.12;
      if (this.tracerT >= 1) this.tracer.visible = false;
      else {
        // 궤적: 총구에서 탄착까지 늘이고 점점 사라짐
        _d.subVectors(this.to, this.from);
        const len = _d.length();
        this.tracer.position.copy(this.from);
        this.tracer.quaternion.setFromUnitVectors(_s.set(0, 1, 0), _d.normalize());
        const w = this.tracerW * (1 + this.tracerT * 2);
        this.tracer.scale.set(w, len, w);
        (this.tracer.material as THREE.MeshBasicMaterial).opacity = 1 - this.tracerT;
      }
    }
    if (this.dust.visible) {
      const sc = this.dust.scale.x + dt * 4;
      this.dust.scale.setScalar(sc);
      this.dust.material.opacity = Math.max(0, 0.8 - (sc - 0.5) * 0.4);
      if (this.dust.material.opacity <= 0) this.dust.visible = false;
    }
    if (this.shardT >= 0) {
      this.shardT += dt;
      for (let i = 0; i < SHARDS; i++) {
        const v = this.vel[i]!, p = this.pos[i]!;
        v.y -= 14 * dt;
        p.addScaledVector(v, dt);
        _q.setFromEuler(_e.set(this.shardT * 6 + i, i, this.shardT * 4));
        this.shards.setMatrixAt(i, _m.compose(p, _q, _s.setScalar(Math.max(0, 1 - this.shardT / 0.7) * 1.4)));
      }
      this.shards.instanceMatrix.needsUpdate = true;
      if (this.shardT > 0.75) { this.shards.visible = false; this.shardT = -1; }
    }
  }
}
