import { PROJECTILE_COLORS, TRAIL_COLORS } from './projectiles';
import { BulletTrail } from './BulletTrail';
import { FlightSparks } from './FlightSparks';
import { ImpactBurst } from './ImpactBurst';
import { TRACER_STYLE } from './ShotFx';
import { diceIcons } from '../ui/diceIcons';
import { sfx } from './Sfx';
/**
 * 공개 연출 (스펙 6.4, 참고작 흐름): 검은 띠 → 탄환 추적 + 행운 배율 → 주사위 굴림 → 등급 색 브릭 알 + 1/N + 크기
 * → 알이 브릭 조각으로 터지며 동물 등장 → 이름·등급·초당 수익 → 클릭해서 계속.
 * 결과는 이미 서버에 저장된 뒤 (연출 중 새로고침해도 울타리에 있음). 메시·재질은 처음 한 번 만들고 재사용.
 */
import * as THREE from 'three';

const _white = new THREE.Color('#ffffff');
const _toCam = new THREE.Vector3();
import { t } from '../i18n/i18n';
import { AnimalCrowd, ANIMAL_WORLD_SCALE, makeEgg, paintEgg, paletteOf, bodyScale, type AnimalHandle } from '../models/brickModel';
import type { ShootOk } from '../net/Api';
import { animalById, RARITY_ORDER, ZONES, type Rarity } from '../sim/content.ts';
import { slotIncome } from '../sim/econ.ts';
import type { FieldAnimal } from '../sim/hunt.ts';
import { formatNum, formatPct } from '../sim/format.ts';
import { el, setText } from '../ui/dom';
import { icon } from '../ui/icons';
import type { GameApp } from './GameApp';
import { RANGE_ANIMAL_SCALE } from './RangeScene';
import { RANGE_Y } from './layout';

export { RARITY_COLOR } from './rarity';
import { RARITY_COLOR } from './rarity';
const SHARDS = 36;
const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _s = new THREE.Vector3();
const _c = new THREE.Color();

const _mz = new THREE.Vector3();

/** 햇살 무늬 (가운데에서 퍼지는 흰 줄기 16개, 가장자리로 흐려짐) */
function raysTexture(): THREE.CanvasTexture {
  // 부드러운 빛줄기 10개 (넓고 흐린 쐐기, 가장자리 번짐) + 가운데 둥근 빛. 색은 재질 색(등급)으로
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const g = c.getContext('2d')!;
  g.translate(256, 256);
  g.filter = 'blur(10px)';
  for (let i = 0; i < 10; i++) {
    g.rotate((Math.PI * 2) / 10);
    const grd = g.createLinearGradient(0, 0, 0, -250);
    grd.addColorStop(0, 'rgba(255,255,255,.75)');
    grd.addColorStop(0.5, 'rgba(255,255,255,.25)');
    grd.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grd;
    g.beginPath(); g.moveTo(-6, 0); g.lineTo(-46, -250); g.lineTo(46, -250); g.lineTo(6, 0); g.closePath(); g.fill();
  }
  g.filter = 'blur(4px)';
  const glow = g.createRadialGradient(0, 0, 0, 0, 0, 150);
  glow.addColorStop(0, 'rgba(255,255,255,.85)'); glow.addColorStop(0.4, 'rgba(255,255,255,.3)'); glow.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = glow; g.beginPath(); g.arc(0, 0, 150, 0, Math.PI * 2); g.fill();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** 비행 카메라가 옆으로 빠질 수 있는 한계 (사격장 x): 가장자리 장식 FIELD_HALF_WIDTH-1 ~ 벽 +3보다 안쪽 */
const CAM_X_MAX = 12;

export class Reveal {
  private readonly app: GameApp;
  private readonly crowd: AnimalCrowd;
  private readonly ui: HTMLDivElement;
  private readonly luck: HTMLElement;
  private readonly luckText: HTMLElement;
  private readonly dice: HTMLElement;
  private readonly slash: HTMLElement;
  private readonly dieEls: HTMLElement[];
  private readonly odds: HTMLElement;
  private readonly size: HTMLElement;
  private readonly name: HTMLElement;
  private readonly income: HTMLElement;
  private readonly cont: HTMLElement;
  private readonly flash: HTMLElement;
  private readonly egg: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  private readonly shards: THREE.InstancedMesh;
  private readonly shardVel: THREE.Vector3[] = [];
  private readonly shardPos: THREE.Vector3[] = [];
  private readonly bullet: THREE.Mesh;
  /** 충격파 고리 6개 */
  private readonly rings: Array<{ m: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>; t: number }> = [];
  private ringTimer = 0;
  /** 총 등급 이펙트 (0 흔함 … 5 신화): 비행 불꽃·고리·맞는 순간 크기 */
  private readonly sparks: FlightSparks;
  /** 맞는 순간 3D 폭발 (빛 구·가시·브릭 조각, 등급별 크기) */
  private readonly hitFx: ImpactBurst;
  private tier = 0;
  private sparkAcc = 0;
  private readonly tierColor = new THREE.Color();
  private ringHue = 0;
  private shakeT = 0;
  private readonly radial: HTMLElement;
  /** 진짜 총알 모델 + 비행운·소용돌이 */
  private readonly shot = new BulletTrail();
  /** 주사위 동안 멈춘 총알 자리 */
  private holdAt: { at: THREE.Vector3; dir: THREE.Vector3 } | null = null;
  private shardT = -1;
  private eggShake = 0;
  private eggTarget = 1;
  private handle: AnimalHandle | null = null;
  private spin = 0;
  private readonly at = new THREE.Vector3();
  private animalScale = 1;
  private cam: { from: THREE.Vector3; to: THREE.Vector3; look: THREE.Vector3; t: number; dur: number } | null = null;
  private clickResolve: (() => void) | null = null;
  private flight: { from: THREE.Vector3; to: THREE.Vector3; dir: THREE.Vector3; t: number; dur: number; dist: number; zone: number; luck: number; maxLuck: number } | null = null;
  private readonly zoneTag: HTMLElement;
  private readonly dieMul: HTMLElement[];
  private readonly speed: HTMLElement;
  private readonly rays: THREE.Sprite;

  constructor(app: GameApp) {
    this.app = app;
    this.crowd = new AnimalCrowd(app.kit);
    app.stage.scene.add(this.crowd.root);
    // DOM
    this.ui = el('div', 'rv');
    this.ui.hidden = true;
    this.luck = el('div', 'rv-luck outline');
    this.luckText = el('span');
    this.luck.append(icon('star'), this.luckText, icon('star'));
    this.dice = el('div', 'rv-dice');
    // 참고작: 총마다 주사위 수·색이 다름 (첫 권총 흰 1개 → 좋은 총일수록 금이 늘어남, 최대 5개). 멈추면 각 주사위 위에 배율(xN)
    this.dieEls = [0, 1, 2, 3, 4].map(() => el('div', 'die y'));
    this.dieMul = [];
    for (const d of this.dieEls) {
      d.append(el('img', 'die-img'));
      const m = el('b', 'die-mul outline');
      d.append(m);
      this.dieMul.push(m);
      this.dice.append(d);
    }
    this.slash = el('div', 'rv-slash');
    // 주사위 동안 옆으로 지나가는 바람 속도선 (CSS, 24줄)
    this.speed = el('div', 'rv-speed');
    for (let i = 0; i < 24; i++) {
      const ln = el('i');
      ln.style.top = `${Math.random() * 100}%`;
      ln.style.width = `${20 + Math.random() * 40}vw`;
      ln.style.animationDuration = `${0.35 + Math.random() * 0.4}s`;
      ln.style.animationDelay = `${-Math.random()}s`;
      ln.style.opacity = String(0.4 + Math.random() * 0.6);
      this.speed.append(ln);
    }
    this.odds = el('div', 'rv-odds outline');
    this.size = el('div', 'rv-size outline');
    this.name = el('div', 'rv-name outline');
    this.income = el('div', 'rv-income outline');
    this.cont = el('div', 'rv-cont', t('reveal.continue'));
    this.flash = el('div', 'rv-flash');
    this.zoneTag = el('div', 'rv-zone outline');
    this.ui.append(el('div', 'rv-bar top'), el('div', 'rv-bar bot'), this.speed, this.flash, this.luck, this.zoneTag, this.dice, this.slash, this.odds, this.size, this.name, this.income, this.cont);
    app.ui.append(this.ui);
    this.ui.addEventListener('pointerup', () => this.clickResolve?.());
    // 알: 층층이 쌓은 브릭 알 (tools/eggDesign.ts), 재질 색 = 등급 색
    this.egg = makeEgg(app.kit);
    this.egg.visible = false;
    app.stage.scene.add(this.egg);
    // 알 뒤 햇살 (캔버스 한 장, 카메라를 봄)
    this.rays = new THREE.Sprite(new THREE.SpriteMaterial({ map: raysTexture(), transparent: true, depthWrite: false, opacity: 0.7, blending: THREE.AdditiveBlending }));
    this.rays.visible = false;
    this.rays.renderOrder = -1;
    app.stage.scene.add(this.rays);
    const kitB = app.kit['brick-2x2'];
    this.shards = new THREE.InstancedMesh(kitB.geometry, kitB.material, SHARDS);
    for (let i = 0; i < SHARDS; i++) { this.shardVel.push(new THREE.Vector3()); this.shardPos.push(new THREE.Vector3()); }
    this.shards.visible = false;
    this.shards.frustumCulled = false;
    app.stage.scene.add(this.shards);
    this.bullet = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 1.2, 6), new THREE.MeshBasicMaterial({ color: '#fff6c2' }));
    this.bullet.visible = false;
    app.stage.scene.add(this.bullet);
    const rg = new THREE.RingGeometry(0.5, 0.62, 40);
    for (let i = 0; i < 6; i++) {
      const m = new THREE.Mesh(rg, new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }));
      m.visible = false;
      app.stage.scene.add(m);
      this.rings.push({ m, t: 1 });
    }
    app.stage.scene.add(this.shot.group);
    this.sparks = new FlightSparks(app.stage.scene);
    this.hitFx = new ImpactBurst(app.stage.scene);
    // 비행 중 화면 가장자리에서 가운데로 모이는 속도선 (CSS)
    this.radial = el('div', 'rv-radial');
    this.ui.append(this.radial);
    app.stage.onFrame((dt) => this.frame(dt));
  }

  /** 주사위 그림 (3D로 구운 금·흰 주사위) */
  private setDie(d: HTMLElement, n: number): void {
    const icons = diceIcons();
    const img = d.querySelector('img') as HTMLImageElement;
    const src = (d.classList.contains('w') ? icons.white : icons.gold)[Math.min(6, Math.max(1, n))]!;
    if (img.src !== src) img.src = src;
  }

  private show(e: HTMLElement, on: boolean): void {
    e.classList.toggle('on', on);
  }

  async play(r: ShootOk, hit: FieldAnimal, from: THREE.Vector3, onHit?: () => void, setField?: (mode: 'none' | 'target' | 'all') => void): Promise<void> {
    const app = this.app;
    const a = animalById(r.slot.animal)!;
    const rarityColor = RARITY_COLOR[a.rarity];
    this.ui.hidden = false;
    this.ui.style.pointerEvents = 'auto';
    for (const e of [this.luck, this.dice, this.slash, this.odds, this.size, this.name, this.income, this.cont]) this.show(e, false);
    void this.ui.offsetWidth;
    this.ui.classList.add('on');
    const sizeScale = bodyScale(r.slot.animal, r.slot.size);
    this.at.set(hit.x, RANGE_Y, hit.z);
    const look = new THREE.Vector3(hit.x, RANGE_Y + 1.1, hit.z);
    const dir = look.clone().sub(from).normalize();
    const side = new THREE.Vector3(dir.z, 0, -dir.x).normalize();
    // 0) 쏘는 순간 (참고작 영상): 옆에서 본 캐릭터가 쏘고 총구에서 하얀 섬광
    // 사격장에선 1인칭이라 캐릭터를 숨겨 둠 → 이 장면 동안만 보임
    app.avatar.root.visible = true;
    app.pos.set(0, 0, from.z - 0.9);
    app.yaw = Math.atan2(dir.x, dir.z);
    const body = new THREE.Vector3(0, 0.8, from.z - 0.9);
    // 옆에서 정면으로 (캐릭터 가슴~총구 사이를 봄: 좁은 화면에서도 캐릭터가 안 잘리게)
    this.cam = { from: body.clone().addScaledVector(side, 3.0).addScaledVector(dir, 0.2).setY(1.0), to: body.clone().addScaledVector(side, 2.7).addScaledVector(dir, 0.45).setY(0.95), look: body.clone().addScaledVector(dir, 0.45), t: 0, dur: 0.9 };
    this.bullet.visible = false;
    // 장면이 바뀌자마자 쏨 (사용자 2026-12-03: 쏘고 0.2초 뒤에 나가는 것처럼 보였음) (총구 불꽃 + 반동). 화면 전체를 하얗게 덮지 않음 (캐릭터가 가려졌음)
    await wait(60);
    app.avatar.getMuzzle(_mz);
    // 총 등급: 좋을수록 총구 불꽃·흔들림이 큼 (사용자 2026-12-03 "좋은 총일수록 우와")
    this.tier = Math.max(0, RARITY_ORDER.indexOf(app.fx.tier as Rarity));
    app.fx.fire(_mz, _mz.clone().addScaledVector(dir, 5), { flashSize: 1.4 * (1 + this.tier * 0.3) });
    app.kick = 1;
    app.director.kick(0.6);
    await wait(550);
    app.avatar.root.visible = false;
    // 멈춘 총알·주사위 동안은 사냥터 동물을 숨김 (날아갈 때 다시)
    setField?.('none');
    // 1) 탄환이 몇 m 나간 자리에서 멈추고, 카메라가 탄환 옆으로 → 바람 소용돌이 속에 주사위 (행운 x1에서 시작)
    const outAt = _mz.clone().addScaledVector(dir, 7);
    this.cam = null;
    // 날아가는 총알도 총 등급 모양 (색·굵기)
    const bst = TRACER_STYLE[app.fx.tier] ?? TRACER_STYLE.common!;
    (this.bullet.material as THREE.MeshBasicMaterial).color.set(bst.color);
    this.bullet.scale.set(bst.width, 1 + bst.width * 0.3, bst.width);
    this.cam = null;
    this.bullet.visible = false;
    this.shot.setModel(app.fx.gunId);
    this.holdAt = { at: outAt.clone(), dir: dir.clone() };
    this.bullet.position.copy(outAt);
    this.bullet.lookAt(look);
    this.bullet.rotateX(Math.PI / 2);
    const camB = app.stage.camera;
    camB.position.copy(outAt).addScaledVector(side, 2.4).addScaledVector(dir, 0.6).setY(outAt.y + 0.45);
    camB.lookAt(outAt.clone().addScaledVector(dir, 0.3));
    if (camB.fov !== 50) { camB.fov = 50; camB.updateProjectionMatrix(); }
    setText(this.luckText, t('reveal.luck', { n: 1 }));
    this.show(this.luck, true);
    this.show(this.dice, true);
    this.show(this.slash, true);
    this.show(this.speed, true);
    const dice = r.dice ?? [r.luck];
    const kinds = r.kinds ?? 'ggw'.slice(0, dice.length);
    for (const m of this.dieMul) m.classList.remove('on');
    this.dieEls.forEach((d, i) => {
      const on = i < dice.length;
      d.hidden = !on;
      d.classList.toggle('w', kinds[i] === 'w');
      d.classList.toggle('y', kinds[i] !== 'w');
      d.classList.toggle('roll', on);
    });
    this.dice.dataset.n = String(dice.length);
    const spinT = window.setInterval(() => { for (const d of this.dieEls) if (d.classList.contains('roll')) this.setDie(d, 1 + Math.floor(Math.random() * 6)); }, 70);
    await wait(650);
    // 하나씩 멈추며 배율을 곱해 감: 행운 x1 → x3 → x6 → x12
    let acc = 1;
    for (let i = 0; i < dice.length; i++) {
      const v = dice[i]!;
      const d = this.dieEls[i]!;
      d.classList.remove('roll');
      this.setDie(d, Math.min(6, Math.max(1, v)));
      // 1이 나와도 x1을 띄움 (사용자 2026-12-03)
      acc *= v;
      setText(this.dieMul[i]!, `x${v}`);
      this.dieMul[i]!.classList.add('on');
      setText(this.luckText, t('reveal.luck', { n: acc }));
      this.luck.classList.remove('tick'); void this.luck.offsetWidth; this.luck.classList.add('tick');
      sfx.play('dice', { rate: 1 + i * 0.08 });
      await wait(330);
    }
    clearInterval(spinT);
    // LUCKY SNIPE: 주사위 뒤 행운 x25가 쾅 (참고작 확정 행운)
    if (r.lucky) {
      setText(this.luckText, t('reveal.luck', { n: r.luck }));
      this.luck.classList.add('lucky');
      app.hud.notify({ top: true, icon: 'star', title: 'LUCKY SNIPE!', body: t('lucky.hit'), ms: 2400 });
      sfx.play('lucky');
      await wait(700);
    }
    setText(this.luckText, t('reveal.luck', { n: r.luck }));
    await wait(350);
    this.luck.classList.remove('lucky');
    this.show(this.dice, false);
    this.show(this.slash, false);
    this.show(this.speed, false);
    // 2) 탄환 비행: 멈췄던 자리에서 다시 출발, 카메라가 뒤에 붙어 날아감. 지역 경계마다 지역 이름이 바뀜
    const flightMs = Math.min(2100, 800 + r.distance * 0.9);
    this.flight = { from: outAt, to: look.clone(), dir, t: 0, dur: flightMs / 1000, dist: r.distance, zone: -1, luck: 1, maxLuck: r.luck };
    this.cam = null;
    this.bullet.visible = true;
    const tstyle = TRACER_STYLE[app.fx.tier] ?? TRACER_STYLE.common!;
    // 도감 보상 꼬리를 쓰면 그 색, 아니면 총 색
    const tr = app.state.trail ?? 0;
    const tc = new THREE.Color(tr > 0 ? TRAIL_COLORS[tr]! : PROJECTILE_COLORS[app.fx.gunId]?.trail ?? tstyle.color);
    this.bullet.visible = false;
    this.holdAt = null;
    this.shot.start(outAt, tc, tstyle.width);
    // 날아가는 동안: 맞을 동물만 멈춘 채 보이고 나머지는 숨김 (사용자 2026-12-03). 맞은 뒤 다 켬
    setField?.('target');
    for (const r0 of this.rings) r0.m.material.color.copy(tc);
    this.tierColor.copy(tc);
    this.sparkAcc = 0;
    this.sparks.setSize(0.16 + this.tier * 0.05);
    this.ringTimer = 0;
    // 희귀 이상: 속도선이 총 색으로 물듦
    this.radial.style.setProperty('--rv-tint', this.tier >= 2 ? `#${tc.getHexString()}` : '#ffffff');
    this.radial.classList.add('on');
    sfx.play('whoosh', { dur: flightMs / 1000 + 0.2, rate: Math.min(1.4, Math.max(0.8, 2.5 / (flightMs / 1000 + 0.2))) });
    await wait(flightMs + 60);
    this.flight = null;
    this.bullet.visible = false;
    this.shot.hide();
    this.radial.classList.remove('on');
    // 맞기 직전 아주 잠깐 멈춤 (히트스톱) → 쾅
    this.flash.classList.add('on');
    await wait(110);
    this.flash.classList.remove('on');
    sfx.play('hit');
    this.shakeT = 0.35 * (1 + this.tier * 0.25);
    this.spawnRing(look, _toCam.subVectors(this.app.stage.camera.position, look).normalize(), 6 * (1 + this.tier * 0.15));
    // 맞는 순간 3D 폭발: 총 등급이 높을수록 크고 많게 (신화 무지개)
    this.hitFx.play(look, this.tier, this.tierColor, 1);
    this.show(this.zoneTag, false);
    setText(this.luckText, t('reveal.luck', { n: r.luck }));
    // 맞음: 폭발이 동물 위에서 잠깐 보인 뒤 동물이 브릭 조각으로 터지며 사라짐 (사용자 2026-12-03: 맞는 게 안 보임)
    await wait(260);
    onHit?.();
    setField?.('all');
    this.app.fx.fire(look, look, { shardColor: '#ffffff', flashSize: 2 });
    this.flash.classList.add('on');
    requestAnimationFrame(() => this.flash.classList.remove('on'));
    // 맞춘 자리 옆에서 봄 (사용자 2026-12-04 "화면 가운데가 아니고 그 맞춘 자리에 떠야지"):
    // 알을 화면 가운데에 크게 잡지 않고, 비스듬히 물러난 자리에서 주변 들판·동물과 함께 보이게. 옆은 협곡 가운데(x = 0) 쪽
    const eggH = 0.86 * RANGE_ANIMAL_SCALE * sizeScale * ANIMAL_WORLD_SCALE * 0.75;
    const flat = new THREE.Vector3(dir.x, 0, dir.z).normalize();
    const sideB = new THREE.Vector3(-flat.z, 0, flat.x);
    if (sideB.x * this.at.x > 0) sideB.negate();
    const back = Math.max(3.2, eggH * 2.9);
    const stop = this.at.clone().addScaledVector(flat, -back).addScaledVector(sideB, back * 0.4).setY(this.at.y + eggH * 1.0);
    // 보는 점을 알보다 앞·옆으로 비켜서 알이 화면 한쪽(아래 1/3)에 있고 뒤 풍경이 보이게
    const eggLook = new THREE.Vector3(this.at.x, this.at.y + eggH * 0.6, this.at.z).addScaledVector(flat, back * 0.3).addScaledVector(sideB, back * 0.08);
    this.cam = { from: this.app.stage.camera.position.clone(), to: stop, look: eggLook, t: 0, dur: 0.35 };
    await wait(380);
    // 3) 알 + 1/N + 크기
    this.animalScale = RANGE_ANIMAL_SCALE * sizeScale;
    // 알 높이 ≈ 동물 키의 1.2배 (키트 단위 알 높이 0.86)
    const eggScale = this.animalScale * ANIMAL_WORLD_SCALE * 0.75;
    // 참고작: 알이 잡은 동물 색 (몸 색 + 무늬 띠). 테두리처럼 등급 빛은 뒤 햇살 색으로
    const [mainC, accentC] = paletteOf(r.slot.animal, app.kit);
    paintEgg(this.egg, mainC, accentC);
    this.egg.material.color.set('#ffffff');
    this.rays.material.color.set(rarityColor);
    this.rays.scale.setScalar(eggScale * 2.6);
    this.rays.position.copy(this.at).setY(this.at.y + eggScale * 0.45);
    this.rays.visible = true;
    // 큰 크기는 보통 크기 알로 시작해 흔들리다 단계마다 커짐 (참고작, 사용자 2026-12-03)
    const steps = (['big', 'huge', 'colossal'] as const).slice(0, ['normal', 'big', 'huge', 'colossal'].indexOf(r.slot.size));
    const eggAt = (sz: 'normal' | 'big' | 'huge' | 'colossal'): number => (eggScale * bodyScale(r.slot.animal, sz)) / sizeScale;
    this.eggTarget = eggAt('normal');
    this.egg.scale.setScalar(this.eggTarget);
    this.rays.scale.setScalar(this.eggTarget * 2.6);
    this.egg.position.copy(this.at);
    this.egg.rotation.set(0, 0, 0);
    this.egg.visible = true;
    this.eggShake = 0;
    this.show(this.luck, false);
    this.show(this.odds, true);
    this.odds.style.color = rarityColor;
    const big = r.oneIn >= 1000;
    const countMs = big ? 1600 : 800;
    const t0 = performance.now();
    while (performance.now() - t0 < countMs) {
      const k = (performance.now() - t0) / countMs;
      setText(this.odds, t('reveal.oneIn', { n: formatPct(Math.max(1, r.oneIn * k * k)) }));
      this.eggShake = k;
      await wait(30);
    }
    setText(this.odds, t('reveal.oneIn', { n: formatPct(r.oneIn) }));
    if (big) app.cam.shake(0.3);
    await wait(steps.length ? 250 : 500);
    // 크기 단계: 점점 세게 흔들림 → 쾅 하고 커짐 (큰 → 거대 → 초거대)
    for (let si = 0; si < steps.length; si++) {
      const sz = steps[si]!;
      const s0 = performance.now(), ms = 700 + si * 150;
      while (performance.now() - s0 < ms) {
        this.eggShake = 1 + ((performance.now() - s0) / ms) * (1.5 + si * 0.5);
        await wait(30);
      }
      this.eggShake = 0.3;
      this.eggTarget = eggAt(sz);
      this.egg.scale.setScalar(this.eggTarget * 1.18);
      this.rays.scale.setScalar(this.eggTarget * 2.6);
      this.flash.classList.add('on');
      requestAnimationFrame(() => this.flash.classList.remove('on'));
      sfx.play('egg');
      app.cam.shake(0.15 + si * 0.1);
      setText(this.size, t(`size.${sz}`));
      this.size.classList.remove('on'); void this.size.offsetWidth; this.show(this.size, true);
      await wait(si === steps.length - 1 ? 650 : 350);
    }
    // 4) 터짐 + 등장
    this.flash.classList.add('on');
    requestAnimationFrame(() => this.flash.classList.remove('on'));
    this.egg.visible = false;
    for (let i = 0; i < SHARDS; i++) {
      this.shardPos[i]!.set(this.at.x, this.at.y + eggScale * 0.45, this.at.z);
      this.shardVel[i]!.set((Math.random() - 0.5) * 10, 4 + Math.random() * 7, (Math.random() - 0.5) * 10).multiplyScalar(this.animalScale * 0.45);
      this.shards.setColorAt(i, _c.set(i % 2 ? rarityColor : '#ffffff'));
    }
    if (this.shards.instanceColor) this.shards.instanceColor.needsUpdate = true;
    this.shards.visible = true;
    this.shardT = 0;
    this.handle = this.crowd.add(r.slot.animal, r.slot.mutation);
    this.spin = Math.PI;
    this.crowd.setTransform(this.handle, this.at.x, this.at.y, this.at.z, this.spin, this.animalScale);
    this.show(this.odds, false);
    this.show(this.size, false);
    // 5) 이름·등급·수익
    const mut = r.slot.mutation !== 'none' ? `${t(`mut.${r.slot.mutation}`)} ` : '';
    // 참고작: 이름이 한 글자씩 찍히고 아래 등급, 색종이가 흩날림
    const full = `${mut}${t(`animal.${a.id}`)}`;
    const nameSpan = el('span', '', '');
    const rar = el('span', 'rv-rarity', t(`rarity.${a.rarity}`));
    rar.style.color = rarityColor;
    rar.style.visibility = 'hidden';
    this.name.replaceChildren(nameSpan, rar);
    this.show(this.name, true);
    this.confetti();
    for (let i = 1; i <= full.length; i++) { nameSpan.textContent = full.slice(0, i); await wait(55); }
    rar.style.visibility = '';
    setText(this.income, t('reveal.income', { n: formatNum(slotIncome(r.slot, app.state.fenceTier)) }));
    this.show(this.income, true);
    if (r.slot.size !== 'normal') { setText(this.size, t(`size.${r.slot.size}`)); this.show(this.size, true); }
    await wait(600);
    this.show(this.cont, true);
    await new Promise<void>((res) => { this.clickResolve = res; });
    this.clickResolve = null;
    this.end();
  }

  /** 색종이 (DOM 40장, 끝나면 지움) */
  private confetti(): void {
    const box = el('div', 'rv-confetti');
    const colors = ['#ff4d6d', '#ffd34d', '#4fb3ff', '#7ef06a', '#b98cff', '#ffffff'];
    for (let i = 0; i < 40; i++) {
      const c = el('i');
      c.style.left = `${Math.random() * 100}%`;
      c.style.background = colors[i % colors.length]!;
      c.style.animationDelay = `${Math.random() * 0.6}s`;
      c.style.animationDuration = `${1.8 + Math.random() * 1.4}s`;
      c.style.setProperty('--dx', `${(Math.random() - 0.5) * 30}vw`);
      box.append(c);
    }
    this.ui.append(box);
    window.setTimeout(() => box.remove(), 3800);
  }

  private end(): void {
    this.rays.visible = false;
    this.shot.hide();
    this.holdAt = null;
    if (this.handle) { this.crowd.remove(this.handle); this.handle = null; }
    this.shards.visible = false;
    this.egg.visible = false;
    this.shardT = -1;
    this.cam = null;
    this.ui.classList.remove('on');
    this.ui.style.pointerEvents = 'none';
    this.ui.hidden = true;
  }

  /** 탄환 비행 한 프레임: 탄환 위치, 뒤따르는 카메라, 행운 숫자, 지역 이름 */
  private updateFlight(dt: number): void {
    const f = this.flight!;
    const cam = this.app.stage.camera;
    f.t = Math.min(f.dur, f.t + dt);
    const k = f.t / f.dur;
    // 처음엔 빠르게 나가고 끝에서 살짝 느려짐 (슬로모)
    // 끝에서 크게 느려짐 (슬로모): 맞기 직전 동물과 총알이 함께 보이게
    const e = 1 - (1 - k) ** 3;
    this.bullet.position.lerpVectors(f.from, f.to, e);
    this.bullet.lookAt(f.to);
    this.bullet.rotateX(Math.PI / 2);
    // 옆에서 나란히 따라감 (사용자 2026-12-03: 뒤에서 보면 꼬리가 카메라에 잘림 → 총알 옆모습 + 꼬리가 화면을 가로지르게)
    let sx = f.dir.z, sz = -f.dir.x;
    const sl = Math.hypot(sx, sz) || 1;
    // 옆은 늘 협곡 가운데 쪽 (사용자 2026-12-03 "총알이 벽에 가림": 벽 쪽으로 빠지면 벽·장식 뒤에서 찍힘). 사격장 x = 0이 가운데
    if (((f.from.x + f.to.x) / 2) * sx > 0) { sx = -sx; sz = -sz; }
    // 끝에서는 뒤·옆으로 물러나 맞는 동물 전체가 보이게 (카메라가 동물 몸속에 들어가지 않게)
    const pull = THREE.MathUtils.smoothstep(k, 0.5, 0.85);
    cam.position.copy(this.bullet.position).addScaledVector(f.dir, -0.5 - pull * 4);
    cam.position.x += (sx / sl) * (2.4 + pull * 5);
    cam.position.z += (sz / sl) * (2.4 + pull * 5);
    cam.position.y += 0.3 + pull * 1.2;
    // 벽(±19)·가장자리 장식(±15~17) 안쪽에 머묾
    cam.position.x = THREE.MathUtils.clamp(cam.position.x, -CAM_X_MAX, CAM_X_MAX);
    cam.lookAt(this.bullet.position.x - f.dir.x * 0.4, this.bullet.position.y - f.dir.y * 0.4, this.bullet.position.z - f.dir.z * 0.4);
    // 속도감: 출발 때 넓게(FOV 84) 잡았다가 좁아지고, 화면이 살짝 기울며 흔들림
    cam.rotateZ(Math.sin(f.t * 5) * 0.05);
    const fov = 62 + 22 * (1 - k) ** 2;
    if (Math.abs(cam.fov - fov) > 0.05) { cam.fov = fov; cam.updateProjectionMatrix(); }
    // 총알 모델 + 비행운·소용돌이 (카메라를 보는 띠)
    this.shot.update(dt, this.bullet.position, f.dir, cam.position);
    // 충격파 고리: 0.12초마다 하나
    this.ringTimer -= dt;
    if (this.ringTimer <= 0) {
      // 좋은 총일수록 고리가 자주·크게, 신화는 고리마다 무지개 색
      this.ringTimer = 0.16 - this.tier * 0.02;
      if (this.tier >= 5) { this.ringHue = (this.ringHue + 0.13) % 1; for (const r0 of this.rings) if (r0.t >= 1) r0.m.material.color.setHSL(this.ringHue, 1, 0.6); }
      // 카메라가 옆이라 고리는 카메라를 보게 (진행 방향을 보면 옆에서 세로 줄로 잘려 보임)
      _toCam.subVectors(cam.position, this.bullet.position).normalize();
      this.spawnRing(this.bullet.position, _toCam, 0.45 * (1 + this.tier * 0.22));
    }
    // 불꽃 알갱이: 흔한 총도 조금, 등급마다 늘어남
    const rate = [14, 30, 50, 90, 140, 220][this.tier] ?? 0;
    this.sparkAcc += rate * dt;
    const n = Math.floor(this.sparkAcc);
    if (n > 0) {
      this.sparkAcc -= n;
      const tc = this.tierColor, mythic = this.tier >= 5;
      this.sparks.emit(this.bullet.position, f.dir, n, 1 + this.tier * 0.5, (c) => {
        if (mythic) c.setHSL(Math.random(), 1, 0.65);
        else c.copy(tc).lerp(_white, Math.random() * 0.5);
      });
    }
    // 행운은 주사위에서 정해져 비행 중엔 그대로 (참고작). 거리는 지역 이름만 바꿈
    const traveled = f.dist * e;
    const zi = ZONES.findIndex((z) => traveled >= z.distFrom && traveled < z.distTo);
    if (zi >= 0 && zi !== f.zone) {
      f.zone = zi;
      setText(this.zoneTag, t(`zone.${ZONES[zi]!.key}`));
      this.zoneTag.classList.remove('on'); void this.zoneTag.offsetWidth; this.zoneTag.classList.add('on');
    }
  }

  private spawnRing(at: THREE.Vector3, dir: THREE.Vector3, size: number): void {
    const r = this.rings.find((x) => x.t >= 1) ?? this.rings[0]!;
    r.t = 0;
    r.m.position.copy(at);
    r.m.lookAt(at.x + dir.x, at.y + dir.y, at.z + dir.z);
    r.m.userData.size = size;
    r.m.visible = true;
  }

  private frame(dt: number): void {
    this.sparks.update(dt);
    this.hitFx.update(dt);
    if (this.app.place !== 'reveal') return;
    const cam = this.app.stage.camera;
    if (this.flight) this.updateFlight(dt);
    if (this.holdAt) this.shot.hold(this.holdAt.at, this.holdAt.dir, dt);
    for (const r of this.rings) {
      if (r.t >= 1) continue;
      r.t = Math.min(1, r.t + dt / 0.45);
      const sz = (r.m.userData.size as number) ?? 1;
      r.m.scale.setScalar(sz * (0.6 + r.t * 2.4));
      r.m.material.opacity = (1 - r.t) * 0.6;
      if (r.t >= 1) r.m.visible = false;
    }
    if (this.cam) {
      const c = this.cam;
      c.t = Math.min(c.dur, c.t + dt);
      const k = c.t / c.dur;
      const e = 1 - (1 - k) ** 3;
      cam.position.lerpVectors(c.from, c.to, e);
      if (this.bullet.visible) {
        this.bullet.position.lerpVectors(c.from, c.look, Math.min(1, e * 1.08 + 0.05));
        this.bullet.lookAt(c.look);
        this.bullet.rotateX(Math.PI / 2);
      }
      cam.lookAt(c.look);
      if (this.shakeT > 0) {
        this.shakeT = Math.max(0, this.shakeT - dt);
        const a = this.shakeT * 0.6;
        cam.position.x += (Math.random() - 0.5) * a;
        cam.position.y += (Math.random() - 0.5) * a;
      }
      if (cam.fov !== 50) { cam.fov = 50; cam.updateProjectionMatrix(); }
    }
    if (this.rays.visible) this.rays.material.rotation += dt * 0.6;
    if (this.egg.visible) {
      const sc = this.egg.scale.x;
      if (Math.abs(sc - this.eggTarget) > 1e-4) this.egg.scale.setScalar(sc + (this.eggTarget - sc) * Math.min(1, dt * 10));
    }
    if (this.egg.visible && this.eggShake > 0) {
      // 점점 세게 흔들림 (좌우로 기울고 살짝 뜀)
      const k = this.eggShake, tt = performance.now() * 0.001;
      this.egg.rotation.z = Math.sin(tt * (14 + k * 26)) * 0.2 * k;
      this.egg.position.set(this.at.x, this.at.y + Math.abs(Math.sin(tt * 12)) * 0.15 * k * this.animalScale, this.at.z);
    }
    if (this.shardT >= 0) {
      this.shardT += dt;
      for (let i = 0; i < SHARDS; i++) {
        const v = this.shardVel[i]!, p = this.shardPos[i]!;
        v.y -= 18 * dt * this.animalScale * 0.4;
        p.addScaledVector(v, dt);
        _q.setFromEuler(_e.set(this.shardT * (3 + (i % 5)), i, this.shardT * 2));
        this.shards.setMatrixAt(i, _m.compose(p, _q, _s.setScalar(Math.max(0, 1 - this.shardT / 1.2) * this.animalScale * 1.6)));
      }
      this.shards.instanceMatrix.needsUpdate = true;
      if (this.shardT > 1.3) { this.shards.visible = false; this.shardT = -1; }
    }
    if (this.handle) {
      this.spin += dt * 0.8;
      this.crowd.setTransform(this.handle, this.at.x, this.at.y, this.at.z, this.spin, this.animalScale);
    }
  }
}
