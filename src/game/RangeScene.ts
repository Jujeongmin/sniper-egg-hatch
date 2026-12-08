/**
 * 사격장 (스펙 6.3): 1인칭 스코프로 긴 브릭 협곡의 동물을 저격.
 * 동물 위치 = fieldAtInto(서버 시드, 서버 기준 경과 ms) → 서버가 같은 함수로 검증. 맞힌 판정은 동물 둘레 구.
 */
import * as THREE from 'three';
import { t } from '../i18n/i18n';
import { AnimalCrowd, makeGun, speciesScale, type AnimalHandle } from '../models/brickModel';
import type { SessionInfo, ShootOk } from '../net/Api';
import { animalById, GUNS, RARITY_ORDER, ZONES } from '../sim/content.ts';
import { RARITY_COLOR } from './rarity';
import { glowTexture } from './ShotFx';
import { maxShotDistance, newHunter } from '../sim/econ.ts';
import { FIELD_HALF_WIDTH, fieldAtInto, fieldSlot, playerFieldSeed, SHOT_COOLDOWN_MS, type FieldAnimal } from '../sim/hunt.ts';
import { button, el, setText } from '../ui/dom';
import { formatNum } from '../sim/format.ts';
import { BrickBatch } from '../world/kit';
import { studGround } from '../world/studTexture';
import { worldPhase } from '../sim/world.ts';
import { maxZoneFor } from '../sim/econ.ts';
import { BASE_CAMERA_FAR, type GameApp } from './GameApp';
import { EDGE_Z, RANGE_Y } from './layout';


/** 사격장에서는 멀리서도 보이게 동물을 키움 */
export const RANGE_ANIMAL_SCALE = 2;
/** 사냥터 동물 크기: 지역별로 커지는 배율(speciesScale)은 1에서 멈춤. 줌이 거리에 맞춰 커지니 먼 지역 동물을 키울 필요 없음 (참고작: 다 작게) */
const fieldScale = (species: string): number => RANGE_ANIMAL_SCALE * Math.min(1, speciesScale(species));
/** 저격대 높이: 협곡 입구의 높은 발판에서 아래 동물을 내려다보며 쏨 (참고작 구도) */
/** 사격 시점: 기지 가장자리에 선 캐릭터 눈높이 (사냥터 바닥보다 9.6m 위) */
const EYE_Y = 1.6;
const EYE_Z = EDGE_Z - 0.6;
/** 사격장 길이 = 마지막 지역 끝 + 여유 (지역을 늘리면 같이 늘어남. 예전엔 2160 고정이라 지역 9·10이 안개 밖이었음) */
const CANYON_LEN = ZONES[ZONES.length - 1]!.distTo + 60;
const WALL_X = FIELD_HALF_WIDTH + 3;
const BASE_FOV = 50;
/** 총 배율이 그대로 쓰이는 거리 (첫 지역 끝). 이보다 멀면 배율을 거리에 비례해 키움 */
const ZOOM_REF_DIST = 150;
/** 첫 지역 최대 확대 (예전 첫 총 배율) */
const ZOOM_BASE = 5;
// 지역 순서: 사탕 초원, 블록 숲, 쿠키 사막, 젤리 정글, 솜사탕 설원, 초코 늪, 구름 섬, 용암 화산, 사탕 왕국, 우주
const ZONE_GROUND = ['#79b04f', '#5f9a45', '#d6bf86', '#4f9a5c', '#e4ebf2', '#6d5a45', '#dfe8f2', '#5a4a52', '#f7c6dc', '#2a2d4a'];
const ZONE_WALL = ['#8a5a3c', '#6e5038', '#b8895a', '#4a6e40', '#b9c7d6', '#55402f', '#aab9cc', '#3e3338', '#c86b98', '#3c3f6b'];
const ZONE_DECOR = ['#6aa04a', '#4c7f3a', '#c9a46a', '#5d8f4a', '#f2f5f8', '#7d8f4a', '#f2f5f8', '#a5523c', '#7ae7c7', '#ffd84d'];
/** 바닥 체크 두 번째 색 (참고작: 지역마다 바닥이 확 다름 — 얼음은 하늘색 체크, 사막은 모래 체크) */
const ZONE_GROUND2 = ['#8fc75c', '#6fae52', '#e8d39e', '#5fb06c', '#a9d6f5', '#7d6a52', '#ffffff', '#3e3238', '#ffffff', '#3a3e66'];
/** 지역 장식 종류 (협곡 가장자리에만 → 스코프 가운데를 가리지 않음) */
type PropKind = 'mushroom' | 'tree' | 'cactus' | 'palm' | 'pine' | 'stump' | 'cloud' | 'rock' | 'lollipop' | 'crystal';
const ZONE_PROP: readonly PropKind[] = ['mushroom', 'tree', 'cactus', 'palm', 'pine', 'stump', 'cloud', 'rock', 'lollipop', 'crystal'];
/** 굴(파랑 테두리 터널, 참고작)은 풀밭 지역에만 */
const ZONE_CAVES = [true, true, false, true, false, false, false, false, false, false];
/** 브릭 한 층 높이 (키트 단위 0.096 × 배율) */
const BH = (scale: number): number => 0.096 * scale;

function addProp(b: BrickBatch, kind: PropKind, x: number, z: number, k: number, decor: string): void {
  const S = 8;
  switch (kind) {
    case 'mushroom': {
      const cap = k % 2 ? '#d96fb0' : decor;
      for (let i = 0; i < 4; i++) b.add('round-1x1', x, i * BH(S), z, '#efe9df', 0, S);
      b.add('brick-2x4', x, 4 * BH(S), z, cap, 0, S);
      b.add('brick-2x2', x, 5 * BH(S), z, cap, Math.PI / 4, S);
      b.add('brick-2x2', x, 6 * BH(S), z, shadeHex(cap, 1.1), 0, 5);
      // 참고작 첫 지역: 바닥에 빨간 점박이 버섯이 몇 개 (가장자리 쪽만)
      const mx = x * 0.72 + (k % 2 ? -1 : 1) * 1.5, mz = z + 6;
      b.add('round-1x1', mx, 0, mz, '#f2ece2', 0, 5);
      b.add('brick-2x2', mx, BH(5), mz, '#c8443a', 0, 4);
      b.add('round-1x1', mx, BH(5) + BH(4), mz, '#ffffff', 0, 2);
      break;
    }
    case 'tree':
      for (let i = 0; i < 3; i++) b.add('brick-2x2', x, i * BH(S), z, '#6b4426', 0, 5);
      b.add('brick-2x4', x, 3 * BH(5), z, '#3f8a3a', 0, S);
      b.add('brick-2x4', x, 3 * BH(5), z, '#3f8a3a', Math.PI / 2, S);
      b.add('brick-2x2', x, 3 * BH(5) + BH(S), z, '#56a84a', 0, S);
      b.add('brick-2x2', x, 3 * BH(5) + BH(S) * 2, z, '#6cc05a', Math.PI / 4, 6);
      break;
    case 'cactus':
      for (let i = 0; i < 5; i++) b.add('brick-2x2', x, i * BH(6), z, '#4f9a4a', 0, 6);
      b.add('brick-1x2', x + 0.6, 2 * BH(6), z, '#4f9a4a', 0, 6);
      b.add('brick-2x2', x + 1.1, 3 * BH(6), z, '#4f9a4a', 0, 4);
      b.add('round-1x1', x, 5 * BH(6), z, '#ff6f91', 0, 4);
      if (k % 3 === 0) b.add('brick-2x4', x + 2, 0, z + 2, '#c9a46a', k, 7);
      break;
    case 'palm':
      for (let i = 0; i < 7; i++) b.add('round-1x1', x + i * 0.08, i * BH(S), z, '#9a6a3c', 0, S);
      for (let r = 0; r < 4; r++) b.add('plate-2x4', x + 0.56, 7 * BH(S), z, '#2f9e5a', (r * Math.PI) / 4, S);
      b.add('round-1x1', x + 0.56, 6.6 * BH(S), z + 0.3, '#7a5230', 0, 5);
      break;
    case 'pine':
      for (let i = 0; i < 2; i++) b.add('round-1x1', x, i * BH(S), z, '#6b4426', 0, S);
      b.add('brick-2x4', x, 2 * BH(S), z, '#2e6e4a', 0, 10);
      b.add('brick-2x4', x, 2 * BH(S), z, '#2e6e4a', Math.PI / 2, 10);
      b.add('brick-2x2', x, 2 * BH(S) + BH(10), z, '#3a8458', 0, 9);
      b.add('brick-2x2', x, 2 * BH(S) + BH(10) + BH(9), z, '#ffffff', Math.PI / 4, 6);
      if (k % 2) b.add('brick-2x2', x + 2.4, 0, z, '#bfe6ff', 0, 9);
      break;
    case 'stump':
      b.add('brick-2x2', x, 0, z, '#5a4030', 0, 9);
      b.add('round-1x1', x - 0.4, BH(9), z, '#4a3424', 0, 6);
      b.add('plate-2x2', x * 0.7, 0.01, z + 3, '#4f8a3a', k, 9);
      b.add('round-1x1', x * 0.7, BH(2), z + 3, '#ff8fb3', 0, 3);
      break;
    case 'cloud': {
      const y = 2 + (k % 3) * 1.2;
      for (const [dx, dz, sc] of [[0, 0, 12], [0.9, 0.3, 9], [-0.9, -0.2, 9], [0.3, 0.9, 8]] as const) b.add('round-1x1', x + dx, y, z + dz, '#ffffff', 0, sc);
      break;
    }
    case 'rock':
      b.add('brick-2x4', x, 0, z, '#3b3038', k, 9);
      b.add('brick-2x2', x + 0.3, BH(9), z, '#4a3c44', k, 8);
      b.add('plate-1x2', x, BH(9) + BH(8), z, '#ff7a2e', k, 8);
      b.add('round-1x1', x - 0.9, 0, z + 1, '#ff9a3c', 0, 5);
      break;
    case 'lollipop': {
      const c = ['#ff4d6d', '#70d6ff', '#ffd670', '#80ed99'][k % 4]!;
      for (let i = 0; i < 6; i++) b.add('round-1x1', x, i * BH(6), z, '#ffffff', 0, 6);
      b.add('brick-2x2', x, 6 * BH(6), z, c, 0, 12);
      b.add('round-1x1', x, 6 * BH(6) + BH(12), z, '#ffffff', 0, 8);
      if (k % 2) { for (let i = 0; i < 5; i++) b.add('round-1x1', x + 2, i * BH(6), z + 1.5, i % 2 ? '#ffffff' : '#e2445c', 0, 6); }
      break;
    }
    case 'crystal': {
      const c = k % 2 ? '#b48cff' : '#4cc9f0';
      for (let i = 0; i < 4; i++) b.add('brick-2x2', x, i * BH(6), z, c, i * 0.4, 6 - i);
      b.add('brick-2x2', x + 1.3, 0, z + 0.8, shadeHex(c, 0.8), 0.6, 5);
      b.add('round-1x1', x * 0.6, 3 + (k % 3), z, '#fff3b0', 0, 4);
      break;
    }
  }
}
const RANGE_SKY = '#bfe3ff';

const _dir = new THREE.Vector3();
const _c = new THREE.Vector3();
const _v = new THREE.Vector3();
const _look = { x: 0, y: 0 };
const _muzzle = new THREE.Vector3();
const _col = new THREE.Color();
const SPARK_PER = 8;
const SPARK_N = SPARK_PER * 12;
const _hitP = new THREE.Vector3();
function shadeHex(hex: string, k: number): string {
  return `#${new THREE.Color(hex).multiplyScalar(k).getHexString()}`;
}
/** 바닥 위 표시선: 깊이 쓰기 없이 바닥보다 앞에 그림 (먼 거리 Z-파이팅 방지) */
function decalMaterial(color: string, opacity: number): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -8 });
}

export class RangeScene {
  private readonly app: GameApp;
  private root: THREE.Group | null = null;
  private crowd: AnimalCrowd | null = null;
  private readonly handles = new Map<string, { h: AnimalHandle; mark: number }>();
  private mark = 0;
  /** 기지에서 보이는 미리보기 동물 시드 (하루마다 바뀜, 서버 판정과 무관한 보기용) */
  /** 기지 미리보기 = 서버 사격장과 같은 오늘의 공용 시드 */
  private get previewSeed(): number { return playerFieldSeed(Date.now() + this.app.api.clockOffset, this.app.api.account); }
  private shownSeed = -1;
  /** 이번 세션에 잡은 개체 (화면에서 뺌, 서버도 거부) */
  private readonly caught = new Set<string>();
  private readonly field: FieldAnimal[] = [];
  private session: SessionInfo | null = null;
  private yaw = 0;
  private pitch = 0;
  zoom = 1;
  private lastShot = 0;
  private busy = false;
  private maxLine: THREE.Mesh | null = null;
  private readonly uiRoot: HTMLDivElement;
  private readonly scope: HTMLElement;
  private readonly distEl: HTMLElement;
  private readonly maxTag: HTMLElement;
  private readonly zoomInput: HTMLInputElement;
  /** 지난 프레임에 사격장 조준 중이었나 (나올 때 한 번만 마우스 잠금을 풂) */
  private wasAiming = false;
  private readonly keys = new Set<string>();
  private savedFog: { near: number; far: number; color: THREE.Color } | null = null;
  private savedBg: THREE.Color | null = null;
  /** 입장 연출: 0→1 동안 넓은 시야각에서 조준 시야각으로 좁아짐 */
  private introT = 1;
  private exiting = false;
  private readonly title: HTMLElement;
  /** 마우스 커서 (화면 px). 터치면 has=false: 탭한 자리를 쏨 */
  private readonly cursor = { x: 0, y: 0, has: false };
  private readonly reticle: HTMLElement;
  private readonly msg: HTMLElement;
  private hoverFid = '';
  /** 동물 머리 위 등급 표시 (DOM 풀 32개 재사용) */
  private readonly rarityTags: HTMLDivElement[] = [];
  /** 이번 프레임에 놓은 등급 글자 화면 위치 (겹침 거르기, 매 프레임 재사용) */
  private readonly tagXY = new Float32Array(64);
  /** 마지막으로 동물을 맞힌 발의 총구·탄착 (서버가 거절하면 그때 총알을 날림) */
  private readonly shotFrom = new THREE.Vector3();
  private readonly shotTo = new THREE.Vector3();
  /** 영웅 이상 동물 주위를 맴도는 빛 입자 (Points 하나, 버퍼 재사용) */
  private sparkles: THREE.Points | null = null;
  private readonly sparkPos = new Float32Array(SPARK_N * 3);
  private readonly sparkCol = new Float32Array(SPARK_N * 3);
  /** 1인칭 손에 든 총 (카메라 자식) */
  private viewGun: THREE.Object3D | null = null;
  private viewGunId = -1;
  private gunKick = 0;
  /** 입장 연출: 총을 던져 받기 (0→1). 1 미만이면 아직 못 쏨 */
  private tossT = 1;
  /** 맞힘 → 공개 연출 (Task 9). 끝나면 resume() */
  onCatch: ((r: ShootOk, hit: FieldAnimal, from: THREE.Vector3) => void) | null = null;
  /** 쏜 동물 (탄환이 닿을 때까지 멈춤) */
  private frozen: FieldAnimal | null = null;

  /** 사냥터 동물 보이기/숨기기 (총알이 멈춰 있는 동안 배경 동물이 안 보이게) */
  setFieldVisible(on: boolean): void {
    if (this.crowd) this.crowd.root.visible = on;
    this.onlyFrozen = false;
  }

  /** 총알이 날아가는 동안: 맞을 동물만 그 자리에 멈춘 채 보이고 나머지는 숨김 (사용자 2026-12-03 "맞는 대상이 가만히 있어야") */
  showOnlyTarget(): void {
    if (this.crowd) this.crowd.root.visible = true;
    this.onlyFrozen = true;
  }
  private onlyFrozen = false;

  /** 서버가 아는 오늘 잡은 자리 (새로고침해도 빈자리 유지) */
  private takeKilled(sess: SessionInfo): void {
    if (sess.seed !== this.shownSeed) return; // 시드가 바뀌면 update가 비우고 다시 부름
    for (const f of sess.killed ?? []) this.caught.add(fieldSlot(f));
  }

  /** 탄환이 닿음: 그 동물을 사냥터에서 뺌 (공개 연출이 부름) */
  markHit(fid: string): void {
    // 자리째 비움: 밤이 지나 시드가 바뀔 때까지 이 자리엔 새 동물이 안 나옴 (자리는 하루 최대 32개)
    this.caught.add(fieldSlot(fid));
    this.frozen = null;
  }
  onExit: (() => void) | null = null;
  /** 울타리가 꽉 차 대기 동물이 있음 → 나가서 정리 창 */
  onPending: (() => void) | null = null;
  /** 발사 순간 (총구 불꽃·탄환 연출용). 맞힌 동물 또는 null */
  onShot: ((target: FieldAnimal | null) => void) | null = null;

  constructor(app: GameApp) {
    this.app = app;
    this.uiRoot = el('div', 'r-ui');
    this.uiRoot.hidden = true;
    // 스코프 (참고작: 검은 원 + 가운데 십자선). 총 등급마다 조준선 모양이 다름 (data-tier)
    this.scope = el('div', 'r-scope on');
    for (const c of ['sc-ring', 'sc-ring2', 'sc-h', 'sc-v', 'sc-dot']) this.scope.append(el('div', c));
    const cross = el('div', 'r-cross');
    this.distEl = el('div', 'r-dist');
    this.maxTag = el('div', 'r-max', t('range.maxLine'));
    const zoomBox = el('div', 'r-zoom ui-on');
    this.zoomInput = el('input');
    this.zoomInput.type = 'range';
    this.zoomInput.min = '1';
    this.zoomInput.step = '0.1';
    this.zoomInput.value = '1';
    this.zoomInput.className = 'ui-on';
    this.zoomInput.addEventListener('input', () => { this.zoom = Number(this.zoomInput.value); });
    const kw = el('div', 'key'); kw.append(el('b', '', 'W'), el('span', 'outline', t('range.zoomIn')));
    const ks = el('div', 'key'); ks.append(el('b', '', 'S'), el('span', 'outline', t('range.zoomOut')));
    zoomBox.append(kw, this.zoomInput, ks);
    const leave = button(t('range.leave'), () => this.exit(), 'btn red r-leave');
    this.title = el('div', 'r-title outline', t('range.title'));
    this.reticle = el('div', 'r-reticle');
    this.msg = el('div', 'r-msg outline');
    for (let i = 0; i < 32; i++) { const tg = el('div', 'r-rarity outline'); tg.hidden = true; this.rarityTags.push(tg); }
    this.uiRoot.append(...this.rarityTags);
    // PC(마우스): 조준 중엔 커서를 숨기고 마우스로 화면을 돌려 버튼을 누를 수 없음 (사용자 2026-12-03) → 버튼 대신 Esc 안내 (CSS가 기기별로 하나만 보임)
    const esc = el('div', 'key r-esc');
    // Tab = 마우스 고정/풀기 안내 (플레이 피드백 2026-12-08 "탭 누르면 커서 고정되는 게 없음": 기능은 있었는데 안내가 없었음)
    const tabLabel = el('span', 'outline', t('range.lockOn'));
    esc.append(el('b', '', 'Esc'), el('span', 'outline', t('range.leave')), el('b', 'r-tab', 'Tab'), tabLabel);
    app.controls.onLockChange = (locked) => { tabLabel.textContent = t(locked ? 'range.lockOff' : 'range.lockOn'); };
    this.uiRoot.append(this.scope, this.title, this.msg, cross, this.reticle, this.distEl, this.maxTag, zoomBox, leave, esc);
    cross.hidden = true;
    window.addEventListener('pointermove', (e) => {
      if (e.pointerType !== 'mouse') return;
      this.cursor.x = e.clientX;
      this.cursor.y = e.clientY;
      this.cursor.has = true;
      // FPS처럼: 마우스를 움직이면 카메라가 돌아감 (조준선은 늘 가운데). 줌할수록 천천히
      // 자동 확대가 끝날 때까지는 마우스로 돌리지 않음 (사용자 2026-12-03)
      // 잠금 중에도 같은 움직임 값(movementX/Y)으로 돎
      if (this.app.place === 'range' && this.tossT >= 0.85 && !this.autoZoom && !this.autoPending) {
        this.yaw = THREE.MathUtils.clamp(this.yaw - e.movementX * 0.0024 / this.zoom, -0.9, 0.9);
        this.pitch = THREE.MathUtils.clamp(this.pitch - e.movementY * 0.0024 / this.zoom, -0.75, 0.2);
      }
    });
    // PC: 사격장에서 클릭하면 마우스를 잠금 (사용자 2026-12-03 "조준할 때 커서가 밖으로 나가는 느낌": 숨긴 커서가 화면 끝에 닿으면
    // 더 돌지 않고 창 밖으로 나갔음). 잠금은 클릭 안에서만 걸림. Esc는 브라우저가 먼저 잠금을 풂 → 한 번 더 누르면 나가기
    window.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse' && e.button === 0 && this.app.place === 'range' && this.tossT >= 0.85 && !this.app.controls.locked && !(e.target as HTMLElement | null)?.closest?.('.ui-on')) this.app.controls.lockMouse();
    });
    // 커서가 창 밖으로 나가거나 창이 포커스를 잃으면 가장자리 돌기를 멈춤 (커서가 가장자리에 남아 화면이 혼자 돌던 것)
    const lost = (): void => { this.cursor.has = false; };
    document.documentElement.addEventListener('mouseleave', lost);
    window.addEventListener('blur', lost);
    app.ui.append(this.uiRoot);
    // 같은 월드에 늘 보임 (기지에서도 입구 너머로 사냥터와 동물이 보이게)
    this.build();
    window.addEventListener('keydown', (e) => {
      this.keys.add(e.code);
      // Esc = 사격장 나가기 (맞는 연출 중엔 안 됨)
      if (e.code === 'Escape' && this.app.place === 'range' && !e.repeat) void this.exit();
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('wheel', (e) => {
      if (this.app.place !== 'range') return;
      this.setZoom(this.zoom * (e.deltaY < 0 ? 1.15 : 1 / 1.15));
    }, { passive: true });
  }

  get active(): boolean {
    return this.app.place === 'range' || this.app.place === 'reveal';
  }

  /**
   * 최대 배율 = ZOOM_BASE × (내 최대 사거리 / 150m). 첫 지역(150m)에선 5배, 훈련으로 사거리가 늘면 같이 커짐.
   * 총과는 상관없음 (사용자 2026-12-04 "원작은 총이 좋아지면 주사위만, 최대 확대는 훈련으로")
   */
  private get maxZoom(): number {
    const dz = maxShotDistance(this.app.state.range) - EYE_Z;
    return ZOOM_BASE * Math.max(1, dz / ZOOM_REF_DIST);
  }

  /** 입장 직후 자동 확대 (참고작): 왼쪽 줌 막대가 올라가며 내 최대 사거리 선까지 당겨 봄 */
  private autoZoom: { t: number; dur: number; z0: number; z1: number; p0: number; p1: number; y0: number } | null = null;
  private autoPending = false;

  private startAutoZoom(): void {
    const max = maxShotDistance(this.app.state.range);
    const dz = max - EYE_Z;
    // 참고작: 줌 막대가 끝까지 올라가며 최대 사거리 선까지 당겨 봄 (총의 최대 배율)
    const z1 = this.maxZoom;
    const p1 = -Math.atan2(EYE_Y - RANGE_Y, dz);
    // 배율이 클수록 조금 더 천천히 (×2마다 +0.3초, 1.8~2.8초)
    const dur = Math.min(2.8, 1.8 + 0.3 * Math.log2(Math.max(1, z1 / Math.max(1, this.zoom))));
    this.autoZoom = { t: 0, dur, z0: this.zoom, z1, p0: this.pitch, p1, y0: this.yaw };
  }

  private updateAutoZoom(dt: number): void {
    const a = this.autoZoom;
    if (!a) return;
    a.t = Math.min(1, a.t + dt / a.dur);
    const ease = (x: number): number => (x < 0.5 ? 2 * x * x : 1 - (-2 * x + 2) ** 2 / 2);
    // 1) 먼저 확대 전(넓은 시야)에서 조준점(최대 사거리 선, 협곡 가운데)으로 시선만 돌림 (앞 25%)
    // 2) 그다음 그 자리로 곧장 확대. 예전엔 확대하면서 시선이 바닥에서 위로 같이 올라가 멀미 (사용자 2026-12-03)
    const ka = ease(Math.min(1, a.t / 0.25));
    const kz = ease(Math.max(0, (a.t - 0.25) / 0.75));
    this.pitch = a.p0 + (a.p1 - a.p0) * ka;
    this.yaw = a.y0 * (1 - ka);
    // 배율은 곱으로 보간 (같은 비율로 고르게)
    this.setZoom(a.z0 * (a.z1 / a.z0) ** kz);
    if (a.t >= 1) this.autoZoom = null;
  }

  private setZoom(z: number): void {
    this.zoom = Math.min(this.maxZoom, Math.max(1, z));
    this.zoomInput.value = String(this.zoom);
  }

  /** 문에 닿으면: 서버 세션을 받고 사격장으로 */
  async enter(): Promise<boolean> {
    if (this.busy) return false;
    this.busy = true;
    // 지난 연출이 중간에 끊겼어도 동물이 숨은 채로 남지 않게
    this.setFieldVisible(true);
    try {
      const r = await this.app.api.rangeEnter();
      if (!r.ok) {
        this.frozen = null;
        if (r.reason === 'pending') this.app.hud.toast(t('range.pending'), 2600);
        if (r.state) this.app.setState(r.state);
        return false;
      }
      this.session = r.session;
      this.takeKilled(r.session);
    } finally {
      this.busy = false;
    }
    const app = this.app;
    // 입장 연출 1: 카메라가 캐릭터 뒤에서 문 안으로 돌진 (시야각이 넓어지며 속도감) → 흰 화면
    app.place = 'transition';
    app.hud.setVisible(false);
    // 총 던져 받기 연출 (내 캐릭터) → 눈높이로 들어가며 사냥터 쪽으로 → 흰 화면
    await app.playGunToss(new THREE.Vector3(0, EYE_Y, EYE_Z), new THREE.Vector3(0, EYE_Y - 3, 60));
    await app.director.fade(true, '#ffffff', 180);
    this.build();
    app.director.release();
    app.place = 'range';
    this.introT = 0;
    // 같은 월드: 기지는 그대로 두고 내 캐릭터만 숨김 (1인칭)
    app.avatar.root.visible = false;
    app.hud.setVisible(false);
    app.controls.setJoystickEnabled(false);
    this.yaw = 0;
    this.pitch = -0.1;
    // 들어오기 전 커서 위치(나가기 버튼 등 가장자리)로 바로 돌지 않게: 새로 움직여야 가장자리 돌기
    this.cursor.has = false;
    this.zoomInput.max = String(this.maxZoom);
    this.setZoom(1);
    this.uiRoot.hidden = false;
    const scene = app.stage.scene;
    const fog = scene.fog as THREE.Fog;
    this.savedFog = { near: fog.near, far: fog.far, color: fog.color.clone() };
    this.savedBg = (scene.background as THREE.Color).clone();
    // 참고작: 하늘은 늘 파랗고 먼 지역도 또렷함 (예전엔 가장 먼 지역 색으로 안개를 깔아 우주 지역이면 전체가 보랏빛)
    fog.near = CANYON_LEN * 0.9;
    fog.far = CANYON_LEN * 2.2;
    fog.color.set(RANGE_SKY);
    (scene.background as THREE.Color).set(RANGE_SKY);
    app.stage.camera.far = CANYON_LEN + 300;
    // 먼 거리 깊이 정밀도: near를 올림 (1인칭이라 가까운 물체 없음)
    app.stage.camera.near = 0.5;
    this.updateMaxLine();
    this.tossT = 0;
    this.autoPending = true;
    this.autoZoom = null;
    // 입장 연출 2: 흰 화면이 걷히며 1인칭 조준 시점으로 좁아짐 + 제목 쾅
    this.title.classList.remove('slam');
    void this.title.offsetWidth;
    this.title.classList.add('slam');
    void app.director.fade(false, '#ffffff', 420);
    return true;
  }

  async exit(): Promise<void> {
    if (!this.active || this.exiting) return;
    this.exiting = true;
    const app = this.app;
    // 나가기 연출: 검은 화면으로 덮고 바꾼 뒤 걷음
    this.uiRoot.hidden = true;
    document.body.classList.remove('fps-aim');
    await app.director.fade(true, '#000000', 220);
    for (const e of this.handles.values()) this.crowd?.remove(e.h);
    this.handles.clear();
    this.session = null;
    // caught는 비우지 않음: 같은 날 다시 들어와도 잡은 동물은 계속 빠짐 (시드가 바뀌면 update에서 비움)
    if (this.viewGun) this.viewGun.visible = false;
    this.uiRoot.hidden = true;
    const scene = app.stage.scene;
    if (this.savedFog) {
      const fog = scene.fog as THREE.Fog;
      fog.near = this.savedFog.near;
      fog.far = this.savedFog.far;
      fog.color.copy(this.savedFog.color);
    }
    if (this.savedBg) (scene.background as THREE.Color).copy(this.savedBg);
    app.stage.camera.far = BASE_CAMERA_FAR;
    app.stage.camera.near = 0.1;
    app.stage.camera.fov = BASE_FOV;
    app.stage.camera.updateProjectionMatrix();
    app.controls.setJoystickEnabled(true);
    app.returnToBase();
    this.onExit?.();
    this.exiting = false;
    await app.director.fade(false, '#000000', 320);
  }

  /** 1인칭 총: 오른쪽 아래, 쏘면 뒤로 튐, 확대(스코프) 중엔 숨김 */
  private updateViewGun(dt: number): void {
    const cam = this.app.stage.camera;
    if (cam.parent !== this.app.stage.scene) this.app.stage.scene.add(cam);
    const id = this.app.state.gun;
    if (id !== this.viewGunId) {
      this.viewGun?.removeFromParent(); // 지오메트리·재질은 총 캐시 공유 → dispose 안 함
      this.viewGun = makeGun(GUNS[id]!.model, this.app.kit);
      this.viewGun.scale.setScalar(0.62);
      this.viewGun.castShadow = false;
      cam.add(this.viewGun);
      this.viewGunId = id;
    }
    const g = this.viewGun!;
    this.gunKick = Math.max(0, this.gunKick - dt * 6);
    // 스코프로 볼 때는 손에 든 총을 숨김 (참고작). 던져 받기 동안만 보임
    g.visible = this.app.place === 'range' && this.tossT < 0.85;
    if (this.tossT < 1) {
      // 오른쪽 아래 화면 밖에서 빙글빙글 두 바퀴 돌며 날아와 손에 착 (마지막에 살짝 출렁)
      this.tossT = Math.min(1, this.tossT + dt / 0.7);
      const k = this.tossT;
      const e = 1 - (1 - k) ** 3;
      const arc = Math.sin(k * Math.PI) * 0.35;
      g.position.set(0.34 + (1 - e) * 0.9, -0.29 - (1 - e) * 0.8 + arc, -0.78 + (1 - e) * 0.3);
      const settle = k > 0.85 ? Math.sin((k - 0.85) / 0.15 * Math.PI) * 0.12 : 0;
      g.rotation.set(0.05 + (1 - e) * Math.PI * 4 + settle, 0.1 + (1 - e) * 1.2, (1 - e) * Math.PI * 2);
      return;
    }
    g.position.set(0.34, -0.29 + this.gunKick * 0.04, -0.78 + this.gunKick * 0.12);
    g.rotation.set(0.05 + this.gunKick * 0.25, 0.1, 0);
  }

  /** 연출이 끝나고 다시 사격 */
  resume(): void {
    this.app.place = 'range';
    this.uiRoot.hidden = false;
    this.updateMaxLine();
  }

  hideUi(): void {
    this.uiRoot.hidden = true;
  }

  /** 정적 협곡은 처음 한 번만 만들고 다시 씀 */
  private build(): void {
    if (this.root) return;
    const kit = this.app.kit;
    const root = new THREE.Group();
    const b = new BrickBatch();
    // 동굴 굴 (모두 같은 지오메트리·재질 하나)
    const caveGeo = new THREE.PlaneGeometry(4.2, 4.8);
    const caveMat = new THREE.MeshBasicMaterial({ color: '#141018' });
    const S = 15; // 큰 브릭 (스터드 1.2m)
    const brickLen = 0.318 * S;
    const brickH = 0.096 * S;
    for (const zd of ZONES) {
      const zi = zd.id - 1;
      // 첫 지역은 입구 바로 앞(-6)부터: 기지 바닥(-6까지)과 겹치지 않게
      const from = zi === 0 ? -6 : zd.distFrom;
      const len = zd.distTo - from + (zi === ZONES.length - 1 ? 60 : 0);
      // 두 톤 체크 브릭판 (참고작 사냥터 바닥)
      const g = studGround(WALL_X * 2 + 6, len, ZONE_GROUND[zi]!, 1.6, ZONE_GROUND2[zi]!);
      g.position.set(0, 0, from + len / 2);
      root.add(g);
      for (let z = from; z < from + len; z += brickLen) {
        for (let row = 0; row < 8; row++) {
          const off = row % 2 ? brickLen / 2 : 0;
          // 체크 무늬 (두 톤) + 맨 위 풀/눈 줄
          const ci = Math.round(z / brickLen) + row;
          const c = row === 7 ? ZONE_DECOR[zi]! : ci % 2 ? ZONE_WALL[zi]! : shadeHex(ZONE_WALL[zi]!, 0.88);
          b.add('brick-2x4', -WALL_X, row * brickH, z + off, c, Math.PI / 2, S);
          b.add('brick-2x4', WALL_X, row * brickH, z + off, c, Math.PI / 2, S);
        }
      }
      // 장식: 지역마다 다른 소품, 협곡 가장자리에만 (가운데 바닥은 비워 둠: 참고작 스코프처럼 동물만 보이게, 2026-12-02)
      const zl = zd.distTo - zd.distFrom;
      for (let k = 0; k < 10; k++) {
        const z = zd.distFrom + ((k + 0.5) / 10) * zl;
        const x = (k % 2 ? 1 : -1) * (WALL_X - 2.2 - (k % 3) * 0.8);
        addProp(b, ZONE_PROP[zi]!, x, z, k, ZONE_DECOR[zi]!);
      }
      // 벽 동굴 입구: 검은 굴 + 밝은 파랑 테두리 브릭 (풀밭 지역만, 양쪽 벽 4개)
      if (ZONE_CAVES[zi]) for (let k = 0; k < 4; k++) {
        const z = zd.distFrom + ((k + 0.5) / 4) * zl;
        const side = k % 2 ? 1 : -1;
        const wx = side * (WALL_X - 1.3);
        const cave = new THREE.Mesh(caveGeo, caveMat);
        cave.position.set(wx, 2.4, z);
        cave.rotation.y = side > 0 ? -Math.PI / 2 : Math.PI / 2;
        root.add(cave);
        for (const dz of [-2.6, 2.6]) for (let i = 0; i < 4; i++) b.add('brick-2x2', wx, i * 1.44, z + dz, '#8ec9e8', 0, 8);
        for (let dz = -2.6; dz <= 2.61; dz += 1.3) b.add('brick-2x2', wx, 4 * 1.44, z + dz, '#8ec9e8', 0, 8);
      }
      // 지역 경계 표시선
      if (zi > 0) {
        const line = new THREE.Mesh(new THREE.PlaneGeometry(WALL_X * 2, 1.2), decalMaterial('#ffffff', 0.6));
        line.rotation.x = -Math.PI / 2;
        line.position.set(0, 0.01, zd.distFrom);
        line.renderOrder = 1;
        root.add(line);
      }
    }
    // 저격대: 발판 아래 기둥 블록 + 앞 난간 (1인칭 화면 아래쪽에 보임)
    // 절벽 앞면: 기지 끝(EDGE_Z) 아래 사냥터 바닥에서 기지 높이까지 (체크 갈색)
    for (let x = -WALL_X; x <= WALL_X + 0.01; x += brickLen) {
      for (let r = 0; (r + 1) * brickH <= -RANGE_Y + 0.01; r++) b.add('brick-2x4', x, r * brickH, EDGE_Z + 1.2, (Math.round(x / brickLen) + r) % 2 ? '#8a5a3c' : '#7a4e33', 0, S);
    }
    root.add(b.build(kit));
    // 최대 사거리 선
    this.maxLine = new THREE.Mesh(new THREE.PlaneGeometry(WALL_X * 2, 1.6), decalMaterial('#e2445c', 0.85));
    this.maxLine.rotation.x = -Math.PI / 2;
    this.maxLine.position.y = 0.01;
    this.maxLine.renderOrder = 2;
    root.add(this.maxLine);
    this.crowd = new AnimalCrowd(kit);
    root.add(this.crowd.root);
    this.root = root;
    // 빛 입자
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.BufferAttribute(this.sparkPos, 3).setUsage(THREE.DynamicDrawUsage));
    sg.setAttribute('color', new THREE.BufferAttribute(this.sparkCol, 3).setUsage(THREE.DynamicDrawUsage));
    this.sparkles = new THREE.Points(sg, new THREE.PointsMaterial({ size: 0.9, map: glowTexture(), vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.sparkles.frustumCulled = false;
    root.add(this.sparkles);
    root.position.y = RANGE_Y;
    this.app.stage.scene.add(root);
  }

  private updateMaxLine(): void {
    if (this.maxLine) this.maxLine.position.z = maxShotDistance(this.app.state.range);
  }

  /**
   * 동물 시각. 새 서버 = 서버 절대 시각. 옛 서버(입장 응답에 killed가 없음)는 입장 후 경과 시간으로 판정하므로 그에 맞춤:
   * 배포 서버가 새 코드로 안 바뀐 채 새 클라만 나가면 모든 발이 거절됐음 (사용자 2026-12-03 "맞춰도 안 잡힌다")
   */
  private serverT(): number {
    const now = Date.now() + this.app.api.clockOffset;
    return this.session && this.session.killed === undefined ? now - this.session.t0 : now;
  }

  /** 조준선 방향으로 가장 가까이 맞는 동물 (구 판정) */
  /** 화면 (sx, sy) 근처에서 가장 가까운 동물: 동물 화면 크기 + 여유(최소 26px) 안이면 잡음 (조준 보정) */
  private pick(sx: number, sy: number): { a: FieldAnimal; dist: number } | null {
    const cam = this.app.stage.camera;
    const W = innerWidth, H = innerHeight;
    let best: FieldAnimal | null = null;
    let bestD = Infinity;
    // 조준선이 몸 안에 들어간 동물 중 카메라에서 가장 가까운(앞) 것 우선 (플레이 피드백 2026-12-08: 겹치면 뒤 동물이 잡힘)
    let front: FieldAnimal | null = null;
    let frontZ = Infinity;
    // 최대 사거리 밖 동물은 아예 고르지 않음 (참고작: 맞히면 무조건 잡힘, "너무 멀어요" 없음). 서버 판정보다 2% 안쪽
    const reach = maxShotDistance(this.app.state.range) * 0.98;
    for (const a of this.field) {
      if (this.caught.has(fieldSlot(a.fid))) continue;
      if (Math.hypot(a.x, a.z) > reach) continue;
      const s = fieldScale(a.species);
      _c.set(a.x, RANGE_Y + 0.55 * s, a.z).project(cam);
      if (_c.z >= 1) continue;
      const px = (_c.x * 0.5 + 0.5) * W, py = (-_c.y * 0.5 + 0.5) * H;
      // 동물 반지름의 화면 크기
      _v.set(a.x, RANGE_Y + 1.3 * s, a.z).project(cam);
      const body = Math.abs((-_v.y * 0.5 + 0.5) * H - py);
      const rad = Math.max(26, body * 1.3);
      const d = Math.hypot(px - sx, py - sy);
      if (d <= rad && d < bestD) { bestD = d; best = a; }
      if (d <= body * 0.85 && _c.z < frontZ) { frontZ = _c.z; front = a; }
    }
    const hit = front ?? best;
    return hit ? { a: hit, dist: Math.hypot(hit.x, hit.z) } : null;
  }

  private async fire(sx = innerWidth / 2, sy = innerHeight / 2): Promise<void> {
    if (this.app.place !== 'range' || !this.session || this.busy || this.exiting || this.tossT < 0.85) return;
    const now = performance.now();
    if (now - this.lastShot < SHOT_COOLDOWN_MS) return;
    this.lastShot = now;
    this.gunKick = 1;
    const p = this.pick(sx, sy);
    this.onShot?.(p ? p.a : null);
    this.shotFx(p ? p.a : null, sx, sy);
    // 참고작: 동물이 아닌 곳을 쏘면 그냥 총만 쏨 (빗나감 글자 없음)
    if (!p) return;
    this.busy = true;
    const hit = { ...p.a };
    this.frozen = { ...hit };
    const tShot = this.serverT();
    // 같은 shotId로 한 번 더 시도: 서버가 이미 반영했으면 저장된 결과를 그대로 돌려줌 (응답만 잃어버린 경우)
    const shotId = crypto.randomUUID();
    try {
      let r: Awaited<ReturnType<typeof this.app.api.shoot>>;
      try { r = await this.app.api.shoot(shotId, hit.fid, tShot); }
      catch { r = await this.app.api.shoot(shotId, hit.fid, tShot); }
      if (r.state) this.app.setState(r.state);
      // 기다리는 사이 나갔으면: 결과만 알리고 연출은 생략
      if (!this.session || this.exiting) {
        this.frozen = null;
        // 잡힌 자리는 다음 입장에도 비어 있어야 함 (서버는 이미 잡음으로 기록)
        if (r.ok) this.markHit(hit.fid);
        if (r.ok) this.app.hud.toast(`${t('reveal.caught')} ${t(`animal.${r.slot.animal}`)}`, 2400);
        return;
      }
      if (!r.ok) {
        this.frozen = null;
        // 거절돼도(이미 잡힘·시간·사거리) 총알은 날아가 보이게: 동물을 겨눈 발은 총구 불꽃만 내고 서버 답을 기다려서,
        // 거절되면 총이 안 나간 것처럼 보였음 (사용자 2026-12-03 "바닥은 쏴지는데 동물한테는 안 쏴진다")
        this.app.fx.fire(this.shotFrom, this.shotTo, { flashSize: 0 });
        if (r.reason === 'pending') { this.onPending?.(); return; }
        if (r.reason === 'session') { this.app.hud.toast(t('range.renew')); void this.renew(); return; }
        // 보이는데 서버가 "이미 잡음"이면 화면에서도 바로 빼서, 보이는데 안 잡히는 동물이 없게 (사용자 2026-12-03)
        if (r.reason === 'gone') this.markHit(hit.fid);
        // range·cooldown·gone(이미 잡힘/사라짐)·time: 글자 없이 넘어감 (다음 발 쏘면 됨)
        console.warn('[hunt] shot rejected:', r.reason, hit.fid, { t: tShot, now: Date.now(), offset: this.app.api.clockOffset, seed: this.session?.seed });
        return;
      }
      this.app.place = 'reveal';
      document.body.classList.remove('fps-aim');
      this.app.controls.releaseLock();
      this.onCatch?.(r, hit, this.app.stage.camera.position.clone());
    } catch {
      this.app.hud.toast(t('range.busy'));
    } finally {
      this.busy = false;
    }
  }

  /** 쏘기 효과: 총구 불꽃·궤적·탄착(맞으면 하얀 파편, 빗나가면 땅 먼지) + 반동 */
  private shotFx(target: FieldAnimal | null, sx: number, sy: number): void {
    const cam = this.app.stage.camera;
    if (this.viewGun) this.viewGun.getWorldPosition(_muzzle);
    else _muzzle.copy(cam.position);
    cam.getWorldDirection(_dir);
    _muzzle.addScaledVector(_dir, 0.45);
    // 탄환은 커서(탭) 방향으로
    _dir.set((sx / innerWidth) * 2 - 1, -(sy / innerHeight) * 2 + 1, 0.5).unproject(cam).sub(cam.position).normalize();
    if (target) {
      _hitP.set(target.x, RANGE_Y + 0.55 * fieldScale(target.species), target.z);
      this.shotFrom.copy(_muzzle);
      this.shotTo.copy(_hitP);
      // 맞힌 발은 총구 불꽃만 (총알은 다음 연출에서 날아감: 여기서 궤적을 그리면 이미 날아간 것처럼 보임)
      this.app.fx.fire(_muzzle, _muzzle, { flashSize: this.zoom > 1.5 ? 0 : 0.5 });
    } else {
      // 땅에 맞은 자리 (광선과 y=0 평면), 하늘이면 앞으로 400m
      const tt = _dir.y < -0.001 ? (RANGE_Y - cam.position.y) / _dir.y : 400;
      _hitP.copy(cam.position).addScaledVector(_dir, Math.min(tt, CANYON_LEN));
      // 최대 사거리 너머를 쏘면: 사거리 선에 반투명 빨간 벽이 잠깐 서고 탄환이 거기서 막힘 (참고작)
      const reach = maxShotDistance(this.app.state.range);
      if (_dir.z > 0.01 && (_dir.y >= -0.001 || Math.hypot(_hitP.x, _hitP.z) > reach)) {
        const k = (reach - cam.position.z) / _dir.z;
        if (k > 0) { _hitP.copy(cam.position).addScaledVector(_dir, k); this.showWall(reach); }
      }
      this.app.fx.fire(_muzzle, _hitP, { dust: _dir.y < -0.001, flashSize: this.zoom > 1.5 ? 0 : 0.5 });
    }
    // 반동: 조준이 살짝 튀었다 돌아옴
    this.pitch = Math.min(0.2, this.pitch + 0.012 / this.zoom);
  }

  private wall: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial> | null = null;
  private wallT = 0;

  private showWall(dist: number): void {
    if (!this.wall) {
      const c = document.createElement('canvas');
      c.width = 64; c.height = 64;
      const g = c.getContext('2d')!;
      const grd = g.createLinearGradient(0, 0, 0, 64);
      grd.addColorStop(0, 'rgba(255,60,70,0)');
      grd.addColorStop(0.5, 'rgba(255,60,70,.55)');
      grd.addColorStop(1, 'rgba(255,60,70,.85)');
      g.fillStyle = grd; g.fillRect(0, 0, 64, 64);
      g.fillStyle = 'rgba(255,255,255,.5)';
      for (let x = 0; x < 64; x += 16) g.fillRect(x, 0, 2, 64);
      const tex = new THREE.CanvasTexture(c);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.wrapS = THREE.RepeatWrapping;
      tex.repeat.set(8, 1);
      this.wall = new THREE.Mesh(new THREE.PlaneGeometry(FIELD_HALF_WIDTH * 2 + 8, 7), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, side: THREE.DoubleSide, opacity: 0 }));
      this.wall.rotation.y = Math.PI;
      this.app.stage.scene.add(this.wall);
    }
    this.wall.position.set(0, RANGE_Y + 3.5, dist);
    this.wall.visible = true;
    this.wallT = 1;
  }

  private updateWall(dt: number): void {
    if (!this.wall || this.wallT <= 0) return;
    this.wallT = Math.max(0, this.wallT - dt / 0.7);
    this.wall.material.opacity = Math.min(1, this.wallT * 1.6) * 0.8;
    this.wall.scale.y = 0.6 + 0.4 * Math.min(1, (1 - this.wallT) * 5);
    if (this.wallT === 0) this.wall.visible = false;
  }

  /** 영웅 이상 동물 주위로 빛 입자가 맴돎 (등급 색, 신화는 무지개) */
  private updateSparkles(): void {
    const sp = this.sparkles;
    if (!sp) return;
    const tt = performance.now() * 0.001;
    let n = 0;
    for (const a of this.field) {
      if (n >= SPARK_N) break;
      if (this.caught.has(fieldSlot(a.fid))) continue;
      const def = animalById(a.species);
      const lvl = def ? RARITY_ORDER.indexOf(def.rarity) : 0;
      if (lvl < 3) continue;
      const s = fieldScale(a.species);
      _col.set(RARITY_COLOR[def!.rarity]);
      for (let k = 0; k < SPARK_PER; k++, n++) {
        const ang = tt * (1.2 + k * 0.07) + (k / SPARK_PER) * Math.PI * 2;
        const r = s * (0.9 + 0.25 * Math.sin(tt * 2 + k));
        this.sparkPos[n * 3] = a.x + Math.cos(ang) * r;
        this.sparkPos[n * 3 + 1] = s * (0.4 + ((k * 0.37 + tt * 0.5) % 1) * 1.4);
        this.sparkPos[n * 3 + 2] = a.z + Math.sin(ang) * r;
        if (lvl >= 5) _col.setHSL((tt * 0.2 + k / SPARK_PER) % 1, 0.9, 0.65);
        this.sparkCol[n * 3] = _col.r; this.sparkCol[n * 3 + 1] = _col.g; this.sparkCol[n * 3 + 2] = _col.b;
      }
    }
    sp.geometry.setDrawRange(0, n);
    (sp.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    (sp.geometry.getAttribute('color') as THREE.BufferAttribute).needsUpdate = true;
  }

  /** 세션이 끝났으면 조용히 새 세션 (새 시드·시각) */
  private async renew(): Promise<void> {
    try {
      const r = await this.app.api.rangeEnter();
      if (r.ok) { this.session = r.session; this.takeKilled(r.session); }
      else if (r.reason === 'pending') this.onPending?.();
    } catch { /* 다음 발사 때 다시 */ }
  }

  update(dt: number): void {
    // 사격장 안에서 밤이 되면 바로 나감: 들어오는 연출(총 던지기) 중에 밤이 되면 clock.onNight이 나가기를 못 불러
    // 밤에 사격장에 남은 채로 쏴도 서버가 거절해 아무것도 안 되던 버그 (사용자 2026-12-02)
    if (this.app.place === 'range' && this.session && !this.exiting && !this.busy && worldPhase(Date.now() + this.app.api.clockOffset).night && !newHunter(this.app.state)) {
      this.app.hud.showBanner(t('world.closed'), 2600);
      void this.exit();
    }
    if (!this.crowd) return;
    const app = this.app;
    // 동물 (기지에서는 미리보기 시드, 사격장에서는 서버 세션 시드). 시드가 바뀌면 무리를 비우고 새로
    const seed = this.session ? this.session.seed : this.previewSeed;
    if (seed !== this.shownSeed) {
      for (const e of this.handles.values()) this.crowd.remove(e.h);
      this.handles.clear();
      // 시드 = 그날 배치. 밤이 지나 바뀌면 빈자리도 다시 채워짐
      this.shownSeed = seed;
      this.caught.clear();
      if (this.session) this.takeKilled(this.session);
    }
    if (this.session) fieldAtInto(this.field, seed, this.session.maxZone, this.serverT(), this.session.reach ?? Infinity, this.session.pity);
    else fieldAtInto(this.field, seed, maxZoneFor(app.state.range), Date.now(), maxShotDistance(app.state.range));
    const mark = ++this.mark;
    for (const a of this.field) {
      if (this.caught.has(fieldSlot(a.fid))) continue;
      let e = this.handles.get(a.fid);
      if (!e) { e = { h: this.crowd.add(a.species), mark }; this.handles.set(a.fid, e); }
      e.mark = mark;
      // 맞은(쏜) 동물은 탄환이 닿을 때까지 그 자리에 멈춰 있음
      const fz = this.frozen && this.frozen.fid === a.fid ? this.frozen : null;
      const sc = this.onlyFrozen && !fz ? 0.0001 : fieldScale(a.species);
      this.crowd.setTransform(e.h, fz ? fz.x : a.x, 0, fz ? fz.z : a.z, fz ? fz.heading : a.heading, sc);
      this.crowd.setMoving(e.h, fz ? 0 : a.moving ? 1 : 0);
    }
    // 쏜 동물이 그사이 다음 개체로 바뀌어(20초마다) 목록에서 빠졌어도, 맞을 때까지는 그 자리에 남김
    const fr = this.frozen;
    if (fr && !this.caught.has(fieldSlot(fr.fid))) {
      let e = this.handles.get(fr.fid);
      if (!e) { e = { h: this.crowd.add(fr.species), mark }; this.handles.set(fr.fid, e); }
      if (e.mark !== mark) {
        e.mark = mark;
        this.crowd.setTransform(e.h, fr.x, 0, fr.z, fr.heading, fieldScale(fr.species));
        this.crowd.setMoving(e.h, 0);
      }
    }
    for (const [fid, e] of this.handles) if (e.mark !== mark) { this.crowd.remove(e.h); this.handles.delete(fid); }
    // 기지에서도 보이게 (미리보기 동물 포함)
    this.updateSparkles();
    if (app.place !== 'range') {
      if (this.viewGun) this.viewGun.visible = false;
      // 사격이 끝나면 마우스를 다시 풀어 줌 (숨긴 커서·포인터 잠금). 나올 때 한 번만:
      // 매 프레임 풀면 기지·훈련에서 Tab 잠금이 바로 풀렸음 (플레이 피드백 2026-12-08 "커서 고정이 없음")
      if (this.wasAiming) {
        this.wasAiming = false;
        document.body.classList.remove('fps-aim');
        app.controls.releaseLock();
      }
      return;
    }
    this.wasAiming = true;
    // 조준 (던져 받기가 끝나면 한 번 자동 확대)
    if (this.autoPending && this.tossT >= 1) { this.autoPending = false; this.startAutoZoom(); }
    this.updateAutoZoom(dt);
    const look = app.controls.drainLook(_look);
    const sens = 1 / this.zoom;
    this.yaw = THREE.MathUtils.clamp(this.yaw - look.x * sens, -0.9, 0.9);
    this.pitch = THREE.MathUtils.clamp(this.pitch - look.y * sens, -0.75, 0.2);
    if (this.keys.has('KeyW')) this.setZoom(this.zoom * (1 + dt * 2.5));
    if (this.keys.has('KeyS')) this.setZoom(this.zoom / (1 + dt * 2.5));
    const cam = app.stage.camera;
    cam.position.set(0, EYE_Y, EYE_Z);
    _v.set(Math.sin(this.yaw) * Math.cos(this.pitch), Math.sin(this.pitch), Math.cos(this.yaw) * Math.cos(this.pitch));
    cam.lookAt(_v.add(cam.position));
    // lookAt은 바꾸기 전 행렬을 남김 → 이번 프레임 조준·화면 투영이 맞게 바로 갱신
    cam.updateMatrixWorld();
    let fov = BASE_FOV / this.zoom;
    if (this.introT < 1) {
      this.introT = Math.min(1, this.introT + dt / 0.5);
      const k = 1 - (1 - this.introT) ** 3;
      fov = 78 + (fov - 78) * k;
    }
    if (Math.abs(cam.fov - fov) > 0.01) { cam.fov = fov; cam.updateProjectionMatrix(); }
    this.updateViewGun(dt);
    const locked = app.controls.locked;
    // 탭·클릭은 늘 가운데(조준선)로 쏨
    for (const _tap of app.controls.drainTaps()) void this.fire();
    this.scope.dataset.tier = GUNS[app.state.gun]!.rarity;
    document.body.classList.toggle('fps-aim', this.tossT >= 0.85);
    this.scope.classList.toggle('on', this.tossT >= 0.85);
    // PC: 커서가 화면 가장자리에 가면 그쪽으로 천천히 돌아봄 (끌지 않아도)
    const c = this.cursor;
    if (c.has && !locked && !this.autoZoom && !this.autoPending) {
      const ex = c.x / innerWidth, ey = c.y / innerHeight;
      const edge = (v: number): number => (v < 0.06 ? -(0.06 - v) / 0.06 : v > 0.94 ? (v - 0.94) / 0.06 : 0);
      this.yaw = THREE.MathUtils.clamp(this.yaw - edge(ex) * dt * 0.9 / this.zoom, -0.9, 0.9);
      this.pitch = THREE.MathUtils.clamp(this.pitch - edge(ey) * dt * 0.6 / this.zoom, -0.75, 0.2);
    }
    // 커서 조준선 + 겨눈 동물 하이라이트 + 이름·거리 (멀면 빨간 "너무 멀어요")
    const ax = innerWidth / 2, ay = innerHeight / 2;
    this.reticle.style.transform = `translate(${ax}px, ${ay}px)`;
    this.updateWall(dt);
    const p = this.pick(ax, ay);
    const max = maxShotDistance(app.state.range);
    const fid = p ? p.a.fid : '';
    if (fid !== this.hoverFid) {
      const old = this.handles.get(this.hoverFid);
      if (old) this.crowd.setHighlight(old.h, 0);
      this.hoverFid = fid;
    }
    if (p) {
      const e = this.handles.get(p.a.fid);
      if (e) this.crowd.setHighlight(e.h, 0.28 + Math.sin(performance.now() * 0.012) * 0.12);
      const far = p.dist > max;
      setText(this.distEl, far ? `${t('range.tooFar')} · ${Math.round(p.dist)}m` : `${t(`animal.${p.a.species}`)} · ${Math.round(p.dist)}m`);
      this.distEl.classList.toggle('far', far);
      this.reticle.classList.toggle('far', far);
      this.reticle.classList.add('on');
    } else {
      setText(this.distEl, '');
      this.reticle.classList.remove('on', 'far');
    }
    this.distEl.style.left = `${ax}px`;
    this.distEl.style.top = `${ay + 30}px`;
    // 동물 머리 위 등급 (참고작: COMMON·UNCOMMON·RARE …). 지역이 10개라 다 띄우면 수십 개가 겹침 (2026-12-02):
    // 조준하는 거리 근처(앞뒤 15%)만, 화면에서 서로 너무 가까우면 앞의 것만
    const aimDist = p ? p.dist : this.pitch < -0.001 ? (EYE_Y - RANGE_Y) / Math.tan(-this.pitch) + EYE_Z : max;
    const band = Math.max(60, aimDist * 0.15);
    const gap = innerHeight * 0.05;
    let ti = 0;
    // 겨눈 동물 표를 먼저 (겹치면 나중 것이 빠짐: 겨눈 동물 표가 빠지고 옆 동물 표가 그 자리에 보이던 것, 플레이 피드백 2026-12-08)
    const aimed = p ? p.a : null;
    for (let i = aimed ? -1 : 0; i < this.field.length; i++) {
      const a = i < 0 ? aimed! : this.field[i]!;
      if (i >= 0 && a === aimed) continue;
      if (ti >= this.rarityTags.length) break;
      if (this.caught.has(fieldSlot(a.fid))) continue;
      if (a !== aimed && this.zoom > 1.5 && Math.abs(a.z - aimDist) > band) continue;
      const def = animalById(a.species);
      if (!def) continue;
      _v.set(a.x, RANGE_Y + 1.8 * fieldScale(a.species), a.z).project(cam);
      if (_v.z >= 1 || Math.abs(_v.x) > 1.1 || Math.abs(_v.y) > 1.1) continue;
      const sx = (_v.x * 0.5 + 0.5) * innerWidth, sy = (-_v.y * 0.5 + 0.5) * innerHeight;
      let near = false;
      for (let k = 0; k < ti; k++) if (Math.abs(this.tagXY[k * 2]! - sx) < gap * 2 && Math.abs(this.tagXY[k * 2 + 1]! - sy) < gap) { near = true; break; }
      if (near) continue;
      this.tagXY[ti * 2] = sx; this.tagXY[ti * 2 + 1] = sy;
      const tg = this.rarityTags[ti++]!;
      tg.classList.toggle('aimed', a === aimed);
      tg.hidden = false;
      // 종 등급 대신 실제 수입: 먼 지역 동물이 지역마다 x6이라 "흔함"이어도 앞의 "전설"보다 좋음.
      // 등급 글자를 보고 앞 동물만 잡는 착각이 생겨서 바꿈 (사용자 2026-12-03). 색도 수입 크기로 (1 → 흔함색 … 1억+ → 신화색)
      tg.textContent = `+${formatNum(def.income)}/s`;
      tg.style.color = RARITY_COLOR[RARITY_ORDER[Math.max(0, Math.min(RARITY_ORDER.length - 1, Math.round(Math.log10(Math.max(1, def.income)) / 1.6)))]!];
      tg.style.left = `${sx}px`;
      tg.style.top = `${sy}px`;
    }
    for (; ti < this.rarityTags.length; ti++) this.rarityTags[ti]!.hidden = true;
    // 최대 사거리 표시 위치
    _v.set(0, RANGE_Y + 2, max).project(cam);
    const vis = _v.z < 1 && Math.abs(_v.x) < 1 && Math.abs(_v.y) < 1;
    this.maxTag.hidden = !vis;
    if (vis) this.maxTag.style.left = `${(_v.x * 0.5 + 0.5) * innerWidth}px`, this.maxTag.style.top = `${(-_v.y * 0.5 + 0.5) * innerHeight}px`;
  }
}

