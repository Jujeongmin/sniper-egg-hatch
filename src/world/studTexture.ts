/**
 * 브릭 바닥판 텍스처: 스터드 하나짜리 타일을 캔버스로 그려 반복 (그림 파일 없음).
 * 색별로 하나만 만들어 공유 (같은 색 바닥이 여러 장이어도 텍스처는 하나). dispose하지 않음 (게임 내내 씀).
 */
import * as THREE from 'three';

const cache = new Map<string, THREE.CanvasTexture>();

export function studTexture(color: string, checker?: string): THREE.CanvasTexture {
  const key = checker ? `${color}|${checker}` : color;
  let t = cache.get(key);
  if (t) return t;
  // 체크 바닥이면 타일 하나 = 스터드 4칸(2x2, 대각 두 칸이 다른 색)
  const N = checker ? 2 : 1;
  const S = 64;
  const c = document.createElement('canvas');
  c.width = c.height = S * N;
  const g = c.getContext('2d')!;
  for (let cy = 0; cy < N; cy++) for (let cx = 0; cx < N; cx++) {
    const base = new THREE.Color(checker && (cx + cy) % 2 ? checker : color);
    const css = (k: number): string => `#${base.clone().multiplyScalar(k).getHexString()}`;
    const ox = cx * S, oy = cy * S;
    g.fillStyle = css(1);
    g.fillRect(ox, oy, S, S);
    g.fillStyle = css(0.93);
    g.fillRect(ox, oy + S - 2, S, 2);
    g.fillRect(ox + S - 2, oy, 2, S);
    g.fillStyle = css(0.78);
    g.beginPath(); g.arc(ox + S / 2 + 2, oy + S / 2 + 3, S * 0.3, 0, Math.PI * 2); g.fill();
    g.fillStyle = css(1.02);
    g.beginPath(); g.arc(ox + S / 2, oy + S / 2, S * 0.3, 0, Math.PI * 2); g.fill();
    g.strokeStyle = css(1.18);
    g.lineWidth = 3;
    g.beginPath(); g.arc(ox + S / 2, oy + S / 2, S * 0.27, Math.PI * 0.95, Math.PI * 1.75); g.stroke();
  }
  t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  t.magFilter = THREE.LinearFilter;
  cache.set(key, t);
  return t;
}

/** 스터드 바닥 평면 (가로 w, 세로 d, 스터드 크기 stud m). 지오메트리·재질은 호출한 쪽이 dispose */
export function studGround(w: number, d: number, color: string, stud = 1, checker?: string): THREE.Mesh {
  const tex = studTexture(color, checker);
  if (checker) stud *= 2;
  const geo = new THREE.PlaneGeometry(w, d);
  // 평면마다 반복 횟수가 달라 UV를 늘려서 맞춤 (텍스처 객체는 공유)
  const uv = geo.getAttribute('uv') as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * (w / stud), uv.getY(i) * (d / stud));
  const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: tex, roughness: 0.85 }));
  mesh.rotation.x = -Math.PI / 2;
  mesh.receiveShadow = true;
  return mesh;
}
