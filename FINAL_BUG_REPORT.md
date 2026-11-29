# SynapBridge Life · 최종 버그리포트 및 결함 제거 검증서 (`FINAL_BUG_REPORT.md`)

- **감사 일시:** 2026-11-29 KST
- **대상 릴리스:** `Release c534bedc1d286dcf` (`https://signal-replay-demo--synap-review-261126-a-mxr6xvvv.web.app`, 만료일 `2026-12-29T02:19:14Z` / `--expires 30d`)
- **번들 무결성 해시 (`monitorSha256`):** `26835218bf6e55e8428b22827fbd3445b9d6a408b0ad17502efe352aa43ddb31`
- **자립형 오프라인 번들 해시 (`SynapBridge.html`):** `c31e7382ef108b7a49eb694c0dc3ef5ff8e30c669a9c463e389859312c42bd8e`
- **최종 판정:** **잔존 P0 = 0건 / 잔존 P1 = 0건 / 잔존 P2 = 0건 (최종 오픈소스 릴리스 승인)**

---

## 1. 독립 감사(CR·BR·E2E) 6대 런타임/데이터 정합성 결함 패치 내역

| ID | 등급 | 발견 영역 | 원인 및 현상 | 수정 조치 및 재검증 결과 | 상태 |
| :--- | :---: | :--- | :--- | :--- | :---: |
| **BUG-01** | **P0** | `src/data/case-profile-schema.ts`, `src/local-ai.ts` (`buildSanitizedContextPacket`) | Step 3 시계열(`0.5s` 간격)에서 `series.find((p) => p.tSec === 1.25)`가 일치점을 찾지 못해 `series[5]`(`tSec = -0.5s`, 자극 전 기저 구간)로 폴백됨. 그 결과 `KO-03` 등에서 Step 3 화면은 `③ 1.8초 침묵 세타 +1.84z`를 표시하는 반면 Step 4 리포트·상담 패킷에는 `+0.56z`가 전달됨 | `case-profile-schema.ts`에 단일 구간 대표 피크 추출 함수 `extractFiveStageTrajectory(series, edaThreshold)` 및 보간 함수 `interpolateSeriesAt(series, tSec)`를 공용화하여 Step 3, 정량 검증 표 B, Step 4 리포트·상담 패킷이 동일한 5단계 대표 피크(`KO-03` `stage3SilenceThetaZ: 1.84`)를 참조하도록 일원화 | **해결 완료 (Verified)** |
| **BUG-02** | **P0** | `src/App.tsx`, `src/data/hybrid-model.ts`, `src/components/CorpusBiosignalReplayer.tsx` | ① 케이스 전환(`handleSelectCase`) 시 수면·피로·소음 변인을 케이스 고유 프로필(`KO-03` 등 `normal_8h`)이 아닌 `under_6h`로 일괄 덮어씀. ② Step 2에서 `T_i`, `w_i` 수동 조절 시 상단 전달 배지(`.slim-carry-chip`), Step 2 어댑터 4칩 카드, Step 4 맥락 배너·JSON 미리보기에 모든 센서 보정값이 즉시 동기화되지 않고, 동일 케이스 재보정 및 타 케이스 전환 시 이전 리포트/상담 응답과 Firestore `docId`가 잔존함 | `handleSelectCase` 및 기본값 복원 시 `CASE_PROFILE_STORE[caseId].metadata.dailyModifiers`를 로드하고, `buildCarryOverSummary`에 전 채널 보정값(`eda`, `hr`, `theta`, `beta`, `alpha`, `rmssd`, `motion`)과 결정론적 `calibrationSignature`를 도입. `calibrationSignature` 변경 시 상단 배지·Step 2 4칩·Step 4 배너/JSON이 즉시 갱신되며 이전 리포트 캐시(`liveReport`), 상담 응답(`consultResult`), 입력창(`consultQuestion`), `firestoreSyncState.docId`가 즉시 초기화·동기화됨 | **해결 완료 (Verified)** |
| **BUG-03** | **P1** | `src/data/case-profile-schema.ts`, `src/App.tsx` | ① Step 3 오디오 재생 종료(`tSec = +9.0s`) 시점의 시계열 `cumulativeStressScore`(예: `EN-01/KO-01` `88`)가 케이스 메타데이터의 `postTurnScore0to100`(`99`)과 불일치. ② Step 1 하단 안내 문구에 오후 언어 세션이 `11:06`으로 오기재됨 | `generateLiteratureAlignedSeries`의 `+9.0s` 종점 점수를 각 아키타입의 `postTurnScore0to100`(`99`, `25`, `30`, `26`, `93`)과 100% 일치시키고, Step 1 안내 문구 및 Step 3 태그를 `오후 14:15 언어 세션` (`14:08–14:18 KST`)으로 교정 | **해결 완료 (Verified)** |
| **BUG-04** | **P1** | `src/local-ai.ts`, `src/App.tsx` (`.report-exec-status-pill`) | ① `runHybridLiveReport`에서 Stage 1 온디바이스 호출 미실행 시에도 Stage 2 클라우드 성공 시 Stage 1 라벨까지 `"Cloud Auto-Fallback"`으로 덮어씀. ② 오프라인/로컬 폴백 시에도 상태 배지가 `"✓ Cloud Gemini 생성 완료 · Firestore 저장됨"`으로 고정 표시됨. ③ JSON 문자열 배열 파싱 시 `typeof === "string"` 가드 누락 | Stage 1(`on_device` / 클라우드 폴백 / 기기 내장 보호 엔진)과 Stage 2 실행 소스를 독립 기록하고, `.report-exec-status-pill`을 **생성 소스**(`Cloud Gemini 생성 완료` / `온디바이스 Nano 생성 완료` / `오프라인 기본 템플릿`)와 **저장 상태**(`Firestore 동기화됨` / `기기 로컬 저장됨`)의 직교 조합으로 분리. 모든 문자열/체크리스트 매핑에 `safeEn`/`safeKo`/`safeChecklist`(`typeof === "string"`) 가드 적용 | **해결 완료 (Verified)** |
| **BUG-05** | **P1** | `src/components/CorpusBiosignalReplayer.tsx` | ① Step 3 스테이지 카드(`①`~`⑤`)나 음운 서브세그먼트 칩 클릭 시 오디오만 재생되고 `isPlaying` 및 메인 `Stop Replay` 버튼과 연동되지 않아 재생 중 정지가 불가능하고 커서가 이동하지 않음. ② `AudioContext` 언마운트 정리 누락 | 전체 재생, 스테이지 카드 클릭(`jumpToStage`), 음운 칩 클릭(`seekToTime`)을 `startPlaybackFrom(targetSec, holdInitialMs)` + `requestAnimationFrame` 루프로 통합하여 언제든 메인 `Stop Replay`(`동기화 재생 정지`) 버튼으로 즉시 정지 가능하게 하고, 단일 `AudioContext` 인스턴스를 재사용 후 언마운트 시 `.close()` 호출 | **해결 완료 (Verified)** |
| **BUG-06** | **P2** | `src/style.css`, `build.mjs` | ① 모바일(`320px/375px`) Step 2에서 `.cal-sliders` 2열 그리드로 인해 `<input type="range">` 폭이 `0px`로 수축하고 하단 CTA 버튼이 잘림. ② 인라인 파비콘 누락 | `.cal-sliders input[type="range"]`에 `min-width: 76px` 부여 및 `@media (max-width: 690px)`에서 `.cal-sliders { grid-template-columns: 1fr }`, CTA 버튼 `white-space: normal; max-width: 100%` 적용 (`320px`에서 모든 슬라이더 폭 `>= 120px`, 문서 가로 넘침 `0px` 검증). `build.mjs`에 인라인 SVG `<link rel="icon">` 추가 | **해결 완료 (Verified)** |

---

## 2. 오픈소스 정식 제품 UI 문구 정화 검증
- 한/영 UI 전체에서 공모전·심사 타깃 메타 문구(`Judge Default`, `Primary Judge`, `심사 기본값`, `#BuildHybridAI 2026`)를 전량 제거하고 `Representative Case` / `대표 사례`로 정화 (`verify-monitor.mjs` 및 `hosting/verify.mjs`에서 정규식 `0건` 자동 검증).
- 상단 상태 바 및 Step 3·4 본문 설명에 노출되던 내부 상수명·합성 레시피(`PREFER_ON_DEVICE`, `ONLY_IN_CLOUD`, `freeTextStrippedOnDevice=true`, `Microsoft Ana Neural... Zero-Crossing Phoneme Splicing`)를 사용자 친화적 제품 용어(`온디바이스 보호 게이트`, `클라우드 AI 리포트`, `합성 발화 샘플 · 16kHz Mono PCM`)로 정화하되, 연구단 탭의 `.json-vector-preview` 기술 스키마 필드는 그대로 보존.
- Step 4 상담 입력창 placeholder에 `"아동 실명 등 개인식별정보를 제외하고 질문해 주세요"` / `"Ask without entering real child names or PII"` 안내 문구 반영.
