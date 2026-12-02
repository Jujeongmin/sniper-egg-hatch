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
    // 받을 수 있으면 통통 튀고 뚜껑이 들썩
    const tt = performance.now() * 0.001;
    this.group.position.y = ready ? Math.abs(Math.sin(tt * 3)) * 0.12 : 0;
    this.lid.rotation.x = ready ? -Math.abs(Math.sin(tt * 3)) * 0.12 : 0;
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

  private async claim(): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    try {
      const r = await this.app.api.claimFree();
      if (r.state) this.app.setState(r.state);
      this.next = r.next;
      if (r.ok) this.app.hud.notify({ top: true, icon: 'gift', title: t('free.got'), body: `+${formatNum(r.coins ?? 0)}`, ms: 3000 });
    } catch { this.app.hud.toast(t('range.busy')); } finally { this.busy = false; }
  }
}
