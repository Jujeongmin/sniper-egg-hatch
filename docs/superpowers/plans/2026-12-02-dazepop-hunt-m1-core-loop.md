# 동물 저격왕 (Animal Sniper King) — M1 핵심 루프 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 혼자 접속해도 끝까지 도는 핵심 루프: 훈련 → 사거리 → 지역 해금 → 사격장 저격 → 서버 뽑기 → 공개 연출 → 울타리 방치 수익 → 총·울타리 업그레이드 → 도감. 한/영 UI.

**Architecture:** 순수 시뮬레이션(`src/sim/*.ts`)을 클라이언트와 서버가 같이 import한다(Rush와 같은 방식: 서버가 `../../src/sim/*.ts` import). 게임 상태는 **서버 권위**: 모든 변경은 RPC로 하고 서버가 `$global.updateMyState`에 저장, 클라이언트는 응답 상태를 그린다. 클라이언트 렌더링·입력·캐릭터·브릭 인프라는 Dazepop Rush에서 복사해 줄인다.

**Tech Stack:** three.js 0.186, Vite 8, TypeScript 7, `@agent8/gameserver` 2.0.1(서버: `@agent8/gameserver-node`), `node --test`(TS 직접 실행), Verse8 MCP(`verse8_checkpoint`, `verse8_preview`).

**Spec:** `docs/superpowers/specs/2026-12-02-dazepop-hunt-design.md`

**마일스톤 분할 (이 문서는 M1만):**
- **M1 (이 계획)**: 핵심 루프 + 서버 권위 저장 + 한/영. 콘텐츠는 데이터 표 전체(지역 5 × 동물 6, 총 12)를 넣되 브릭 모델은 지역 1~2 동물 12종 + 총 3정까지.
- **M2**: 허브 멀티(방 8명, 기지 자리, 이웃 울타리 표시, 머리 위 초당 수익, 희귀 포획 배너, 랭킹 3종). Rush `src/net/*` 이식.
- **M3**: 수익화(리워드 광고 3종, VXShop 4종) + 나머지 브릭 모델(동물 18종, 총 9정) + 무료 상자 + 튜토리얼 + 경제 최종 밸런스 + 스토어 등록.

## Global Constraints

- 커밋은 `verse8_checkpoint`만. `git commit` / `bun run dev` / `vite` 직접 실행 금지. 화면 변경이 있는 태스크는 `verse8_preview`로 끝낸다. `--no-verify` 금지.
- 참고작 이름·동물 디자인·총 이름·UI 배치를 쓰지 않는다. 동물·총·지역 이름은 새로 짓는다.
- 뽑기 결과는 서버만 정한다. 클라이언트에 확률 표는 있어도(도감 표시용) 결과를 만들지 않는다.
- 재화는 코인 하나.
- 변이: 없음 / 은 x1.5 / 금 x3.
- 첫 포획 공개 연출까지 신규 유저 3분 이내. 무과금이 지역 1·2를 30분 안에 연다(M1 수치 목표, M3에서 재조정).
- UI 문자열은 전부 `t(key)` 경유, `ko`·`en` 둘 다 채운다. 기본 언어는 브라우저 언어(ko면 ko, 그 외 en).
- 메모리 체크리스트(`~/.claude/web-game-memory-checklist.md`): SkinnedMesh clone은 `skeleton.dispose()`, 브릭은 `BrickBatch` InstancedMesh(키트 지오메트리·머티리얼 dispose 금지), 이펙트 material 공유, 게임 루프 안에서 매 프레임 `new` 금지, React 없음.
- 9-slice 버튼·패널은 `~/.claude/nine-slice-checklist.md` 준수(Rush `ui/skin.css`가 이미 준수한 것을 그대로 가져온다).

## Review Focus

1. **공개 연출 도중 새로고침/끊김**: 포획은 이미 서버에 반영됨. 다시 접속하면 그 동물이 울타리(또는 대기 칸)에 정확히 한 번 있어야 한다. 사라지거나 두 번 생기면 안 된다. → Task 5 테스트 `shoot is idempotent per shotId`.
2. **울타리가 꽉 찬 상태에서 포획**: 잃어버리면 안 된다. 서버는 `pending`(대기 칸, 최대 1)에 넣고 클라이언트는 "교체 / 팔기" 선택을 띄운다. `pending`이 차 있으면 사격장 입장 거부. → Task 3·5 테스트.
3. **연타·매크로 발사**: 같은 세션에서 쿨다운(`SHOT_COOLDOWN_MS = 700`) 안의 두 번째 발사는 결과 없이 거부. 훈련 클릭도 서버가 경과 시간 × `TRAIN_MAX_CPS = 12`로 상한. → Task 4·5 테스트.
4. **클라이언트·서버 시계 차이**: 동물 위치는 서버가 준 `t0` 기준 경과 ms로만 계산하고, 서버 검증은 서버 수신 시각과 클라이언트가 보낸 `t`의 차가 `SHOT_T_SLACK_MS = 1500` 이내일 때만 허용. → Task 4 테스트.
5. **큰 숫자**: 총 가격·코인이 1e15를 넘어도 표시(`K, M, B, T, Qa, Qi, Sx`)와 저장(JSON number, 1e300 이하)이 깨지지 않는다. 오프라인 수익은 음수 경과·과거 시각에서 0, 상한 `OFFLINE_CAP_MS = 4h`. → Task 3 테스트.

---

## File Structure

```
Dazepop Hunt/                         (새 Verse8 프로젝트, Desktop)
  src/
    sim/                              순수 로직. 서버와 공유. DOM·three 금지
      rng.ts                          mulberry32, hashSeed
      content.ts                      RARITIES, SIZES, MUTATIONS, ZONES(5), ANIMALS(30), GUNS(12)
      state.ts                        GameState, newState, normalizeState
      econ.ts                         수익·훈련·해금·업그레이드·총 구매·오프라인·울타리 조작
      hunt.ts                         결정적 동물 경로, 행운 배율, 뽑기, 발사 검증
      format.ts                       큰 숫자 표시 (Rush 복사)
    net/
      NetClient.ts                    Rush 복사 (연결·타임아웃·로그)
      Api.ts                          서버 RPC 타입 래퍼
    core/  camera/  player/           Rush 복사 후 축소 (Stage3D, Controls, Joystick, FollowCamera, PlayerAvatar 등)
    world/kit.ts                      Rush 복사 (loadBricks, BrickBatch)
    models/
      brickModel.ts                   BrickModelDef → THREE.Group (BrickBatch 사용), 장난감식 애니메이션
      animals/<animalId>.json         브릭 배치 데이터
      guns/<gunId>.json
    game/
      GameApp.ts                      씬 전환(base ↔ range ↔ reveal), 상태 보관, RAF
      BaseScene.ts                    기지: 바닥, 울타리, 훈련 표적, 사격장 입구, 총 상점 가판대
      TrainingDummy.ts                클릭 → 발사 모션·숫자 팝업, 클릭 묶어 보내기
      PenView.ts                      울타리 칸에 동물 모델 배치·애니메이션
      RangeScene.ts                   협곡, 동물, 스코프 카메라, 줌, 발사
      Reveal.ts                       탄환 추적 → 주사위 → 알 실루엣·1/N → 등장 → 정보 카드
    ui/
      dom.ts Panel.ts FloatText.ts skin.css ui.css   Rush 복사
      Hud.ts                          코인, 초당 수익, 사거리, 다음 지역 진행바, 버튼(상점·도감)
      GunShop.ts  PenPanel.ts  DexPanel.ts  PendingPanel.ts  LangToggle.ts
    i18n/i18n.ts                      Rush 구조 유지, LANGS = ['ko','en'], 문자열 새로
    main.ts
  server/src/server.ts                RPC (Task 5)
  tests/sim/*.test.ts                 node --test
```

---

### Task 1: 프로젝트 생성과 Rush 인프라 이식

**Files:**
- Create: Verse8 새 프로젝트 `C:\Users\anjsh\OneDrive\Desktop\Dazepop Hunt`
- Copy from `Dazepop Rush`: `src/core/{Stage3D,Controls,Joystick,warmGpu}.ts`, `src/camera/FollowCamera.ts`, `src/player/*`, `src/config/characters.ts`, `src/world/kit.ts`, `src/net/NetClient.ts`, `src/i18n/i18n.ts`, `src/sim/format.ts`, `src/ui/{dom,Panel,FloatText}.ts`, `src/ui/{skin,ui}.css`, `src/dohyeon.css`, `public/assets/models/*_t1kq.glb` + `team-masks/` + `dead-eyes/`, `public/assets/kits/brick/`, `tests/sim/format.test.ts`
- Create: `src/main.ts`, `src/game/GameApp.ts`, `tests/smoke.test.ts`

**Interfaces:**
- Produces: `GameApp.start(): Promise<void>`; 화면에 선택 캐릭터가 브릭 바닥 위를 걸어 다님.

- [ ] **Step 1:** `verse8_bootstrap` → `verse8_new_project_start` / `verse8_new_project_confirm`로 Desktop에 `Dazepop Hunt` 생성(three 템플릿). 생성 결과 `AGENTS.md`를 끝까지 읽는다.
- [ ] **Step 2:** 위 목록 복사. `package.json` 의존성·스크립트를 Rush와 맞춘다(`test: node --test "tests/**/*.test.ts"`). 스펙 문서와 이 계획을 `docs/superpowers/`로 옮긴다.
- [ ] **Step 3:** 복사한 모듈에서 Rush 전용 의존(전투, 팀, 캡슐, 장난감, quests 등)을 끊는다. `i18n.ts`는 `LANGS = ['ko','en']`, 문자열 표를 비우고 `t()`·`applyLang()`·`setLang()`만 남긴다. `characters.ts`의 팀·봇·전투 스탯은 지운다.
- [ ] **Step 4:** `GameApp`: Stage3D + `loadBricks()` + 40×40 스터드 바닥 plate(`BrickBatch`) + 저장된 캐릭터(`loadSavedCharacter() ?? 'blue'`) + Controls/Joystick + FollowCamera.
- [ ] **Step 5:** Run: `npm run check && npm test` — Expected: 타입 에러 0, `format.test.ts`·`smoke.test.ts` PASS.
- [ ] **Step 6:** `verse8_preview` — Expected: 캐릭터가 PC(WASD)·모바일(조이스틱)로 브릭 바닥을 걷는다. 콘솔 에러 0.

### Task 2: 공유 데이터 — rng, content, state

**Files:**
- Create: `src/sim/rng.ts`, `src/sim/content.ts`, `src/sim/state.ts`
- Test: `tests/sim/rng.test.ts`, `tests/sim/content.test.ts`, `tests/sim/state.test.ts`

**Interfaces:**
- Produces:
  - `mulberry32(seed: number): () => number` (0 ≤ x < 1), `hashSeed(...parts: Array<string | number>): number` (uint32)
  - `type Rarity = 'common' | 'uncommon' | 'rare' | 'epic' | 'legendary' | 'mythic'`
  - `type Size = 'normal' | 'big' | 'huge' | 'colossal'`; `SIZES: Record<Size, { mult: number; weight: number }>` = normal {1, 0.85}, big {2, 0.12}, huge {5, 0.025}, colossal {15, 0.005}
  - `type Mutation = 'none' | 'silver' | 'gold'`; `MUTATIONS` = none {1, 0.88}, silver {1.5, 0.10}, gold {3, 0.02}
  - `interface ZoneDef { id: number; key: string; rangeNeed: number; distFrom: number; distTo: number }` — `ZONES` 5개, `rangeNeed` = [0, 750, 3000, 12000, 50000], 거리 구간은 연속(`distTo[i] == distFrom[i+1]`), `distFrom[0] = 20`
  - `interface AnimalDef { id: string; zone: number; rarity: Rarity; weight: number; income: number; model: string }` — `ANIMALS` 30개, 지역마다 6개, 지역 안 등급은 common, common, uncommon, rare, epic, legendary(지역 5의 마지막은 mythic)
  - `interface GunDef { id: string; rarity: Rarity; price: number; rangePerShot: number; maxZoom: number; model: string }` — `GUNS` 12개, `GUNS[0].price = 0`, 가격·rangePerShot 엄격 증가
  - `interface PenSlot { animal: string; size: Size; mutation: Mutation }`
  - `interface GameState { v: 1; coins: number; range: number; gun: number; gunsOwned: number[]; pen: PenSlot[]; penCap: number; fenceTier: number; pending: PenSlot | null; dex: Record<string, number>; char: string; lastSeen: number; shotIds: string[] }`
  - `newState(now: number): GameState` — coins 0, range 0, gun 0, gunsOwned [0], pen [], penCap 6, fenceTier 0, pending null
  - `normalizeState(raw: unknown, now: number): GameState` — 모르는 키 버림, 범위 밖 값은 기본값, 모르는 동물 id 슬롯 제거, `penCap`은 6..20, `shotIds` 최근 32개만
- `dex` 값 = 비트마스크: bit (sizeIndex*3 + mutationIndex), 12비트.

- [ ] **Step 1: 실패 테스트 작성**

```ts
// rng.test.ts
test('mulberry32 is deterministic', () => {
  const a = mulberry32(42), b = mulberry32(42);
  for (let i = 0; i < 5; i++) assert.equal(a(), b());
});
test('hashSeed differs by part', () => assert.notEqual(hashSeed('s', 1), hashSeed('s', 2)));
// content.test.ts
test('5 zones x 6 animals, 12 guns', () => {
  assert.equal(ZONES.length, 5); assert.equal(ANIMALS.length, 30); assert.equal(GUNS.length, 12);
  for (const z of ZONES) assert.equal(ANIMALS.filter(a => a.zone === z.id).length, 6);
});
test('zone distances are contiguous', () => { for (let i = 0; i < 4; i++) assert.equal(ZONES[i].distTo, ZONES[i + 1].distFrom); });
test('gun price and rangePerShot strictly increase', () => { for (let i = 1; i < 12; i++) { assert.ok(GUNS[i].price > GUNS[i-1].price); assert.ok(GUNS[i].rangePerShot > GUNS[i-1].rangePerShot); } });
test('animal ids unique and every model name set', () => assert.equal(new Set(ANIMALS.map(a => a.id)).size, 30));
// state.test.ts
test('normalize drops unknown animal and clamps penCap', () => {
  const s = normalizeState({ v: 1, coins: 5, pen: [{ animal: 'nope', size: 'big', mutation: 'none' }], penCap: 999 }, 0);
  assert.equal(s.pen.length, 0); assert.equal(s.penCap, 20); assert.equal(s.coins, 5);
});
test('normalize garbage -> newState', () => assert.deepEqual(normalizeState('x', 7), newState(7)));
test('normalize negative coins -> 0', () => assert.equal(normalizeState({ coins: -3 }, 0).coins, 0));
```

- [ ] **Step 2:** Run: `node --test tests/sim/` — Expected: FAIL (모듈 없음)
- [ ] **Step 3:** 세 파일 구현. 동물·총·지역 이름은 i18n 키(`animal.<id>`, `gun.<id>`, `zone.<key>`)로만 두고 이름 문자열은 Task 11에서 채운다. 동물 수익·weight·총 가격 수치는 Step 4 테스트를 만족하는 범위에서 자유롭게 정하되, 지역 1 common 동물 income ≈ 1/s, 지역마다 ×8 정도.
- [ ] **Step 4:** Run: `node --test tests/sim/` — Expected: PASS
- [ ] **Step 5:** `verse8_checkpoint` ("sim: content tables and state")

### Task 3: 경제 — 수익·훈련·해금·업그레이드·울타리

**Files:**
- Create: `src/sim/econ.ts`
- Test: `tests/sim/econ.test.ts`

**Interfaces:**
- Consumes: Task 2 전부
- Produces:
  - `slotIncome(slot: PenSlot, fenceTier: number): number` = animal.income × size.mult × mutation.mult × (1 + 0.25 × fenceTier)
  - `incomePerSec(s: GameState): number`
  - `TRAIN_MAX_CPS = 12`; `applyTraining(s, clicks: number, elapsedMs: number): { state: GameState; accepted: number }` — accepted = min(clicks, floor(elapsedMs/1000 × TRAIN_MAX_CPS)), range += accepted × GUNS[s.gun].rangePerShot
  - `zoneUnlocked(s, zone: number): boolean`, `maxZone(s): number`
  - `penCapCost(cap: number): number`, `fenceTierCost(tier: number): number` (둘 다 기하급수)
  - `type EconResult = { ok: true; state: GameState } | { ok: false; reason: 'coins' | 'owned' | 'max' | 'locked' | 'empty' | 'full' }`
  - `buyGun(s, i): EconResult`, `equipGun(s, i): EconResult`, `upgradePenCap(s): EconResult`, `upgradeFence(s): EconResult`
  - `placeCatch(s, slot: PenSlot): GameState` — 칸 남으면 pen에, 아니면 pending에
  - `resolvePending(s, action: { kind: 'replace'; index: number } | { kind: 'sell' }): EconResult`
  - `sellSlot(s, index): EconResult` — 판매가 = slotIncome × 60
  - `OFFLINE_CAP_MS = 4 * 3600_000`; `accrue(s, now): { state: GameState; gained: number }` — 경과 = clamp(now - lastSeen, 0, OFFLINE_CAP_MS), lastSeen = now

- [ ] **Step 1: 실패 테스트 작성** — 테스트 이름과 단언:
  - `training is capped by elapsed time`: clicks 100, elapsed 1000 → accepted 12, range = 12 × GUNS[0].rangePerShot
  - `training with zero/negative elapsed accepts 0`
  - `zone 2 unlocks at range 750`: range 749 → false, 750 → true
  - `buyGun rejects when poor and when owned`: reason 'coins' / 'owned'
  - `placeCatch goes to pending when pen full` 그리고 `pending sell gives slotIncome*60 coins and clears pending`
  - `replace puts pending into index and clears pending`
  - `accrue caps at 4h and ignores clock going backwards`: lastSeen = now + 1000 → gained 0; 10h → gained = incomePerSec × 14400
  - `gold colossal slot income = base * 15 * 3`
- [ ] **Step 2:** Run `node --test tests/sim/econ.test.ts` — Expected: FAIL
- [ ] **Step 3:** 구현. 모든 함수는 입력 상태를 바꾸지 않고 새 상태 반환(서버 `$lock` 안에서 쓰기 쉽게).
- [ ] **Step 4:** Run — Expected: PASS
- [ ] **Step 5:** `verse8_checkpoint` ("sim: economy")

### Task 4: 사냥 시뮬레이션 — 결정적 동물, 행운, 뽑기, 발사 검증

**Files:**
- Create: `src/sim/hunt.ts`
- Test: `tests/sim/hunt.test.ts`

**Interfaces:**
- Consumes: Task 2·3
- Produces:
  - `interface RangeSession { id: string; seed: number; t0: number; maxZone: number; lastShotAt: number }`
  - `ANIMALS_PER_ZONE_ON_FIELD = 4`, `SHOT_COOLDOWN_MS = 700`, `SHOT_T_SLACK_MS = 1500`, `SESSION_TTL_MS = 10 * 60_000`
  - `interface FieldAnimal { fid: string; zone: number; species: string; x: number; z: number; heading: number }`
  - `fieldAt(seed: number, maxZone: number, tMs: number): FieldAnimal[]` — 열린 지역마다 4마리. 각 개체: `hashSeed(seed, zone, k, epoch)`로 종(지역 안 weight 비례)·경로 결정. `epoch = floor(tMs / 20000)`(20초마다 새 개체로 교체, fid = `${zone}-${k}-${epoch}`). 경로 = 지역 거리 구간 안 두 점 사이 왕복, x는 협곡 폭 ±12. 거리 = z.
  - `luckMult(distance: number): number` = max(1, round(1 + (distance - 20) / 40)) (거리 20 → x1, 1420 → x36 정도)
  - `rollCatch(rng: () => number, species: string, luck: number): { slot: PenSlot; oneIn: number }` — 종은 이미 정해짐(맞힌 동물). 크기·변이를 뽑을 때 행운이 희귀 쪽 weight를 곱한다: 희귀 weight × luck^0.5. `oneIn` = 1 / (지역 안 종 확률 × 크기 확률 × 변이 확률), 정수 반올림
  - `type ShotCheck = { ok: true; animal: FieldAnimal; distance: number } | { ok: false; reason: 'session' | 'cooldown' | 'time' | 'gone' | 'range' }`
  - `checkShot(sess: RangeSession, fid: string, tClient: number, nowServer: number, range: number): ShotCheck` — 세션 만료, 쿨다운, |(nowServer - sess.t0) - tClient| > SLACK, 그 시각 fieldAt에 fid 없음, distance > range 순서로 거부

- [ ] **Step 1: 실패 테스트 작성** — 이름과 단언:
  - `fieldAt is deterministic`: 같은 (seed, maxZone, t) → deepEqual
  - `fieldAt spawns 4 per unlocked zone`: maxZone 2 → length 8, 모든 z가 해당 지역 [distFrom, distTo]
  - `luckMult grows with distance`: luckMult(20) = 1, luckMult(1420) ≥ 30, 단조 증가
  - `rollCatch with luck 1 matches base odds roughly`: 20000회, gold 비율 0.02 ± 0.005
  - `higher luck raises rare size/mutation rate`: luck 36의 gold 비율 > luck 1의 gold 비율 × 3
  - `checkShot rejects cooldown`: lastShotAt = now - 300 → 'cooldown'
  - `checkShot rejects time skew > 1500ms` → 'time'
  - `checkShot rejects out of range`: range < distance → 'range'
  - `checkShot rejects animal from another epoch` → 'gone'
  - `checkShot accepts valid shot`
- [ ] **Step 2:** Run `node --test tests/sim/hunt.test.ts` — Expected: FAIL
- [ ] **Step 3:** 구현. `fieldAt`은 클라이언트가 매 프레임 부르므로 out 배열 재사용 버전 `fieldAtInto(out: FieldAnimal[], seed, maxZone, tMs): number`도 내보내고(메모리 체크리스트), `fieldAt`은 테스트·서버용 래퍼.
- [ ] **Step 4:** Run — Expected: PASS
- [ ] **Step 5:** `verse8_checkpoint` ("sim: deterministic field and catch roll")

### Task 5: 서버 RPC (서버 권위 상태)

**Files:**
- Modify: `server/src/server.ts`
- Create: `src/net/Api.ts`
- Test: `server/test/hunt.test.ts` (gameserver-node test 형식, Rush `server/test` 참고)

**Interfaces:**
- Consumes: Task 2~4
- Produces (전부 `$lock(\`save:${account}\`)` 안에서 읽기 → 순수 함수 → `updateMyState({ save })`):
  - `load(): { state: GameState; now: number; offlineGained: number }` — 없으면 newState, accrue 적용
  - `train(clicks: number): { state; accepted: number }` — elapsed = now - 마지막 train 시각(myState.trainAt)
  - `rangeEnter(): { ok: true; session: { id; seed; t0; maxZone } } | { ok: false; reason: 'pending' }` — 세션은 myState.range에 저장(하나만)
  - `shoot(shotId: string, fid: string, t: number): { ok: true; slot: PenSlot; oneIn: number; luck: number; distance: number; state } | { ok: false; reason }` — `shotId`가 `state.shotIds`에 있으면 저장된 결과 재반환(멱등), 아니면 checkShot → `mulberry32(hashSeed(seed, shotId, now))`로 rollCatch → placeCatch → dex 비트 기록 → coins accrue
  - `buyGun(i)`, `equipGun(i)`, `upgradePen()`, `upgradeFence()`, `sell(index)`, `resolvePending(action)`, `setChar(id)` → `{ ok; reason?; state }`
  - 클라이언트 `Api`: 같은 이름 메서드, `NetClient` 경유, 응답 `state`는 `normalizeState`로 한 번 더 통과. `export type ShootOk = { ok: true; slot: PenSlot; oneIn: number; luck: number; distance: number; state: GameState }` (Task 8·9가 사용)
- 마지막 결과 재반환용으로 myState.lastShot = { shotId, result } 하나만 저장

- [ ] **Step 1: 실패 테스트 작성** — 이름과 단언:
  - `shoot is idempotent per shotId`: 같은 shotId 두 번 → 같은 slot, pen 길이 1 증가만
  - `rangeEnter refused while pending`
  - `train rejects burst above 12 cps`
  - `buyGun deducts coins server-side` (클라이언트가 보낸 값 없이)
- [ ] **Step 2:** Run `cd server && npm test` — Expected: FAIL
- [ ] **Step 3:** 구현. 인자 검증: 숫자는 `Number.isFinite`, 문자열 길이 ≤ 64, 그 외 `{ ok:false, reason:'bad' }`.
- [ ] **Step 4:** Run `cd server && npm test && npm run build` — Expected: PASS, 빌드 성공
- [ ] **Step 5:** `verse8_checkpoint` ("server: authoritative hunt RPCs")

### Task 6: 브릭 모델 시스템 + M1 모델 15개

**Files:**
- Create: `src/models/brickModel.ts`, `src/models/animals/*.json`(지역 1·2의 12종), `src/models/guns/*.json`(GUNS 0~2)
- Create: `viewer.html` + `src/models/viewer.ts` (개발용: 모델 하나씩 돌려 보기)
- Test: `tests/models/brickModel.test.ts`

**Interfaces:**
- Produces:
  - `interface BrickModelDef { id: string; parts: Array<{ brick: BrickName; x: number; y: number; z: number; rotY?: 0 | 1 | 2 | 3; color: string; group?: 'body' | 'legFL' | 'legFR' | 'legBL' | 'legBR' | 'head' | 'tail' }> }` (좌표 = 스터드 단위 정수)
  - `validateModel(def): string[]` (빈 배열 = OK): 좌표 정수, 색 `#rrggbb`, 브릭 이름 유효, parts 1..400
  - `buildModel(def, kit): BrickModel` — group별 `BrickBatch` → 하위 Group, `BrickModel = { root: THREE.Group; animate(dtSec: number, moving: boolean): void; dispose(): void }`. 동물 움직임: 걸을 때 몸 통통 튀기(y 사인), 다리 그룹 앞뒤 흔들기, 꼬리 흔들기. `dispose`는 InstancedMesh만 정리(키트 지오메트리·머티리얼 공유, dispose 금지 — 주석으로 표시).
  - `loadModelDef(path: string): Promise<BrickModelDef>` — 캐시

- [ ] **Step 1:** 테스트: `every model json validates` (폴더의 모든 json에 `validateModel` → []), `every M1 animal/gun in content has a json` (지역 1·2 동물 12 + 총 3).
- [ ] **Step 2:** Run — Expected: FAIL
- [ ] **Step 3:** `brickModel.ts` 구현 후 모델 15개 작성. 디자인은 데이즈팝 톤의 귀엽고 둥근 장난감. 참고작 동물 디자인을 따라 하지 않는다. 각 모델을 `viewer.html`에서 보고 다듬는다.
- [ ] **Step 4:** Run `npm test && npm run check` — Expected: PASS
- [ ] **Step 5:** `verse8_preview` — viewer에서 15개 확인. `verse8_checkpoint`.

### Task 7: 기지 씬 + 훈련 + HUD

**Files:**
- Create: `src/game/BaseScene.ts`, `src/game/TrainingDummy.ts`, `src/ui/Hud.ts`
- Modify: `src/game/GameApp.ts`

**Interfaces:**
- Consumes: `Api.load/train`, `BrickBatch`, `buildModel`
- Produces: `GameApp.state: GameState`(마지막 서버 응답), `GameApp.setState(s)` → HUD·PenView 갱신 이벤트. `BaseScene` 위치 상수: 표적, 사격장 입구, 총 상점 가판대, 울타리 영역(`BASE_LAYOUT`).

- [ ] **Step 1:** 기지 배치를 브릭으로: 바닥, 울타리 칸(penCap 만큼 칸 표시), 훈련 표적(브릭 허수아비), 사격장 입구 아치, 총 상점 가판대. 전부 정적 `BrickBatch` 하나로.
- [ ] **Step 2:** 훈련: 표적 근처(반경 6)에서 클릭/탭 → 캐릭터 발사 모션 + `+N` FloatText 즉시(낙관적 표시), 클릭 수를 모아 1초마다 `Api.train(n)`. 응답 range로 보정.
- [ ] **Step 3:** HUD: 코인(format), 초당 수익, 사거리, "다음 지역: <이름> range/need" 진행바, 상점·도감 버튼. 1초마다 로컬에서 코인 증가 표시(incomePerSec), 서버 응답 오면 맞춤.
- [ ] **Step 4:** Run `npm run check` — Expected: 0 errors.
- [ ] **Step 5:** `verse8_preview` — Expected: 접속 → 표적 클릭 시 사거리가 오르고, 새로고침해도 유지. 750 도달 시 "새 지역 해금" 배너. `verse8_checkpoint`.

### Task 8: 사격장 씬 — 스코프, 줌, 발사

**Files:**
- Create: `src/game/RangeScene.ts`
- Modify: `src/game/GameApp.ts`

**Interfaces:**
- Consumes: `Api.rangeEnter/shoot`, `fieldAtInto`, `luckMult`, `buildModel`, `ZONES`
- Produces: `RangeScene.onCatch(cb: (res: ShootOk) => void)`, `RangeScene.exit()`

- [ ] **Step 1:** 입구에 들어서면 `Api.rangeEnter()`. 거부('pending')면 PendingPanel(Task 10)을 먼저 띄운다. 성공 시 사격장 씬 로드: 긴 브릭 협곡(지역별 바닥색·장식), 열린 지역 끝에 "최대 사거리" 선, 잠긴 지역은 안개.
- [ ] **Step 2:** 동물: 매 프레임 `fieldAtInto(out, seed, maxZone, now - t0 + clockOffset)`. fid별 모델을 풀에서 재사용(epoch 바뀌면 같은 지역 슬롯 모델을 종만 바꿔 재사용, 종이 바뀌면 이전 모델 dispose).
- [ ] **Step 3:** 1인칭 스코프: PC 마우스 조준(포인터 락), 휠·W/S 줌(1×..GUNS[gun].maxZoom), 클릭 발사. 모바일: 드래그 조준, 오른쪽 줌 슬라이더, 발사 버튼. 크로스헤어 아래 대상 거리 표시. 사거리 밖 대상은 "너무 멂"(발사 안 함).
- [ ] **Step 4:** 발사: 레이캐스트로 맞힌 fid → `shotId = crypto.randomUUID()` → `Api.shoot`. 실패 reason별 짧은 문구(쿨다운은 무시). 성공 → Reveal(Task 9). 나가기 버튼.
- [ ] **Step 5:** `verse8_preview` — Expected: 지역 1 동물이 걸어 다니고, 맞히면 결과가 오고, 사거리 밖은 "너무 멂". `verse8_checkpoint`.

### Task 9: 공개 연출

**Files:**
- Create: `src/game/Reveal.ts`

**Interfaces:**
- Consumes: 서버 `shoot` 결과 `{ slot, oneIn, luck, distance }`, `buildModel`
- Produces: `playReveal(ctx, result): Promise<void>` (클릭으로 끝남)

- [ ] **Step 1:** 순서와 시간: 탄환 추적 슬로모(카메라가 탄환을 따라 대상까지, 0.9s) → 화면 정지 + 주사위 두 개가 굴러 `행운 x{luck}` (0.8s) → 브릭 알 실루엣(동물 등급 색 테두리) + `1/{oneIn}` 카운트업(0.8s, 1/1000 이상이면 1.6s + 화면 흔들림) → 알이 브릭 조각으로 터지며(브릭 파티클 InstancedMesh 하나, material 공유) 동물 등장 → 카드: 이름, 등급, 크기 배지, 변이(은/금 셰이더 틴트), `+{income}/s` → "탭해서 계속".
- [ ] **Step 2:** 전설 이상: 배경 방사선 + 길게. 연출 중 입력 무시(계속 버튼만).
- [ ] **Step 3:** 끝나면 사격장으로 돌아감. 새로고침 중이었다면 서버 상태에 이미 반영됨(Review Focus 1)을 브라우저로 확인: 연출 중 새로고침 → 울타리에 1마리.
- [ ] **Step 4:** `verse8_preview` — Expected: 첫 포획까지 신규 유저 3분 이내(타이머로 직접 잰다). `verse8_checkpoint`.

### Task 10: 울타리·방치 수익·총 상점·업그레이드·대기 칸

**Files:**
- Create: `src/game/PenView.ts`, `src/ui/GunShop.ts`, `src/ui/PenPanel.ts`, `src/ui/PendingPanel.ts`

**Interfaces:**
- Consumes: `Api.buyGun/equipGun/upgradePen/upgradeFence/sell/resolvePending`, `slotIncome`, `penCapCost`, `fenceTierCost`

- [ ] **Step 1:** PenView: pen 슬롯마다 동물 모델을 칸에 배치, 칸 안에서 어슬렁(animate). 머리 위 작은 `+N/s`. 변경분만 갱신(슬롯 key 비교).
- [ ] **Step 2:** PenPanel(울타리 클릭): 칸 목록(동물, 크기, 변이, 수익, 팔기), 칸 늘리기 가격, 울타리 등급 올리기 가격.
- [ ] **Step 3:** GunShop(가판대 근처 클릭): 12정 가로 스크롤 카드(등급 색, 브릭 총 미리보기 아이콘, 발당 사거리, 최대 줌, 가격 / 장착 / 장착중). M1 모델 없는 총은 실루엣 아이콘.
- [ ] **Step 4:** PendingPanel: "울타리가 꽉 찼어요" + 새 동물 카드 + 교체할 칸 고르기 / 팔기.
- [ ] **Step 5:** `verse8_preview` — Expected: 포획 → 울타리에 등장 → 코인이 초당 오름 → 총 구매·장착 후 훈련 증가량 변화 → 꽉 찬 상태 포획 시 대기 칸 처리. `verse8_checkpoint`.

### Task 11: 도감 + 한/영 문자열 완성

**Files:**
- Create: `src/ui/DexPanel.ts`, `src/ui/LangToggle.ts`
- Modify: `src/i18n/i18n.ts`
- Test: `tests/i18n.test.ts`

- [ ] **Step 1:** 테스트 `every key has ko and en non-empty` 그리고 `every animal/gun/zone has a name key` (content의 id 전부에 대해 `animal.<id>` 등 존재).
- [ ] **Step 2:** Run — Expected: FAIL
- [ ] **Step 3:** 문자열 채우기: 지역 5 이름, 동물 30 이름, 총 12 이름(전부 새로 지음, 데이즈팝 톤), UI 문구 전부. 
- [ ] **Step 4:** DexPanel: 지역 탭 → 동물 6칸(못 잡은 건 실루엣), 각 동물의 크기 4 × 변이 3 격자(dex 비트), 기본 확률 표시. LangToggle: 설정에 ko/en 전환(`setLang` 후 UI 다시 그림).
- [ ] **Step 5:** Run `npm test && npm run check` — Expected: PASS
- [ ] **Step 6:** `verse8_preview` — 영어/한국어 전환 확인. `verse8_checkpoint`.

### Task 12: 검증 — 성능·메모리·루프 시간

- [ ] **Step 1:** 메모리 강제 재현: 개발용 `?leaktest=1`에서 사격장 입장 → 동물 epoch 10회 강제 진행 → 퇴장, 이걸 10번 반복. 시작/끝 `renderer.info.memory.geometries/textures`, `info.programs.length` 출력. Expected: 시작 값으로 복귀(차이 0).
- [ ] **Step 2:** 모바일 프리셋(375×812)에서 기지·사격장 각각 draw call(`renderer.info.render.calls`) 기록. Expected: 기지 ≤ 120, 사격장 ≤ 150.
- [ ] **Step 3:** 새 계정으로 처음부터: 첫 포획 공개까지 시간 ≤ 3분, 지역 2 해금까지 시간 기록(목표 ≤ 30분, 넘으면 Task 3 수치 조정 후 재측정).
- [ ] **Step 4:** Review Focus 5개를 브라우저에서 직접 한 번씩 재현해서 기대 동작 확인.
- [ ] **Step 5:** `verse8_checkpoint` ("M1 verified") 후 사용자에게 결과 보고.
