# SynapBridge Life · 검증 증적 및 AI 실행 경로별 범위 명세 (`hosting/VERIFICATION.md`)

## 1. AI 실행 경로별 검증 범위 분리 (Verification Provenance & Scope Separation)

본 저장소의 모든 자동화·수동 검증 증적은 실행 환경(Chrome 내장 Gemini Nano 가중치 유무 및 네트워크 연결 상태)에 따라 아래 **3가지 독립 검증 범위((A)·(B)·(C))**로 엄격히 분리되어 기록됩니다. 헤드리스 자동화 E2E(`verify-monitor.mjs`)가 내장 Gemini Nano 가중치를 직접 실행한 것처럼 오해되지 않도록 각 증적 파일의 검증 대상과 실제 코드 경로를 투명하게 구분합니다.

| 구분 | 검증 범위 및 실행 환경 | 실제 실행된 AI / 코드 경로 | 검증 대상 번들 (`SHA-256`) | 추적 증적 파일 (Repository Tracked) |
| :--- | :--- | :--- | :--- | :--- |
| **(A) 2026-11-22 / 11-23 Chrome Built-in Gemini Nano 실행 기록** | 데스크톱 Windows Chrome `157.0.8103.80` (`Prompt API` / 내장 Gemini Nano 로컬 가중치 활성 프로필 `signal-replay-nano-kBLLht`, 탭 오프라인 전환 `navigator.onLine = false`) | Stage 1 `firebase/ai` `InferenceMode.PREFER_ON_DEVICE` → **Chrome 내장 Gemini Nano 온디바이스 로컬 추론 (`InferenceSource.ON_DEVICE`, `source: "on_device"`)**, 외부 네트워크 요청 `0건` (초기 검증 빌드 범위) | • 초기 자립형 빌드 (`2026-11-22`): `d82f8950db76b366f37227cd2600dd36a737231d1c432e5364c9e5ea8e9a9732`<br>• 초기 UI 빌드 (`2026-11-22`): `6e22af1a2780eea62f6ce90171384d28568a3a989f6312aceb596ef4f4c30810`<br>• 초기 호스팅 프리뷰 (`2026-11-23`, `Release ff6efacc007fe010`): `index.html` `58b52e4df3d58b9bb480ff089655571f57d0b2adae8191a7608751e912da13d6`, `review.js` `c7e036e8d4bcb44c1816dd969c1e72ece6c35030b0eb3e35f24bd80ec00b70f7` | • [`../evidence/device.json`](../evidence/device.json) (`build: d82f8950...`, `source: "on_device"`)<br>• [`../evidence/ui.json`](../evidence/ui.json) (`build: 6e22af1a...`)<br>• [`../evidence/moment-on-device.png`](../evidence/moment-on-device.png) |
| **(B) 제출판 오프라인/헤드리스 자동화 E2E (`verify-monitor.mjs`)** | 헤드리스 Chromium `158.0.8127.37` (`npm run test:e2e` / `node verify-monitor.mjs`, 내장 Nano 가중치 미탑재 표준 클린룸 브라우저 환경) | 내장 Nano 가중치 추론이 아니라 **`src/local-ai.ts`의 로컬 규칙 기반 결정론적 대체 경로(Deterministic Privacy Fallback: `on_device_fallback` / `DETERMINISTIC_FACT_SHEET_ACTIVE` / `hybrid_local_router`)** + `verifiedClinicalFacts` 구조화 블록 + 12개 뷰포트(`1536×1024`~`320×568`) 레이아웃 + WCAG AA 명도비(`>= 4.5:1`) + 한/영 언어 순수성 + 10종 케이스 시계열·보정 전파 정합성 검증 (외부 네트워크 요청 `0건`) | • 현재 저장소 `HEAD` 자립형 번들 [`../SynapBridge.html`](../SynapBridge.html): **`f5c2533d95024486d2249d8a5327593ed02fac3b7e259658e73ad2d801e558de`** | • [`../evidence/monitor-e2e.json`](../evidence/monitor-e2e.json) (`"build": "f5c2533d95024486d2249d8a5327593ed02fac3b7e259658e73ad2d801e558de"`, `SynapBridge.html` 실제 파일 해시와 **100% 일치**) |
| **(C) 제출판 라이브 클라우드 실행 기록 (`hosting/verify.mjs ... cloud`)** | Windows Chrome `158.0.8127.37` + 라이브 HTTPS 호스팅 채널 (`synap-review-261126-a` · **`Release 30433d7b1b511ee4`**, 만료일 `2026-12-29T07:49:48Z`) | **Firebase App Check (`ReCaptchaEnterpriseProvider`, 토큰 교환 HTTP 200)** 인증 하에 Stage 1 `InferenceMode.PREFER_ON_DEVICE` 온디바이스 보호 게이트/폴백 및 **Stage 2 `InferenceMode.ONLY_IN_CLOUD` (`gemini-3.5-flash-lite`, HTTP 200 × 3회, `source: "in_cloud"`)** 4대 영역 맞춤형 리포트·3단 맥락 연동 상담 실호출 및 스냅샷 아카이빙 검증 | • 라이브 호스팅 `index.html` (`monitorSha256`): **`48d9aca4562f6c68767e3b8b102f33c5d2cc461a60c92660eb20b807418eabb0`**<br>• 라이브 호스팅 `/review-ai/review.js` (`aiHash`): **`e815ac0e397a9c0ce9ff7d3d56d0dcfb58c2ad75062200857a9a624aef0dabf3`** | • [`../evidence/live-cloud-30433d7b.json`](../evidence/live-cloud-30433d7b.json) (`release: "30433d7b1b511ee4"`, `monitorHash: "48d9aca4..."`, `aiHash: "e815ac0e..."`)<br>• [`../evidence/step4-live-cloud-educator-ko-1440.png`](../evidence/step4-live-cloud-educator-ko-1440.png)<br>• [`../evidence/step4-live-cloud-researcher-en-1440.png`](../evidence/step4-live-cloud-researcher-en-1440.png) |

---

## 2. 제출판 최종 릴리스 (`Release 30433d7b1b511ee4` & `SynapBridge.html` `f5c2533d...`) 상세 검증 결과

- **검증 일시:** 2026-11-29 KST
- **라이브 배포 채널 (`synap-review-261126-a`):** https://signal-replay-demo--synap-review-261126-a-mxr6xvvv.web.app (`Release 30433d7b1b511ee4`, 만료 시각 `2026-12-29T07:49:48.987526789Z` / `--expires 30d`)
- **자립형 오프라인 번들 ([`../SynapBridge.html`](../SynapBridge.html)):** `SHA-256: f5c2533d95024486d2249d8a5327593ed02fac3b7e259658e73ad2d801e558de`

| 검사 항목 | 검증 범위 | 실제 관측 및 해시 대조 결과 |
| :--- | :---: | :--- |
| **로컬 오프라인/헤드리스 E2E 및 WCAG AA 대비 (`verify-monitor.mjs`)** | **(B) 결정론적 폴백 & UI/데이터 E2E** | [`../SynapBridge.html`](../SynapBridge.html) (`SHA-256: f5c2533d95024486d2249d8a5327593ed02fac3b7e259658e73ad2d801e558de`)에서 12개 해상도(`320×568`~`1536×1024`) 가로 넘침 0건, Step 1~4 한/영 모든 버튼 WCAG AA(`>= 4.5:1`) 명도 대비 통과, `KO-03` Stage ③ 구간 대표 피크(`stage3SilenceThetaZ: 1.84`) 및 커스텀 슬라이더(`edaThresholdZ: 1.45`, `thetaThresholdZ: 1.5`) 전파 일치, Step 4 `verifiedClinicalFacts`(`verdict: "REFUSAL_RULED_OUT"`), 부모 탭 신경생리 전문용어(`Theta ERS`, `Alpha ERD`, `RMSSD`) 0건, 3단 상담 구조 검증 완료. ([`../evidence/monitor-e2e.json`](../evidence/monitor-e2e.json) 내 `"build"` 해시와 100% 일치) |
| **세 기기 리플레이 (`hosting/verify.mjs ... monitor`)** | **(C) 라이브 호스팅 정적 무결성** | 라이브 호스팅 `index.html` (`monitorSha256: 48d9aca4562f6c68767e3b8b102f33c5d2cc461a60c92660eb20b807418eabb0`)에서 11:05:55 검토 고정 → 11:06:25 두 합성 관찰 열람 → History 복원 → 탭 새로고침 복원 통과. 사용자 액션 전 외부 생성 요청 `0건`. ([`../evidence/live-cloud-30433d7b.json`](../evidence/live-cloud-30433d7b.json) `monitorVerification` 수록) |
| **App Check & Cloud Gemini 실호출 (`hosting/verify.mjs ... cloud`)** | **(C) 라이브 App Check & Cloud Gemini** | 최종 릴리스 `30433d7b1b511ee4` (`/review-ai/review.js` `aiHash: e815ac0e397a9c0ce9ff7d3d56d0dcfb58c2ad75062200857a9a624aef0dabf3`)에서 디버그 토큰 없이 reCAPTCHA Enterprise App Check 토큰 교환 HTTP 200 (`exchanges: [200, 200]`) 확인 후, ① `/review-ai/` 논문 비교 `generateContent` HTTP 200 (`in_cloud`, `gemini-3.5-flash-lite`) 및 ② 메인 앱 Step 4(`/#history`)에서 **`[하이브리드 AI 실시간 리포트 갱신]`** 및 상담 실행 시 `ONLY_IN_CLOUD`(`gemini-3.5-flash-lite`) 실호출 HTTP 200 (`generationHttp: [200, 200, 200]`, `step4LiveCloudVerified: true`, `step4ConsultationSource: "in_cloud"`)과 한/영 4대 영역 리포트·3단 상담 응답을 검증 완료. ([`../evidence/live-cloud-30433d7b.json`](../evidence/live-cloud-30433d7b.json) `cloudVerification` 수록) |

---

## 3. 버전 및 아티팩트 SHA-256 계보 (Artifact Lineage & Historical Archive)

코드 개선 단계별로 생성되었던 이전 릴리스 해시와 현재 저장소 `HEAD`에 커밋된 최종 파일 해시 간의 계보는 아래와 같습니다.

| 일자 (KST) | 마일스톤 / 릴리스 버전 | 자립형 `SynapBridge.html` `SHA-256` | 호스팅 `index.html` (`monitorSha256`) | 호스팅 `review.js` (`aiHash`) | 비고 및 대응 증적 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **2026-11-29 (최종 동결 `HEAD`)** | **Stage 1 `verifiedClinicalFacts` 가드 & Stage 2 4대 영역/3단 상담 프롬프트 고도화 (`Release 30433d7b1b511ee4`)** | **`f5c2533d95024486d2249d8a5327593ed02fac3b7e259658e73ad2d801e558de`** | **`48d9aca4562f6c68767e3b8b102f33c5d2cc461a60c92660eb20b807418eabb0`** | **`e815ac0e397a9c0ce9ff7d3d56d0dcfb58c2ad75062200857a9a624aef0dabf3`** | **현재 저장소 커밋 본문과 100% 일치** ([`../SynapBridge.html`](../SynapBridge.html), [`../evidence/monitor-e2e.json`](../evidence/monitor-e2e.json), [`../evidence/live-cloud-30433d7b.json`](../evidence/live-cloud-30433d7b.json)) |
| **2026-11-29 (직전 패치)** | 6대 런타임/데이터 정합성 버그 픽스 & 오픈소스 UI 문구 정화 (`Release c534bedc1d286dcf`) | `c31e7382ef108b7a49eb694c0dc3ef5ff8e30c669a9c463e389859312c42bd8e` | `26835218bf6e55e8428b22827fbd3445b9d6a408b0ad17502efe352aa43ddb31` | `e815ac0e397a9c0ce9ff7d3d56d0dcfb58c2ad75062200857a9a624aef0dabf3` | 클린룸 초기 이관 커밋(`e01fcef`) 시점의 스냅샷 (이후 `839fa02`에서 프롬프트 고도화로 갱신됨) |
| **2026-11-27 (아카이브)** | Hybrid AI V2 최초 통합 배포 (`Release cf6965ce07ccdb55`, 잠금 `5d794d9a29f68ca7`) | `8b0eb8dcde996c781bee283512c1a10499542774987852b31e802e9ded465b63` | `2b367ce2a7196b162198db7b96c70f8a0531cb681df5c5adee3e026b22b5e80e` | `e815ac0e397a9c0ce9ff7d3d56d0dcfb58c2ad75062200857a9a624aef0dabf3` | 11월 27일 V2 초기 아카이브 스냅샷 (과거 문서에 적혀 있던 `8b0eb8dc...` 해시의 출처) |
| **2026-11-23 (아카이브 · 범위 A)** | 초기 호스팅 프리뷰 (`synap-review-261123-a` · `Release ff6efacc007fe010`, Chrome `157.0.8103.80`) | — | `58b52e4df3d58b9bb480ff089655571f57d0b2adae8191a7608751e912da13d6` | `c7e036e8d4bcb44c1816dd969c1e72ece6c35030b0eb3e35f24bd80ec00b70f7` | 데스크톱 Chrome 157 내장 Gemini Nano(`on_device`) 오프라인 실기 검증 기록 |
| **2026-11-22 (아카이브 · 범위 A)** | 초기 자립형 V1 프로토타입 (`Chrome 157.0.8103.80` 내장 Nano 및 UI 검증) | • `device`: `d82f8950db76b366f37227cd2600dd36a737231d1c432e5364c9e5ea8e9a9732`<br>• `ui`: `6e22af1a2780eea62f6ce90171384d28568a3a989f6312aceb596ef4f4c30810` | — | — | [`../evidence/device.json`](../evidence/device.json) (`source: "on_device"`) 및 [`../evidence/ui.json`](../evidence/ui.json) 보존 기록 |

---

## 4. 2026-11-23 KST 초기 프리뷰 (`synap-review-261123-a`) Chrome Built-in Gemini Nano 실기 검증 아카이브 (범위 A)

2026-11-23 KST, Windows Chrome `157.0.8103.80` (`Prompt API` 및 영어 Gemini Nano 로컬 모델 활성 환경)에서 초기 프리뷰 릴리스 `ff6efacc007fe010` (`index.html` `SHA-256: 58b52e4df3d58b9bb480ff089655571f57d0b2adae8191a7608751e912da13d6`, `review.js` `SHA-256: c7e036e8d4bcb44c1816dd969c1e72ece6c35030b0eb3e35f24bd80ec00b70f7`) 및 자립형 V1 번들(`SHA-256: d82f8950db76b366f37227cd2600dd36a737231d1c432e5364c9e5ea8e9a9732`, [`../evidence/device.json`](../evidence/device.json))을 대상으로 수행한 온디바이스 가중치 추론 기록이다.

- **오프라인 Chrome 내장 Gemini Nano 추론 (`on_device`):** 영어 모델이 설치된 전용 Chrome 프로필(`signal-replay-nano-kBLLht`)에서 `LanguageModel.availability()` === `"available"`을 확인한 뒤, 열린 탭만 오프라인(`navigator.onLine = false`, 캐시 비활성)으로 전환해 `firebase/ai` `InferenceMode.PREFER_ON_DEVICE`를 호출했다. 외부 클라우드 요청 `0건` 상태에서 SDK 응답 출처 `InferenceSource.ON_DEVICE`(`source: "on_device"`)와 영어 2문장 응답 생성을 확인했다 ([`../evidence/device.json`](../evidence/device.json), [`../evidence/moment-on-device.png`](../evidence/moment-on-device.png)).
- **Chrome 158 업데이트 이후의 결정론적 폴백 보호:** 11월 25일 테스트 환경의 Chrome이 `158.0.8127.37`로 업데이트되면서 내장 모델 테이블이 `gemma4_cpu_model (0 MiB)` / `nano_v3_cpu_model`로 전환됨에 따라, 내장 Nano 가중치가 비활성화된 브라우저나 헤드리스 Chromium(`verify-monitor.mjs`)에서는 에러 없이 로컬 결정론적 보호 엔진(`on_device_fallback` / `DETERMINISTIC_FACT_SHEET_ACTIVE`) 또는 SDK 클라우드 폴백(`gemini-3.5-flash-lite`)이 작동하도록 설계되어 있다.

## 5. 재현 명령어

```powershell
# 1. (범위 B) 클린룸 저장소 고정 SynapBridge.html (SHA-256: f5c2533d...) 대상 헤드리스 E2E 검증 (결정론적 폴백 + 12 뷰포트 + WCAG AA)
npm run test:e2e

# 2. (범위 C) 라이브 호스팅 채널 (synap-review-261126-a · Release 30433d7b1b511ee4) 모니터 & Cloud Gemini 실호출 검증
Set-Location hosting
node verify.mjs synap-review-261126-a monitor
node verify.mjs synap-review-261126-a cloud
```
