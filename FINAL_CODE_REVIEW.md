# SynapBridge Life · 최종 코드리뷰 및 오픈소스 릴리스 감사 보고서 (`FINAL_CODE_REVIEW.md`)

- **감사 일시:** 2026-11-29 KST
- **최종 동결 릴리스 (`HEAD`):** **`Release 30433d7b1b511ee4`** (`--expires 30d` · 만료일 `2026-12-29T07:49:48Z`)
- **라이브 URL:** https://signal-replay-demo--synap-review-261126-a-mxr6xvvv.web.app/?ui=en (영문) / https://signal-replay-demo--synap-review-261126-a-mxr6xvvv.web.app/?ui=ko (국문)
- **현재 라이브 호스팅 번들 무결성 해시 (`monitorSha256` / `aiHash`):** `48d9aca4562f6c68767e3b8b102f33c5d2cc461a60c92660eb20b807418eabb0` / `e815ac0e397a9c0ce9ff7d3d56d0dcfb58c2ad75062200857a9a624aef0dabf3` ([`evidence/live-cloud-30433d7b.json`](evidence/live-cloud-30433d7b.json))
- **현재 저장소 자립형 오프라인 번들 해시 ([`SynapBridge.html`](SynapBridge.html)):** **`f5c2533d95024486d2249d8a5327593ed02fac3b7e259658e73ad2d801e558de`** ([`evidence/monitor-e2e.json`](evidence/monitor-e2e.json) `"build"` 필드와 **100% 일치**)
- **버전 계보 메모:** 직전 6대 버그 픽스 릴리스(`Release c534bedc1d286dcf`, `monitorSha256: 26835218bf6e55e8428b22827fbd3445b9d6a408b0ad17502efe352aa43ddb31`, `SynapBridge.html`: `c31e7382ef108b7a49eb694c0dc3ef5ff8e30c669a9c463e389859312c42bd8e`) 위에 Stage 1 `verifiedClinicalFacts` 환각 방지 가드 및 Stage 2 4대 영역/3단 상담 프롬프트 세밀화(`commit 839fa02`)가 반영되어 현재 `Release 30433d7b1b511ee4` 및 `SynapBridge.html`(`f5c2533d...`)로 최종 동결되었습니다. AI 실행 경로별 검증 범위((A) 2026-11-22/23 Chrome 157 내장 Gemini Nano `on_device` 기록, (B) 헤드리스 Chromium `verify-monitor.mjs` 결정론적 폴백 E2E, (C) 라이브 Cloud Gemini `gemini-3.5-flash-lite` 실호출)는 [`hosting/VERIFICATION.md`](hosting/VERIFICATION.md)에 분리 명세되어 있습니다.

---

## 1. 백엔드 런타임 및 아키텍처 무결성 감사 체크리스트

| 감사 항목 | 구현 파일 및 검증 위치 | 감사 결과 |
| :--- | :--- | :---: |
| **1. `firebase/ai` 공식 하이브리드 SDK 런타임 직결 (`InferenceMode.PREFER_ON_DEVICE` & `ONLY_IN_CLOUD`)** | `src/local-ai.ts` (`runHybridLiveReport`, `runContextualGeminiConsultation`): Stage 1 `InferenceMode.PREFER_ON_DEVICE` 및 Stage 2 `InferenceMode.ONLY_IN_CLOUD`(`gemini-3.5-flash-lite`) 실호출 유지. Stage 1/2 실제 실행 경로와 폴백 상태를 왜곡 없이 분리 표기 | **PASS** |
| **2. Step 1~4 전 구간 데이터 파이프라인 일관성 (`extractFiveStageTrajectory` & `calibrationSignature`)** | `src/data/case-profile-schema.ts`, `src/data/hybrid-model.ts`, `src/local-ai.ts`: Step 3 5단계 구간 대표 피크(`extractFiveStageTrajectory`)와 Step 2 전 채널 보정값(`calibrationSignature`)을 단일 소스로 통합하여 케이스 전환·커스텀 보정·동일 케이스 재보정 시 Step 1~4 배지, 차트, 리포트, 상담, JSON 패킷이 100% 일치함 | **PASS** |
| **3. 온디바이스 프라이버시 경계 (`freeTextStrippedOnDevice: true`) 및 PII 입력 가드** | 원시 1Hz 생체파형, 16kHz 아동 음성(`.wav`), 자유 서술 메모(`parentNote`)는 기기 외부 전송이 차단되며, 상담 입력창에 PII 제외 안내 placeholder 적용 | **PASS** |
| **4. Web Audio API 단일 `AudioContext` 수명주기 및 `requestAnimationFrame` 재생 제어 통합** | `src/components/CorpusBiosignalReplayer.tsx`: 전체 재생, 스테이지 카드 클릭, 음운 서브세그먼트 클릭을 `startPlaybackFrom`으로 통합하여 메인 `Stop Replay` 버튼과 `isPlaying` 상태가 일관되게 동작하며, 언마운트 시 `AudioContext.close()`로 하드웨어 오디오 컨텍스트 누수 방지 | **PASS** |
| **5. 모바일(`320px/375px`) 조작성 및 12개 뷰포트 반응형 무결성** | `src/style.css`: `<= 690px`에서 Step 2 `.cal-sliders` 1열 전환 및 슬라이더 `min-width: 76px` 보장, 하단 CTA 버튼 줄바꿈 허용으로 `320px` 뷰포트에서 슬라이더 폭 `>= 120px` 확보 및 가로 스크롤 넘침 `0건` 검증 | **PASS** |
| **6. 오픈소스 정식 제품 톤앤매너 정화 및 파비콘 내장** | UI 본문에서 심사용·공모전 메타 문구 및 내부 상수 노출을 전량 제거하고, `build.mjs`에 인라인 SVG 파비콘을 내장하여 콘솔 404 에러 원천 차단 | **PASS** |
