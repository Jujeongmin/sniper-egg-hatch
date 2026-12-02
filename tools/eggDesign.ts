/**
 * 브릭 알: 층마다 알 단면(아래가 조금 더 넓은 타원)을 스터드 격자로 채움. 이웃 칸은 1x2로 짝짓고(층마다 방향 바꿔 엇갈려 쌓기),
 * 남는 칸은 둥근 1x1. 색은 흰색 계열 두 톤 (게임에서 등급 색을 곱함).
 */
import type { BrickModelDef, BrickPart } from '../src/models/modelDef.ts';

export function eggDesign(): BrickModelDef {
  const parts: BrickPart[] = [];
  const LAYERS = 9;
  const R = 4.2;
  for (let L = 0; L < LAYERS; L++) {
    const v = (L + 0.5) / LAYERS; // 0 아래 .. 1 위
    const yy = v * 2 - 1;
    const r = R * Math.sqrt(Math.max(0, 1 - yy * yy)) * (1 + 0.16 * (0.4 - v));
    const cells = new Set<string>();
    for (let x = -5; x <= 5; x++) for (let z = -5; z <= 5; z++) if (Math.hypot(x, z) <= r) cells.add(`${x},${z}`);
    const used = new Set<string>();
    const alongX = L % 2 === 0;
    const tone = (x: number, z: number): string => ((x + z + L) % 3 === 0 ? '#e9edf5' : '#ffffff');
    for (let a = -5; a <= 5; a++) {
      for (let b = -5; b <= 5; b++) {
        const [x, z] = alongX ? [b, a] : [a, b];
        const k = `${x},${z}`;
        if (!cells.has(k) || used.has(k)) continue;
        const [nx, nz] = alongX ? [x + 1, z] : [x, z + 1];
        const nk = `${nx},${nz}`;
        if (cells.has(nk) && !used.has(nk)) {
          used.add(k); used.add(nk);
          parts.push({ brick: 'brick-1x2', x: (x + nx) / 2, z: (z + nz) / 2, y: L * 3, color: tone(x, z), ...(alongX ? {} : { rotY: 1 as const }) });
        } else {
          used.add(k);
          parts.push({ brick: 'round-1x1', x, z, y: L * 3, color: tone(x, z) });
        }
      }
    }
  }
  return { id: 'egg', parts };
}
