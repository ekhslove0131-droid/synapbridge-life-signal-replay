# SynapBridge Life · 최종 코드리뷰 및 오픈소스 릴리스 감사 보고서 (`FINAL_CODE_REVIEW.md`)

- **감사 일시:** 2026-11-29 KST
- **최종 릴리스:** `Release c534bedc1d286dcf` (`--expires 30d` · 만료일 `2026-12-29T02:19:14Z`)
- **라이브 URL:** https://signal-replay-demo--synap-review-261126-a-mxr6xvvv.web.app/?ui=en (영문) / https://signal-replay-demo--synap-review-261126-a-mxr6xvvv.web.app/?ui=ko (국문)
- **번들 무결성 해시 (`monitorSha256`):** `26835218bf6e55e8428b22827fbd3445b9d6a408b0ad17502efe352aa43ddb31`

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
