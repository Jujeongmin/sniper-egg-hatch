/**
 * 카메라 연출: 두 자세 사이 이동(가속-감속), 고정 자세 + 사격 반동(밀림·흔들림), 화면 전환(흰/검정 페이드).
 * 연출 중에는 추적 카메라(FollowCamera) 대신 이것이 카메라를 잡음.
 */
import * as THREE from 'three';
import { el } from '../ui/dom';

export interface CamPose { pos: THREE.Vector3; look: THREE.Vector3; fov: number }

const ease = (k: number): number => (k < 0.5 ? 4 * k * k * k : 1 - (-2 * k + 2) ** 3 / 2);
const _look = new THREE.Vector3();
const _dir = new THREE.Vector3();

export class CameraDirector {
  private readonly cam: THREE.PerspectiveCamera;
  private tween: { from: CamPose; to: CamPose; t: number; dur: number; curve: (k: number) => number; resolve: () => void } | null = null;
  /** 연출이 끝난 뒤 머무는 자세 (null = 추적 카메라로) */
  hold: CamPose | null = null;
  private punch = 0;
  private shakeT = 0;
  private readonly fadeEl: HTMLDivElement;
  private readonly lastLook = new THREE.Vector3();

  constructor(cam: THREE.PerspectiveCamera, ui: HTMLElement) {
    this.cam = cam;
    this.fadeEl = el('div', 'cam-fade');
    ui.append(this.fadeEl);
  }

  /** 연출 또는 고정 자세가 카메라를 잡고 있음 */
  get active(): boolean {
    return !!this.tween || !!this.hold;
  }

  /** 지금 카메라 자세 (마지막으로 본 점 포함) */
  current(): CamPose {
    this.cam.getWorldDirection(_dir);
    return { pos: this.cam.position.clone(), look: this.cam.position.clone().addScaledVector(_dir, 10), fov: this.cam.fov };
  }

  /** from(없으면 지금 자세) → to로 이동. hold = 도착 후 그 자리에 머묾 */
  move(to: CamPose, dur: number, opts: { from?: CamPose; hold?: boolean; curve?: (k: number) => number } = {}): Promise<void> {
    this.tween?.resolve();
    return new Promise((resolve) => {
      this.tween = { from: opts.from ?? this.current(), to, t: 0, dur, curve: opts.curve ?? ease, resolve };
      this.hold = opts.hold ? to : null;
    });
  }

  /** 사격 반동: 앞으로 살짝 밀림 + 흔들림 */
  kick(amount = 1): void {
    this.punch = Math.min(1.5, this.punch + amount);
  }

  release(): void {
    this.tween?.resolve();
    this.tween = null;
    this.hold = null;
  }

  /** 화면 전환: color로 덮기(on) / 걷기(off) */
  fade(on: boolean, color: '#ffffff' | '#000000', ms: number): Promise<void> {
    this.fadeEl.style.background = color;
    this.fadeEl.style.transition = `opacity ${ms}ms ease`;
    void this.fadeEl.offsetWidth;
    this.fadeEl.style.opacity = on ? '1' : '0';
    return new Promise((r) => setTimeout(r, ms));
  }

  /** true면 이번 프레임 카메라를 잡았음 */
  update(dt: number): boolean {
    const cam = this.cam;
    let pose: CamPose | null = null;
    if (this.tween) {
      const tw = this.tween;
      tw.t = Math.min(tw.dur, tw.t + dt);
      const k = tw.curve(tw.dur > 0 ? tw.t / tw.dur : 1);
      cam.position.lerpVectors(tw.from.pos, tw.to.pos, k);
      _look.lerpVectors(tw.from.look, tw.to.look, k);
      const fov = tw.from.fov + (tw.to.fov - tw.from.fov) * k;
      this.apply(fov);
      if (tw.t >= tw.dur) { this.tween = null; tw.resolve(); }
      return true;
    }
    pose = this.hold;
    if (!pose) return false;
    cam.position.copy(pose.pos);
    _look.copy(pose.look);
    this.apply(pose.fov);
    return true;
  }

  private apply(fov: number): void {
    const cam = this.cam;
    if (this.punch > 0.001) {
      this.shakeT += 0.016;
      _dir.copy(_look).sub(cam.position).normalize();
      cam.position.addScaledVector(_dir, this.punch * 0.25);
      cam.position.x += Math.sin(this.shakeT * 70) * 0.04 * this.punch;
      cam.position.y += Math.sin(this.shakeT * 53 + 1) * 0.04 * this.punch;
      this.punch *= 0.84;
    }
    cam.lookAt(_look);
    this.lastLook.copy(_look);
    const f = fov - this.punch * 2.5;
    if (Math.abs(cam.fov - f) > 0.01) { cam.fov = f; cam.updateProjectionMatrix(); }
  }
}
