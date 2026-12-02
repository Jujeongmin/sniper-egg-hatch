/**
 * 공개 연출 (스펙 6.4, 참고작 흐름): 검은 띠 → 탄환 추적 + 행운 배율 → 주사위 굴림 → 등급 색 브릭 알 + 1/N + 크기
 * → 알이 브릭 조각으로 터지며 동물 등장 → 이름·등급·초당 수익 → 클릭해서 계속.
 * 결과는 이미 서버에 저장된 뒤 (연출 중 새로고침해도 울타리에 있음). 메시·재질은 처음 한 번 만들고 재사용.
 */
import * as THREE from 'three';
import { t } from '../i18n/i18n';
import { AnimalCrowd, SIZE_SCALE, type AnimalHandle } from '../models/brickModel';
import type { ShootOk } from '../net/Api';
import { animalById, type Rarity } from '../sim/content.ts';
import { slotIncome } from '../sim/econ.ts';
import type { FieldAnimal } from '../sim/hunt.ts';
import { formatNum } from '../sim/format.ts';
import { el, setText } from '../ui/dom';
import { icon } from '../ui/icons';
import type { GameApp } from './GameApp';
import { RANGE_ANIMAL_SCALE } from './RangeScene';

export const RARITY_COLOR: Record<Rarity, string> = {
  common: '#b8c0cc', uncommon: '#6cd26a', rare: '#4aa3ff', epic: '#b06cff', legendary: '#ffb020', mythic: '#ff4fa3',
};
const PIPS: Record<number, number[]> = { 1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] };
const EGG_BRICKS = 60;
const SHARDS = 36;
const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _p = new THREE.Vector3();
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
  private readonly egg: THREE.InstancedMesh;
  private readonly eggOffsets: THREE.Vector3[] = [];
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
    this.dieEls = [el('div', 'die y'), el('div', 'die n')];
    for (const d of this.dieEls) { for (let i = 0; i < 9; i++) d.append(el('i')); this.dice.append(d); }
    this.slash = el('div', 'rv-slash');
    this.odds = el('div', 'rv-odds outline');
    this.size = el('div', 'rv-size outline');
    this.name = el('div', 'rv-name outline');
    this.income = el('div', 'rv-income outline');
    this.cont = el('div', 'rv-cont', t('reveal.continue'));
    this.flash = el('div', 'rv-flash');
    this.ui.append(el('div', 'rv-bar top'), el('div', 'rv-bar bot'), this.flash, this.luck, this.dice, this.slash, this.odds, this.size, this.name, this.income, this.cont);
    app.ui.append(this.ui);
    this.ui.addEventListener('pointerup', () => this.clickResolve?.());
    // 알: 2x2 브릭을 타원체 껍질 위에 (키트 지오메트리·재질 공유, 인스턴스 색)
    const kitB = app.kit['brick-2x2'];
    this.egg = new THREE.InstancedMesh(kitB.geometry, kitB.material, EGG_BRICKS);
    for (let i = 0; i < EGG_BRICKS; i++) {
      const y = 1 - (i + 0.5) / EGG_BRICKS * 2;
      const r = Math.sqrt(1 - y * y);
      const a = i * 2.39996;
      this.eggOffsets.push(new THREE.Vector3(Math.cos(a) * r * 0.75, y * (y > 0 ? 1.05 : 0.9) + 1, Math.sin(a) * r * 0.75));
    }
    this.egg.visible = false;
    this.egg.frustumCulled = false;
    app.stage.scene.add(this.egg);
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

  async play(r: ShootOk, hit: FieldAnimal, from: THREE.Vector3): Promise<void> {
    const app = this.app;
    const a = animalById(r.slot.animal)!;
    const rarityColor = RARITY_COLOR[a.rarity];
    this.ui.hidden = false;
    this.ui.style.pointerEvents = 'auto';
    for (const e of [this.luck, this.dice, this.slash, this.odds, this.size, this.name, this.income, this.cont]) this.show(e, false);
    void this.ui.offsetWidth;
    this.ui.classList.add('on');
    const sizeScale = SIZE_SCALE[r.slot.size];
    this.at.set(hit.x, 0, hit.z);
    // 1) 탄환 추적 + 행운 배율
    setText(this.luckText, t('reveal.luck', { n: r.luck }));
    this.show(this.luck, true);
    const look = new THREE.Vector3(hit.x, 1.1, hit.z);
    const dir = look.clone().sub(from).normalize();
    const fit = RANGE_ANIMAL_SCALE * sizeScale;
    const stop = look.clone().addScaledVector(dir, -(6 + fit * 3.2)).setY(1.4 + fit * 0.9);
    this.cam = { from: from.clone(), to: stop, look, t: 0, dur: 0.9 };
    this.bullet.visible = true;
    await wait(950);
    this.bullet.visible = false;
    // 2) 주사위
    this.show(this.dice, true);
    this.show(this.slash, true);
    for (const d of this.dieEls) d.classList.add('roll');
    const spinT = window.setInterval(() => { for (const d of this.dieEls) this.setDie(d, 1 + Math.floor(Math.random() * 6)); }, 70);
    await wait(900);
    clearInterval(spinT);
    for (const d of this.dieEls) d.classList.remove('roll');
    // 주사위 눈 = 행운 배율을 두 눈의 곱·합으로 보이게 (최대 6)
    this.setDie(this.dieEls[0]!, Math.min(6, Math.max(1, Math.ceil(r.luck / 6))));
    this.setDie(this.dieEls[1]!, Math.min(6, Math.max(1, ((r.luck - 1) % 6) + 1)));
    await wait(450);
    this.show(this.dice, false);
    this.show(this.slash, false);
    // 3) 알 + 1/N + 크기
    this.animalScale = RANGE_ANIMAL_SCALE * sizeScale;
    const eggScale = this.animalScale * 0.7;
    _c.set(rarityColor);
    for (let i = 0; i < EGG_BRICKS; i++) {
      const o = this.eggOffsets[i]!;
      _q.setFromEuler(_e.set(0, i, 0));
      this.egg.setMatrixAt(i, _m.compose(_p.set(this.at.x + o.x * eggScale, o.y * eggScale, this.at.z + o.z * eggScale), _q, _s.setScalar(eggScale * 1.5)));
      this.egg.setColorAt(i, _c.clone().offsetHSL(0, 0, (i % 3) * 0.06 - 0.06));
    }
    this.egg.instanceMatrix.needsUpdate = true;
    if (this.egg.instanceColor) this.egg.instanceColor.needsUpdate = true;
    this.egg.visible = true;
    this.eggShake = 0;
    this.cam.look.set(this.at.x, eggScale, this.at.z);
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
      this.shardPos[i]!.set(this.at.x, eggScale, this.at.z);
      this.shardVel[i]!.set((Math.random() - 0.5) * 10, 4 + Math.random() * 7, (Math.random() - 0.5) * 10).multiplyScalar(eggScale * 0.45);
      this.shards.setColorAt(i, _c.set(i % 2 ? rarityColor : '#ffffff'));
    }
    if (this.shards.instanceColor) this.shards.instanceColor.needsUpdate = true;
    this.shards.visible = true;
    this.shardT = 0;
    this.handle = this.crowd.add(r.slot.animal, r.slot.mutation);
    this.spin = Math.PI;
    this.crowd.setTransform(this.handle, this.at.x, 0, this.at.z, this.spin, this.animalScale);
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

  private frame(dt: number): void {
    if (this.app.place !== 'reveal') return;
    const cam = this.app.stage.camera;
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
      this.egg.position.set(Math.sin(performance.now() * 0.06) * 0.06 * this.eggShake, 0, 0);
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
      this.crowd.setTransform(this.handle, this.at.x, 0, this.at.z, this.spin, this.animalScale);
    }
  }
}
