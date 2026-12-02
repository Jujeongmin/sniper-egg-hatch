/**
 * 총 상점 가판대 (브릭 아님, 매끈한 모양): 나무 카운터, 기둥 두 개, 빨강·흰 줄무늬 천 차양, 뒤 진열판에 총 세 자루, 위 간판.
 * 사격장 입구 오른쪽 앞 (layout BASE_LAYOUT.shop), 길(가운데) 쪽을 봄. 재질·지오메트리는 이 가판대 것 (dispose는 BaseScene 수명과 같이 안 함: 게임 내내 씀)
 */
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { fontFamily, t } from '../i18n/i18n';
import { makeGun } from '../models/brickModel';
import { GUNS } from '../sim/content.ts';
import type { BrickName, KitModel } from '../world/kit';

function stripeTexture(b = '#d9433f'): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 32;
  const g = c.getContext('2d')!;
  for (let i = 0; i < 8; i++) { g.fillStyle = i % 2 ? '#f4efe6' : b; g.fillRect(i * 32, 0, 32, 32); }
  const t2 = new THREE.CanvasTexture(c);
  t2.colorSpace = THREE.SRGBColorSpace;
  return t2;
}

function signTexture(text: string, color = '#4caf50'): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 128;
  const g = c.getContext('2d')!;
  g.fillStyle = color;
  g.beginPath(); g.roundRect(4, 4, 504, 120, 28); g.fill();
  g.lineWidth = 8; g.strokeStyle = '#1b2036'; g.stroke();
  g.font = `76px ${fontFamily}`;
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.lineJoin = 'round'; g.lineWidth = 14; g.strokeStyle = '#1b2036';
  g.strokeText(text, 256, 68);
  g.fillStyle = '#ffffff';
  g.fillText(text, 256, 68);
  const t2 = new THREE.CanvasTexture(c);
  t2.colorSpace = THREE.SRGBColorSpace;
  return t2;
}

/** kind = 'gun' 총 상점 (초록 간판, 총 진열) / 'sell' 동물 팔기 (빨강 간판, 가게 주인) */
export function buildShopStall(kit: Record<BrickName, KitModel>, kind: 'gun' | 'sell' = 'gun'): THREE.Group {
  const g = new THREE.Group();
  const wood = new THREE.MeshStandardMaterial({ color: '#c48a52', roughness: 0.65 });
  const woodDark = new THREE.MeshStandardMaterial({ color: '#8a5a33', roughness: 0.7 });
  const white = new THREE.MeshStandardMaterial({ color: '#f4efe6', roughness: 0.6 });
  const box = (w: number, h: number, d: number, mat: THREE.Material, x: number, y: number, z: number, r = 0.08): THREE.Mesh => {
    const m = new THREE.Mesh(new RoundedBoxGeometry(w, h, d, 3, Math.min(r, w / 2, h / 2, d / 2)), mat);
    m.position.set(x, y, z);
    m.castShadow = true;
    m.receiveShadow = true;
    g.add(m);
    return m;
  };
  // 카운터 (앞 = +z)
  box(4.4, 1.1, 1.3, wood, 0, 0.55, 0.6, 0.12);
  box(4.6, 0.12, 1.45, woodDark, 0, 1.16, 0.6, 0.05);
  // 뒤 진열판 + 총 세 자루
  box(4.4, 2.2, 0.2, woodDark, 0, 1.8, -0.9, 0.06);
  if (kind === 'gun') {
    [0, 3, 6].forEach((gi, i) => {
      const gun = makeGun(GUNS[gi]!.model, kit);
      gun.scale.setScalar(1.3);
      gun.rotation.set(0, Math.PI / 2, 0);
      gun.position.set(-1.4 + i * 1.4, 1.5 + (i % 2) * 0.5, -0.72);
      g.add(gun);
    });
  } else {
    // 가게 주인 (단순한 장난감 사람): 노란 머리, 파란 몸, 카운터 뒤
    const skin = new THREE.MeshStandardMaterial({ color: '#ffd34d', roughness: 0.5 });
    const shirt = new THREE.MeshStandardMaterial({ color: '#3a86ff', roughness: 0.6 });
    box(0.9, 1.0, 0.5, shirt, 0, 1.6, -0.3, 0.1);
    for (const x of [-0.62, 0.62]) box(0.32, 0.9, 0.36, skin, x, 1.62, -0.3, 0.1);
    const head = box(0.62, 0.62, 0.6, skin, 0, 2.45, -0.3, 0.2);
    const face = document.createElement('canvas');
    face.width = 64; face.height = 64;
    const fg = face.getContext('2d')!;
    fg.fillStyle = '#ffd34d'; fg.fillRect(0, 0, 64, 64);
    fg.fillStyle = '#1b2036';
    fg.beginPath(); fg.arc(22, 26, 4, 0, Math.PI * 2); fg.arc(42, 26, 4, 0, Math.PI * 2); fg.fill();
    fg.lineWidth = 4; fg.strokeStyle = '#1b2036'; fg.beginPath(); fg.arc(32, 36, 12, 0.15 * Math.PI, 0.85 * Math.PI); fg.stroke();
    const ft = new THREE.CanvasTexture(face);
    ft.colorSpace = THREE.SRGBColorSpace;
    const fm = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.5), new THREE.MeshBasicMaterial({ map: ft }));
    fm.position.set(0, 0, 0.31);
    head.add(fm);
  }
  // 기둥
  for (const x of [-2.15, 2.15]) {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, 3.6, 12), white);
    post.position.set(x, 1.8, 1.2);
    post.castShadow = true;
    g.add(post);
  }
  // 줄무늬 천 차양 (앞으로 기울임) + 가장자리 물결 대신 얇은 앞 띠
  const tex = stripeTexture(kind === 'gun' ? '#d9433f' : '#e63946');
  const cloth = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.8, side: THREE.DoubleSide });
  const awning = new THREE.Mesh(new THREE.PlaneGeometry(5.0, 2.6), cloth);
  awning.position.set(0, 3.75, 0.25);
  awning.rotation.x = -Math.PI / 2 + 0.38;
  awning.castShadow = true;
  g.add(awning);
  const valance = new THREE.Mesh(new THREE.PlaneGeometry(5.0, 0.35), cloth);
  valance.position.set(0, 3.32, 1.47);
  g.add(valance);
  // 간판
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 0.85), new THREE.MeshBasicMaterial({ map: signTexture(kind === 'gun' ? t('shop.title') : t('sell.title'), kind === 'gun' ? '#4caf50' : '#e2445c'), transparent: true }));
  sign.position.set(0, 4.65, 0.2);
  g.add(sign);
  return g;
}

/** 발판: 이 위에 서면 상점·판매 창이 열림 (눈에 잘 보이게 둥근 네모 + 아이콘 글자, 반짝임은 BaseScene.update) */
export function buildPad(label: string, color: string): THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial> {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 256;
  const g = c.getContext('2d')!;
  g.fillStyle = color + '55';
  g.beginPath(); g.roundRect(12, 12, 232, 232, 48); g.fill();
  g.lineWidth = 16; g.strokeStyle = color; g.setLineDash([34, 18]); g.stroke();
  g.setLineDash([]);
  g.font = `64px ${fontFamily}`;
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.lineJoin = 'round'; g.lineWidth = 12; g.strokeStyle = '#1b2036';
  g.strokeText(label, 128, 132, 210);
  g.fillStyle = '#ffffff';
  g.fillText(label, 128, 132, 210);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const m = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 3.2), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false }));
  m.rotation.x = -Math.PI / 2;
  m.position.y = 0.04;
  m.renderOrder = 2;
  return m;
}
