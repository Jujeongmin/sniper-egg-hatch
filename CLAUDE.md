# 동물 저격왕 (Animal Sniper King)

- 이 폴더가 Verse8 원본. 원격 `gitlab` = `gitlab.verse8.io/anjshdkdl99/web-yayi`, 브랜치 `develop`. **작업이 끝날 때마다 `develop`에 푸시** (사용자 2026-12-02). 그다음 **게시할지 매번 사용자에게 묻는다** (사용자 2026-12-03 "물어봐 너가 끝날때마다"). 좋다고 하면 `verse8_deploy` (dryRun → 게시, `installCommand: npm ci`, `buildFrom: head`). 묻지 않고 게시하지 않는다.
- 토큰은 `.git/config`의 원격 주소에만. 문서·커밋·채팅에 쓰지 않는다.
- 푸시 전: `npm test`, `npm run typecheck`, `npm run build` 후 `dist/index.html`에 `GAME_SIZE_RESPONSE` 확인, 서버를 바꿨으면 `cd server && npx tsc -p . --noEmit`와 `npx -y @agent8/gameserver-node test`, `git ls-files -o -i --exclude-standard`로 무시된 런타임 에셋 없는지.
- 지우면 안 됨: `.agent8.lock`, `.env`, `index.html`의 `GAME_SIZE_RESPONSE` 스크립트, `src/main.ts` 맨 위 `import './storageFallback'`, `vite.config.ts`의 `base: './'`.
- 넣지 말 것: Verse8 템플릿의 Tailwind/PostCSS 설정, React 템플릿 코드.
- 개발 서버 포트 5173. 개발 서버에서 서버 연결이 안 되면 같은 서버 코드를 브라우저에서 돌리는 로컬 모드(`src/net/LocalServer.ts`)로 동작. 배포판은 로컬로 떨어지지 않는다.
- 설계: `docs/superpowers/specs/2026-12-02-dazepop-hunt-design.md`, 진행 기록: `.superpowers/sdd/m1/progress.md`(git 무시).
- 메모리 체크리스트(`~/.claude/web-game-memory-checklist.md`) 준수. 같은 이름 에셋 교체 금지(바꾸면 파일명 `_v2`).
- Verse8 도구 연결됨 (2026-12-03, 사용자 결정): 원격 `origin`도 같은 주소(도구가 `origin`을 봄). 커밋 검사 훅이 깔려서 커밋은 `verse8_checkpoint`로. Verse8 도구 규칙은 `AGENTS.md`. 웹 게시는 서버 파일(server.js)을 안 올려서, 서버를 바꿨으면 `verse8_deploy`(dryRun 먼저, 사용자 확인 후)로 게시해야 배포 서버가 바뀜.
