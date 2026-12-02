import * as THREE from 'three';
import { FollowCamera } from '../camera/FollowCamera';
import { loadSavedCharacter, type CharacterId } from '../config/characters';
import { Controls } from '../core/Controls';
import { Stage3D } from '../core/Stage3D';
import { loadCharacter } from '../assets/loadAssets';
import { HuntAvatar } from '../player/HuntAvatar';
import { BrickBatch, loadBricks, type BrickName, type KitModel } from '../world/kit';

const WALK_SPEED = 7;
const _move = new THREE.Vector3();
const _look = { x: 0, y: 0 };

/** 게임 전체: 무대, 입력, 플레이어. 씬(기지·사격장)은 이후 작업에서 붙음 */
export class GameApp {
  readonly stage: Stage3D;
  readonly controls: Controls;
  readonly cam: FollowCamera;
  readonly ui: HTMLElement;
  kit!: Record<BrickName, KitModel>;
  avatar!: HuntAvatar;
  char: CharacterId = loadSavedCharacter() ?? 'blue';
  readonly pos = new THREE.Vector3();
  readonly velocity = new THREE.Vector3();
  yaw = 0;
  /** false면 이동 입력 무시 (사격장·연출 중) */
  walkEnabled = true;

  constructor(canvas: HTMLCanvasElement, ui: HTMLElement) {
    this.stage = new Stage3D(canvas);
    this.controls = new Controls(canvas, ui);
    this.cam = new FollowCamera(this.stage.camera);
    this.ui = ui;
  }

  async start(): Promise<void> {
    const [kit, charModel] = await Promise.all([loadBricks(), loadCharacter(this.char)]);
    this.kit = kit;
    this.buildGround();
    // 임시 총: 브릭 모델 시스템(Task 6) 전까지 작은 막대
    const gun = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.1, 0.9), new THREE.MeshStandardMaterial({ color: '#6b4a2b' }));
    this.avatar = new HuntAvatar(charModel, this.char, gun);
    this.stage.scene.add(this.avatar.root);
    this.stage.onFrame((dt) => this.frame(dt));
    this.stage.start();
  }

  private buildGround(): void {
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), new THREE.MeshStandardMaterial({ color: '#7cd35a' }));
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    this.stage.scene.add(ground);
    const b = new BrickBatch();
    const colors = ['#ff6b6b', '#ffd93d', '#6bcBff', '#ffffff'];
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2;
      b.add('brick-2x4', Math.cos(a) * 30, 0, Math.sin(a) * 30, colors[i % colors.length]!, -a);
    }
    this.stage.scene.add(b.build(this.kit));
  }

  private frame(dt: number): void {
    const look = this.controls.drainLook(_look);
    this.cam.turn(look.x, look.y);
    const m = this.walkEnabled ? this.controls.move() : { x: 0, y: 0 };
    this.cam.toWorld(m.x, m.y, _move);
    this.velocity.copy(_move).multiplyScalar(WALK_SPEED);
    this.pos.addScaledVector(this.velocity, dt);
    if (_move.lengthSq() > 0.0001) {
      const want = Math.atan2(_move.x, _move.z);
      let d = want - this.yaw;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      this.yaw += d * (1 - Math.exp(-dt * 12));
    }
    this.avatar.update(dt, this.pos, this.yaw, this.velocity);
    this.cam.update(dt, this.pos);
  }
}
