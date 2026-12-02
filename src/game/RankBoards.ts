/**
 * 기지 뒤쪽 랭킹판 3개 (참고작: 상점 옆 순위판): 잡은 동물 수, 가장 희귀한 포획(1/N), 초당 수익. 각 10위까지.
 * 나무판 캔버스 텍스처 (판마다 캔버스·텍스처 하나, 1분마다 다시 그림). 서버 rankTop (로컬 모드는 빈 판).
 */
import * as THREE from 'three';
import { fontFamily, t } from '../i18n/i18n';
import { safeDisplayNick } from '../net/shared/nickFilter.ts';
import { formatNum } from '../sim/format.ts';
import { BrickBatch } from '../world/kit';
import { BUILD_SCALE, PALETTE } from './BaseScene';
import type { GameApp } from './GameApp';

type Row = { nick: string; v: number };
type Board = { caught: Row[]; best: Row[]; income: Row[] };
const KINDS = ['caught', 'best', 'income'] as const;
const BRICK_H = 0.096 * BUILD_SCALE;

export class RankBoards {
  private readonly app: GameApp;
  private readonly boards: Array<{ kind: (typeof KINDS)[number]; canvas: HTMLCanvasElement; tex: THREE.CanvasTexture }> = [];

  constructor(app: GameApp) {
    this.app = app;
    const posts = new BrickBatch();
    const geo = new THREE.PlaneGeometry(5, 6.2);
    KINDS.forEach((kind, i) => {
      // 참고작: 광장 오른쪽 구석 언덕 벽에 나란히 붙어 광장(−x) 쪽을 봄 (총 상점 뒤)
      const x = 30.6, z = -10.5 - i * 5.4;
      for (const dz of [-2.2, 2.2]) for (let k = 0; k < 9; k++) posts.add('round-1x1', x + 0.2, k * BRICK_H, z + dz, PALETTE.woodDark, 0, BUILD_SCALE);
      const canvas = document.createElement('canvas');
      canvas.width = 400; canvas.height = 496;
      const tex = new THREE.CanvasTexture(canvas);
      tex.colorSpace = THREE.SRGBColorSpace;
      const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: tex, roughness: 0.85 }));
      mesh.position.set(x, 3.6, z);
      mesh.rotation.y = -Math.PI / 2;
      app.base.root.add(mesh);
      this.boards.push({ kind, canvas, tex });
    });
    app.base.root.add(posts.build(app.kit));
    this.draw({ caught: [], best: [], income: [] });
    void this.refresh();
    setInterval(() => void this.refresh(), 60_000);
  }

  private async refresh(): Promise<void> {
    try {
      const b = await this.app.api.rankTop();
      if (b) this.draw(b);
    } catch { /* 다음에 */ }
  }

  private draw(b: Board): void {
    for (const bd of this.boards) {
      const g = bd.canvas.getContext('2d')!;
      const W = bd.canvas.width, H = bd.canvas.height;
      g.fillStyle = '#6e4a2a'; g.fillRect(0, 0, W, H);
      g.fillStyle = '#b98b5a'; g.fillRect(12, 12, W - 24, H - 24);
      g.fillStyle = bd.kind === 'caught' ? '#4caf50' : bd.kind === 'best' ? '#b06cff' : '#ffb020';
      g.fillRect(12, 12, W - 24, 70);
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.font = `40px ${fontFamily}`;
      g.lineWidth = 8; g.strokeStyle = '#2b3a67'; g.lineJoin = 'round';
      const title = t(`rank.${bd.kind}`);
      g.strokeText(title, W / 2, 48); g.fillStyle = '#fff'; g.fillText(title, W / 2, 48);
      const rows = b[bd.kind];
      g.font = `28px ${fontFamily}`;
      if (!rows.length) { g.fillStyle = '#5d4630'; g.fillText(t('rank.empty'), W / 2, H / 2); }
      rows.slice(0, 10).forEach((r, i) => {
        const y = 110 + i * 38;
        g.textAlign = 'left';
        g.fillStyle = i < 3 ? ['#ffd34d', '#e8e8f0', '#e0a070'][i]! : '#fffaf0';
        g.fillText(`${i + 1}. ${safeDisplayNick(r.nick) || '???'}`, 28, y, 230);
        g.textAlign = 'right';
        g.fillText(bd.kind === 'best' ? `1/${formatNum(r.v)}` : formatNum(r.v), W - 28, y);
      });
      bd.tex.needsUpdate = true;
    }
  }
}
