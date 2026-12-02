/**
 * 공개 연출 (스펙 6.4, 참고작 흐름): 검은 띠 → 탄환 추적 + 행운 배율 → 주사위 굴림 → 등급 색 브릭 알 + 1/N + 크기
 * → 알이 브릭 조각으로 터지며 동물 등장 → 이름·등급·초당 수익 → 클릭해서 계속.
 * 결과는 이미 서버에 저장된 뒤 (연출 중 새로고침해도 울타리에 있음). 메시·재질은 처음 한 번 만들고 재사용.
 */
import * as THREE from 'three';
import { t } from '../i18n/i18n';
import { AnimalCrowd, ANIMAL_WORLD_SCALE, makeEgg, SIZE_SCALE, speciesScale, type AnimalHandle } from '../models/brickModel';
import type { ShootOk } from '../net/Api';
import { animalById, ZONES } from '../sim/content.ts';
import { slotIncome } from '../sim/econ.ts';
import type { FieldAnimal } from '../sim/hunt.ts';
import { formatNum } from '../sim/format.ts';
import { el, setText } from '../ui/dom';
import { icon } from '../ui/icons';
import type { GameApp } from './GameApp';
import { RANGE_ANIMAL_SCALE } from './RangeScene';
import { RANGE_Y } from './layout';

export { RARITY_COLOR } from './rarity';
import { RARITY_COLOR } from './rarity';
const PIPS: Record<number, number[]> = { 1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] };
const SHARDS = 36;
const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _s = new THREE.Vector3();
const _c = new THREE.Color();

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
  private shardT = -1;
  private eggShake = 0;
  private handle: AnimalHandle | null = null;
  private spin = 0;
  private readonly at = new THREE.Vector3();
  private animalScale = 1;
  private cam: { from: THREE.Vector3; to: THREE.Vector3; look: THREE.Vector3; t: number; dur: number } | null = null;
  private clickResolve: (() => void) | null = null;
  private flight: { from: THREE.Vector3; to: THREE.Vector3; dir: THREE.Vector3; t: number; dur: number; dist: number; zone: number; luck: number; maxLuck: number } | null = null;
  private readonly zoneTag: HTMLElement;
  private readonly dieMul: HTMLElement[];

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
    // 참고작: 금 주사위 둘 + 흰 주사위 하나. 멈추면 각 주사위 위에 배율(xN)이 튀어나오고 위 행운 숫자에 곱해짐
    this.dieEls = [el('div', 'die y'), el('div', 'die y'), el('div', 'die w')];
    this.dieMul = [];
    for (const d of this.dieEls) {
      for (let i = 0; i < 9; i++) d.append(el('i'));
      const m = el('b', 'die-mul outline');
      d.append(m);
      this.dieMul.push(m);
      this.dice.append(d);
    }
    this.slash = el('div', 'rv-slash');
    this.odds = el('div', 'rv-odds outline');
    this.size = el('div', 'rv-size outline');
    this.name = el('div', 'rv-name outline');
    this.income = el('div', 'rv-income outline');
    this.cont = el('div', 'rv-cont', t('reveal.continue'));
    this.flash = el('div', 'rv-flash');
    this.zoneTag = el('div', 'rv-zone outline');
    this.ui.append(el('div', 'rv-bar top'), el('div', 'rv-bar bot'), this.flash, this.luck, this.zoneTag, this.dice, this.slash, this.odds, this.size, this.name, this.income, this.cont);
    app.ui.append(this.ui);
    this.ui.addEventListener('pointerup', () => this.clickResolve?.());
    // 알: 층층이 쌓은 브릭 알 (tools/eggDesign.ts), 재질 색 = 등급 색
    this.egg = makeEgg(app.kit);
    this.egg.visible = false;
    app.stage.scene.add(this.egg);
    const kitB = app.kit['brick-2x2'];
    this.shards = new THREE.InstancedMesh(kitB.geometry, kitB.material, SHARDS);
    for (let i = 0; i < SHARDS; i++) { this.shardVel.push(new THREE.Vector3()); this.shardPos.push(new THREE.Vector3()); }
    this.shards.visible = false;
    this.shards.frustumCulled = false;
    app.stage.scene.add(this.shards);
    this.bullet = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 1.2, 6), new THREE.MeshBasicMaterial({ color: '#fff6c2' }));
    this.bullet.visible = false;
    app.stage.scene.add(this.bullet);
    app.stage.onFrame((dt) => this.frame(dt));
  }

  private setDie(d: HTMLElement, n: number): void {
    const on = PIPS[n]!;
    d.querySelectorAll('i').forEach((p, i) => p.classList.toggle('on', on.includes(i)));
  }

  private show(e: HTMLElement, on: boolean): void {
    e.classList.toggle('on', on);
  }

  async play(r: ShootOk, hit: FieldAnimal, from: THREE.Vector3, onHit?: () => void): Promise<void> {
    const app = this.app;
    const a = animalById(r.slot.animal)!;
    const rarityColor = RARITY_COLOR[a.rarity];
    this.ui.hidden = false;
    this.ui.style.pointerEvents = 'auto';
    for (const e of [this.luck, this.dice, this.slash, this.odds, this.size, this.name, this.income, this.cont]) this.show(e, false);
    void this.ui.offsetWidth;
    this.ui.classList.add('on');
    const sizeScale = SIZE_SCALE[r.slot.size] * speciesScale(r.slot.animal);
    this.at.set(hit.x, RANGE_Y, hit.z);
    // 1) 주사위 (행운 x1에서 시작)
    setText(this.luckText, t('reveal.luck', { n: 1 }));
    this.show(this.luck, true);
    this.show(this.dice, true);
    this.show(this.slash, true);
    const dice = r.dice ?? [r.luck, 1, 1];
    for (const m of this.dieMul) m.classList.remove('on');
    for (const d of this.dieEls) d.classList.add('roll');
    const spinT = window.setInterval(() => { for (const d of this.dieEls) if (d.classList.contains('roll')) this.setDie(d, 1 + Math.floor(Math.random() * 6)); }, 70);
    await wait(650);
    // 하나씩 멈추며 배율을 곱해 감: 행운 x1 → x3 → x6 → x12
    let acc = 1;
    for (let i = 0; i < 3; i++) {
      const v = dice[i]!;
      const d = this.dieEls[i]!;
      d.classList.remove('roll');
      this.setDie(d, Math.min(6, Math.max(1, v)));
      if (v > 1) {
        acc *= v;
        setText(this.dieMul[i]!, `x${v}`);
        this.dieMul[i]!.classList.add('on');
        setText(this.luckText, t('reveal.luck', { n: acc }));
        this.luck.classList.remove('tick'); void this.luck.offsetWidth; this.luck.classList.add('tick');
      }
      await wait(330);
    }
    clearInterval(spinT);
    setText(this.luckText, t('reveal.luck', { n: r.luck }));
    await wait(350);
    this.show(this.dice, false);
    this.show(this.slash, false);
    // 2) 탄환 비행: 카메라가 탄환 뒤에 붙어 날아감. 날아간 거리만큼 행운이 오르고, 지역 경계마다 지역 이름이 바뀜
    const look = new THREE.Vector3(hit.x, RANGE_Y + 1.1, hit.z);
    const dir = look.clone().sub(from).normalize();
    const flightMs = Math.min(2600, 700 + r.distance * 1.4);
    this.flight = { from: from.clone(), to: look.clone(), dir, t: 0, dur: flightMs / 1000, dist: r.distance, zone: -1, luck: 1, maxLuck: r.luck };
    this.cam = null;
    this.bullet.visible = true;
    await wait(flightMs + 60);
    this.flight = null;
    this.bullet.visible = false;
    this.show(this.zoneTag, false);
    setText(this.luckText, t('reveal.luck', { n: r.luck }));
    // 맞음: 그 동물이 하얀 섬광과 함께 브릭 조각으로 터지며 사라짐, 카메라는 대상 앞에서 멈춤
    onHit?.();
    this.app.fx.fire(look, look, { shardColor: '#ffffff', flashSize: 3 });
    this.flash.classList.add('on');
    requestAnimationFrame(() => this.flash.classList.remove('on'));
    // 참고작: 알이 화면 가운데에 크게 (화면 높이의 절반쯤). 알 높이 H에 맞춰 거리·높이를 정함 (fov 62 기준 거리 ≈ 2.7H, 위에 1/N 글자 자리)
    const eggH = 0.86 * RANGE_ANIMAL_SCALE * sizeScale * ANIMAL_WORLD_SCALE * 0.75;
    const flat = new THREE.Vector3(dir.x, 0, dir.z).normalize();
    const stop = this.at.clone().addScaledVector(flat, -Math.max(3, eggH * 2.7)).setY(this.at.y + eggH * 0.7);
    const eggLook = new THREE.Vector3(this.at.x, this.at.y + eggH * 0.5, this.at.z);
    this.cam = { from: this.app.stage.camera.position.clone(), to: stop, look: eggLook, t: 0, dur: 0.35 };
    await wait(380);
    // 3) 알 + 1/N + 크기
    this.animalScale = RANGE_ANIMAL_SCALE * sizeScale;
    // 알 높이 ≈ 동물 키의 1.2배 (키트 단위 알 높이 0.86)
    const eggScale = this.animalScale * ANIMAL_WORLD_SCALE * 0.75;
    this.egg.material.color.set(rarityColor);
    this.egg.scale.setScalar(eggScale);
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
      setText(this.odds, t('reveal.oneIn', { n: formatNum(Math.max(1, Math.round(r.oneIn * k * k))) }));
      this.eggShake = k;
      await wait(30);
    }
    setText(this.odds, t('reveal.oneIn', { n: r.oneIn.toLocaleString() }));
    if (r.slot.size !== 'normal') { setText(this.size, t(`size.${r.slot.size}`)); this.show(this.size, true); }
    if (big) app.cam.shake(0.3);
    await wait(500);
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
    this.name.replaceChildren(el('span', '', `${mut}${t(`animal.${a.id}`)}`), el('span', 'rv-rarity', t(`rarity.${a.rarity}`)));
    (this.name.lastChild as HTMLElement).style.color = rarityColor;
    this.show(this.name, true);
    setText(this.income, t('reveal.income', { n: formatNum(slotIncome(r.slot, app.state.fenceTier)) }));
    this.show(this.income, true);
    if (r.slot.size !== 'normal') { setText(this.size, t(`size.${r.slot.size}`)); this.show(this.size, true); }
    await wait(600);
    this.show(this.cont, true);
    await new Promise<void>((res) => { this.clickResolve = res; });
    this.clickResolve = null;
    this.end();
  }

  private end(): void {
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
    const e = 1 - (1 - k) ** 2;
    this.bullet.position.lerpVectors(f.from, f.to, e);
    this.bullet.lookAt(f.to);
    this.bullet.rotateX(Math.PI / 2);
    cam.position.copy(this.bullet.position).addScaledVector(f.dir, -3.2);
    cam.position.y += 0.7;
    cam.lookAt(this.bullet.position.x + f.dir.x * 6, this.bullet.position.y + f.dir.y * 6, this.bullet.position.z + f.dir.z * 6);
    if (cam.fov !== 62) { cam.fov = 62; cam.updateProjectionMatrix(); }
    // 행운은 주사위에서 정해져 비행 중엔 그대로 (참고작). 거리는 지역 이름만 바꿈
    const traveled = f.dist * e;
    const zi = ZONES.findIndex((z) => traveled >= z.distFrom && traveled < z.distTo);
    if (zi >= 0 && zi !== f.zone) {
      f.zone = zi;
      setText(this.zoneTag, t(`zone.${ZONES[zi]!.key}`));
      this.zoneTag.classList.remove('on'); void this.zoneTag.offsetWidth; this.zoneTag.classList.add('on');
    }
  }

  private frame(dt: number): void {
    if (this.app.place !== 'reveal') return;
    const cam = this.app.stage.camera;
    if (this.flight) this.updateFlight(dt);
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
      if (cam.fov !== 50) { cam.fov = 50; cam.updateProjectionMatrix(); }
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
