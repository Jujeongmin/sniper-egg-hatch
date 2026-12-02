import { defineConfig, type Plugin } from 'vite';

/**
 * 빌드 번호 (빌드할 때마다 다름): 게임에 박아 두고(__BUILD_ID__) dist/version.json에도 씀.
 * 접속 중인 게임이 version.json을 가끔 받아 보고 다르면 "업데이트됐어요 · 재접속" 창을 띄움 (src/ui/UpdateNotice.ts, 사용자 2026-12-01)
 */
const BUILD_ID = Date.now().toString(36);
const versionFile = (): Plugin => ({
  name: 'dazepop-hunt-version',
  apply: 'build',
  generateBundle() {
    this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify({ id: BUILD_ID }) });
  },
});

export default defineConfig({
  // Verse8 등 하위 경로 배포를 위해 상대 경로로 빌드
  base: './',
  server: { port: 5173, strictPort: true },
  build: { target: 'es2022' },
  define: { __BUILD_ID__: JSON.stringify(BUILD_ID) },
  plugins: [versionFile()],
  // PostCSS 설정 파일을 찾지 않음 (Verse8 템플릿의 Tailwind/PostCSS를 쓰지 않음, 남은 파일 때문에 CSS가 깨지지 않게)
  css: { postcss: {} },
});
