/**
 * 무료 상자 (참고작: "FREE / Ready to claim!" 금 상자). 사격장 가장자리 오른쪽, 다가가면 받음 (15분마다).
 * 상자는 매끈한 둥근 상자(브릭 아님), 머리 위 글자 = 받을 수 있음 / 남은 시간. 게임 내내 있음 (해제 없음).
 */
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { t } from '../i18n/i18n';
import { formatNum } from '../sim/format.ts';
import { el, setText } from '../ui/dom';
import type { GameApp } from './GameApp';
import { BASE_LAYOUT as L } from './layout';
import { sfx } from './Sfx';

export class FreeChest {
  private readonly app: GameApp;
  private readonly group = new THREE.Group();
  private readonly lid: THREE.Mesh;
  private readonly tag: HTMLElement;
  private readonly tagMain: HTMLElement;
  private readonly tagSub: HTMLElement;
  private next = Number.POSITIVE_INFINITY;
  private offset = 0;
  private near = false;
  private busy = false;
  private textAt = 0;
  private readonly v = new THREE.Vector3();
  /** 여는 연출: 0→1 (뚜껑 젖힘 + 찌그러졌다 튐), 동전 (모델) 튀어나왔다 캐릭터로 빨려 들어감 */
  private openT = -1;
  private readonly coins: Array<{ m: THREE.Mesh; p: THREE.Vector3; v: THREE.Vector3; t: number; done: boolean }> = [];
  private coinGeo: THREE.CylinderGeometry | null = null;
  private coinMat: THREE.MeshStandardMaterial | null = null;
  private landed = 0;

  constructor(app: GameApp) {
    this.app = app;
    const gold = new THREE.MeshStandardMaterial({ color: '#ffc21a', metalness: 0.35, roughness: 0.3, emissive: '#5a3a00', emissiveIntensity: 0.3 });
    const wood = new THREE.MeshStandardMaterial({ color: '#8a5a33', roughness: 0.7 });
    const base = new THREE.Mesh(new RoundedBoxGeometry(1.6, 0.9, 1.1, 3, 0.12), wood);
    base.position.y = 0.45;
    const band = new THREE.Mesh(new RoundedBoxGeometry(1.66, 0.22, 1.16, 3, 0.06), gold);
    band.position.y = 0.6;
    this.lid = new THREE.Mesh(new RoundedBoxGeometry(1.66, 0.45, 1.16, 3, 0.15), gold);
    this.lid.position.y = 1.12;
    const lock = new THREE.Mesh(new RoundedBoxGeometry(0.28, 0.34, 0.1, 2, 0.05), gold);
    lock.position.set(0, 0.78, 0.6);
    for (const m of [base, band, this.lid, lock]) { m.castShadow = true; m.receiveShadow = true; this.group.add(m); }
    this.group.position.set(L.free.x, 0, L.free.z);
    this.group.rotation.y = -Math.PI / 2;
    app.base.root.add(this.group);
    this.tag = el('div', 'npc-tag');
    this.tagMain = el('div', 'free-main outline', 'FREE');
    this.tagSub = el('div', 'npc-sub outline');
    this.tag.append(this.tagMain, this.tagSub);
    app.ui.prepend(this.tag);
    void this.refresh();
    app.stage.onFrame((dt) => this.update(dt));
  }

  private async refresh(): Promise<void> {
    try { const r = await this.app.api.freeInfo(); this.next = r.next; this.offset = r.now - Date.now(); } catch { /* 다음에 */ }
  }

  private update(dt: number): void {
    const app = this.app;
    const now = Date.now() + this.offset;
    const ready = now >= this.next;
    // 받을 수 있으면 통통 튀고 뚜껑이 들썩, 여는 중이면 여는 연출
    const tt = performance.now() * 0.001;
    if (this.openT >= 0) this.updateOpen(dt);
    else {
      this.group.position.y = ready ? Math.abs(Math.sin(tt * 3)) * 0.12 : 0;
      this.lid.rotation.x = ready ? -Math.abs(Math.sin(tt * 3)) * 0.12 : 0;
      this.group.scale.set(1, 1, 1);
    }
    this.updateCoins(dt);
    const on = app.place === 'base';
    this.v.set(L.free.x, 2.3, L.free.z).project(app.stage.camera);
    this.tag.hidden = !on || this.v.z >= 1;
    if (!this.tag.hidden) this.tag.style.transform = `translate(${(this.v.x * 0.5 + 0.5) * innerWidth}px, ${(-this.v.y * 0.5 + 0.5) * innerHeight}px) translate(-50%, -100%)`;
    if (performance.now() - this.textAt > 300) {
      this.textAt = performance.now();
      if (ready) setText(this.tagSub, t('free.ready'));
      else if (Number.isFinite(this.next)) { const s = Math.ceil((this.next - now) / 1000); setText(this.tagSub, `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`); }
    }
    const near = on && Math.hypot(app.pos.x - L.free.x, app.pos.z - L.free.z) < L.free.reach;
    if (near && !this.near && ready) void this.claim();
    else if (near && !this.near && !ready) app.hud.toast(t('free.wait'));
    this.near = near;
    void dt;
  }

  /** 뚜껑이 확 젖혀지고 상자가 찌그러졌다 튐 (1초), 끝나면 천천히 닫힘 */
  private updateOpen(dt: number): void {
    this.openT = Math.min(1.6, this.openT + dt);
    const k = this.openT;
    const lid = k < 0.18 ? -(k / 0.18) * 1.9 : k < 1.2 ? -1.9 : -1.9 * (1 - (k - 1.2) / 0.4);
    this.lid.rotation.x = lid;
    // 찌그러짐 → 튐
    const sq = k < 0.12 ? 1 - (k / 0.12) * 0.25 : k < 0.5 ? 0.75 + Math.sin(((k - 0.12) / 0.38) * Math.PI) * 0.45 : 1;
    this.group.scale.set(1 + (1 - sq) * 0.4, sq, 1 + (1 - sq) * 0.4);
    this.group.position.y = k > 0.12 && k < 0.5 ? Math.sin(((k - 0.12) / 0.38) * Math.PI) * 0.5 : 0;
    if (k >= 1.6) { this.openT = -1; this.lid.rotation.x = 0; }
  }

  /** 금화 18개: 상자에서 위로 쏟아졌다가 0.55초 뒤 캐릭터에게 날아감 (닿을 때마다 딸깍, 높아지는 소리) */
  private burst(): void {
    if (!this.coinGeo) {
      this.coinGeo = new THREE.CylinderGeometry(0.16, 0.16, 0.05, 20);
      // 환경 반사가 없어서 금속값을 높이면 어둡게 보임 → 금속값 낮추고 스스로 빛나게
      this.coinMat = new THREE.MeshStandardMaterial({ color: '#ffd23a', metalness: 0.15, roughness: 0.35, emissive: '#b37a00', emissiveIntensity: 0.55 });
    }
    this.landed = 0;
    for (let i = 0; i < 18; i++) {
      let c = this.coins.find((x) => x.done);
      if (!c) {
        const m = new THREE.Mesh(this.coinGeo, this.coinMat!);
        m.castShadow = true;
        this.app.base.root.add(m);
        c = { m, p: new THREE.Vector3(), v: new THREE.Vector3(), t: 0, done: true };
        this.coins.push(c);
      }
      const a = (i / 18) * Math.PI * 2 + Math.random() * 0.4;
      c.p.set(L.free.x, 1.0, L.free.z);
      c.v.set(Math.cos(a) * (1.5 + Math.random() * 1.5), 6 + Math.random() * 3, Math.sin(a) * (1.5 + Math.random() * 1.5));
      c.t = -i * 0.02;
      c.done = false;
      c.m.visible = true;
    }
  }

  private updateCoins(dt: number): void {
    const target = this.v.set(this.app.pos.x, 0.8, this.app.pos.z);
    for (const c of this.coins) {
      if (c.done) continue;
      c.t += dt;
      if (c.t < 0) { c.m.visible = false; continue; }
      c.m.visible = true;
      if (c.t < 0.55) {
        c.v.y -= 22 * dt;
        c.p.addScaledVector(c.v, dt);
        if (c.p.y < 0.1) { c.p.y = 0.1; c.v.y = Math.abs(c.v.y) * 0.4; }
      } else {
        // 캐릭터에게 빨려 들어감 (점점 빨라짐)
        const sp = 6 + (c.t - 0.55) * 30;
        const d = target.clone().sub(c.p);
        const len = d.length();
        if (len < 0.35) {
          c.done = true;
          c.m.visible = false;
          sfx.play('coin', { rate: 1 + Math.min(6, this.landed++ / 3) * 0.06 });
          this.app.hud.bumpCoins();
          continue;
        }
        c.p.addScaledVector(d.normalize(), Math.min(len, sp * dt));
      }
      c.m.position.copy(c.p);
      c.m.rotation.set(Math.PI / 2, c.t * 12, 0);
    }
  }

  private async claim(): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    try {
      const r = await this.app.api.claimFree();
      if (r.state) this.app.setState(r.state);
      this.next = r.next;
      if (r.ok) {
        this.openT = 0;
        this.burst();
        this.app.director.kick(0.6);
        sfx.play('chest');
        this.app.hud.notify({ top: true, icon: 'gift', title: t('free.got'), body: `+${formatNum(r.coins ?? 0)}`, ms: 3000 });
      }
    } catch { this.app.hud.toast(t('range.busy')); } finally { this.busy = false; }
  }
}
