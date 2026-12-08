/**
 * 기지 뒤쪽 랭킹판 3개 (참고작: 상점 옆 순위판): 잡은 동물 수, 가장 희귀한 포획(1/N), 초당 수익. 각 10위까지.
 * 나무판 캔버스 텍스처 (판마다 캔버스·텍스처 하나, 1분마다 다시 그림). 서버 rankTop (로컬 모드는 빈 판).
 */
import * as THREE from 'three';
import { fontFamily, fontFor, t } from '../i18n/i18n';
import { safeDisplayNick } from '../net/shared/nickFilter.ts';
import { formatNum } from '../sim/format.ts';
import { BrickBatch } from '../world/kit';
import { BUILD_SCALE, PALETTE } from './BaseScene';
import type { GameApp } from './GameApp';

type Row = { nick: string; v: number };
type Board = { caught: Row[]; best: Row[]; income: Row[] };
const KINDS = ['caught', 'best', 'income'] as const;
const BRICK_H = 0.096 * BUILD_SCALE;

/** 랭킹판 1등 왕관 (x = 왼쪽, y = 줄 가운데) */
function drawCrown(g: CanvasRenderingContext2D, x: number, y: number): void {
  g.beginPath();
  g.moveTo(x, y + 10); g.lineTo(x, y - 8); g.lineTo(x + 7, y + 1); g.lineTo(x + 14, y - 12);
  g.lineTo(x + 21, y + 1); g.lineTo(x + 28, y - 8); g.lineTo(x + 28, y + 10); g.closePath();
  g.fillStyle = '#fff3a6'; g.fill();
  g.lineWidth = 4; g.strokeStyle = '#6b3d00'; g.stroke();
}

export class RankBoards {
  private readonly app: GameApp;
  private readonly boards: Array<{ kind: (typeof KINDS)[number]; canvas: HTMLCanvasElement; tex: THREE.CanvasTexture }> = [];

  constructor(app: GameApp) {
    this.app = app;
    const posts = new BrickBatch();
    const geo = new THREE.PlaneGeometry(5, 6.2);
    KINDS.forEach((kind, i) => {
      // 참고작: 광장 오른쪽 구석 언덕 벽에 나란히 붙어 광장(−x) 쪽을 봄 (총 상점 뒤)
      // 사격장 쪽 구석 벽과 겹치지 않게 2m 안쪽부터
      const x = 30.6, z = -12.6 - i * 5.4;
      for (const dz of [-2.2, 2.2]) for (let k = 0; k < 9; k++) posts.add('round-1x1', x + 0.2, k * BRICK_H, z + dz, PALETTE.woodDark, 0, BUILD_SCALE);
      const canvas = document.createElement('canvas');
      canvas.width = 400; canvas.height = 496;
      const tex = new THREE.CanvasTexture(canvas);
      tex.colorSpace = THREE.SRGBColorSpace;
      const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: tex, roughness: 0.85 }));
      mesh.position.set(x, 3.6, z);
      mesh.rotation.y = -Math.PI / 2;
      app.base.root.add(mesh);
      app.base.addOccluder(mesh);
      this.boards.push({ kind, canvas, tex });
    });
    app.base.root.add(posts.build(app.kit));
    this.draw({ caught: [], best: [], income: [] });
    void this.refresh();
    setInterval(() => void this.refresh(), 60_000);
  }

  /** 로컬(개발) 모드: 서버 랭킹 대신 진짜 사람 같은 10명 (화면 확인용) */
  private fakeBoard(): Board {
    const names = ['토끼사냥꾼', 'erik55jkw', 'johnravengod', '별빛저격수', '13pkarl13', 'ELLELEpup', 'TheIllusionist', 'Urz_Beruu', '하루하루', 'SuperLuckyHoarder', 'D14U_SHAN', 'pbl200902', '노을빛', 'maverick2061', 'BombasticNation'];
    const pick = (seed: number, top: number, decay: number): Array<{ nick: string; v: number }> =>
      Array.from({ length: 10 }, (_, i) => ({ nick: names[(seed + i * 7) % names.length]!, v: Math.round(top * decay ** i) }));
    return { caught: pick(1, 74_800, 0.83), best: pick(4, 2_400_000, 0.62), income: pick(9, 10.5e6, 0.7) };
  }

  private async refresh(): Promise<void> {
    if (this.app.api.mode === 'local') { this.draw(this.fakeBoard()); return; }
    try {
      const b = await this.app.api.rankTop();
      if (b) this.draw(b);
    } catch { /* 다음에 */ }
  }

  /** 닉네임 글자의 글꼴을 받은 뒤 그림 (안 받으면 한글이 기본 글꼴로 구워짐) */
  private draw(b: Board): void {
    const text = [...b.caught, ...b.best, ...b.income].map((r) => safeDisplayNick(r.nick) ?? '').join('') + '0123456789./KMB';
    void fontFor(text).then(() => this.paint(b));
  }

  private paint(b: Board): void {
    const top = b.income[0]?.nick ?? '';
    if (top !== this.app.topEarner) { this.app.topEarner = top; this.app.peers?.refreshTitles(); }
    for (const bd of this.boards) {
      const g = bd.canvas.getContext('2d')!;
      const W = bd.canvas.width, H = bd.canvas.height;
      // 참고작 랭킹판: 주황 테두리, 어두운 판, 색 머리띠, 1~3위 금·은·동 줄, 나머지 파란 줄
      g.fillStyle = '#ff9a1f'; g.fillRect(0, 0, W, H);
      g.fillStyle = '#1d2235'; g.fillRect(14, 14, W - 28, H - 28);
      g.fillStyle = bd.kind === 'caught' ? '#ffb020' : bd.kind === 'best' ? '#9b5cff' : '#4cc94a';
      g.fillRect(14, 14, W - 28, 70);
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.font = `40px ${fontFamily}`;
      g.lineWidth = 8; g.strokeStyle = '#2b3a67'; g.lineJoin = 'round';
      const title = t(`rank.${bd.kind}`);
      g.strokeText(title, W / 2, 48); g.fillStyle = '#fff'; g.fillText(title, W / 2, 48);
      const rows = b[bd.kind];
      g.font = `28px ${fontFamily}`;
      if (!rows.length) { g.fillStyle = '#c9ced8'; g.fillText(t('rank.empty'), W / 2, H / 2); }
      rows.slice(0, 10).forEach((r, i) => {
        const y = 110 + i * 38;
        g.fillStyle = i < 3 ? ['#f5b70a', '#c9ced8', '#d98b4a'][i]! : '#2f5fb8';
        g.beginPath(); g.roundRect(22, y - 16, W - 44, 32, 8); g.fill();
        g.textAlign = 'left';
        g.fillStyle = i < 3 ? '#1d2235' : '#ffffff';
        // 초당 수익 1등 = 칭호 '수익왕': 이름 앞 왕관
        const crown = bd.kind === 'income' && i === 0;
        if (crown) drawCrown(g, 30, y);
        g.fillStyle = i < 3 ? '#1d2235' : '#ffffff';
        g.fillText(`${i + 1}. ${safeDisplayNick(r.nick) || '???'}`, crown ? 64 : 28, y, crown ? 196 : 230);
        g.textAlign = 'right';
        g.fillText(bd.kind === 'best' ? `1/${formatNum(r.v)}` : formatNum(r.v), W - 28, y);
      });
      bd.tex.needsUpdate = true;
    }
  }
}
