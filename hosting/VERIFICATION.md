# SynapBridge Life 프리뷰 실기 검증

## 2026-11-27 KST · SynapBridge Life Hybrid AI V2 (`synap-review-261126-a`) 실호출 및 Step 4 실시간 라우팅 최종 검증

2026-11-27 KST, Windows Chrome `158.0.8127.37`에서 **SynapBridge Life** Hybrid AI V2 최종 프로덕션 릴리스 `cf6965ce07ccdb55` (잠금 preflight 릴리스 `5d794d9a29f68ca7`)을 검증했다. 기존 `synap-review-261123-a` 프리뷰를 보존하고 전용 채널 `synap-review-261126-a`에 최신 번들(최상단 누적 스트레스 부하 KPI, 75개 다중센서 에피소드 정량 검증 영수증, 한·영 10종 16kHz 신경망 합성 음성·생체 동기화 리플레이어 포함)을 배포했다. Hosting이 보고한 만료 시각은 **2026-12-04 11:16:30 KST** (`2026-12-04T02:16:30Z`)다. [SynapBridge Life V2 HTTPS 라이브 열기](https://signal-replay-demo--synap-review-261126-a-mxr6xvvv.web.app)

| 검사 | 실제 관측 (`synap-review-261126-a` · Release `cf6965ce07ccdb55`) |
| --- | --- |
| 로컬 E2E 및 WCAG AA 대비 | `SynapBridge.html` (`SHA-256: 8b0eb8dcde996c781bee283512c1a10499542774987852b31e802e9ded465b63`)에서 12개 해상도(`320×568`~`1536×1024`) 가로 넘침 0건, `SynapBridge Life` 워드마크 전 해상도 단일 행·비충돌, `EN-03(33/100)`, `EN-04(29/100)`, `EN-05/KO-05(78→93/100 ★)` 누적 스트레스 수치 100% 일치, Step 1~4 한/영 모든 버튼 WCAG AA(`>= 4.5:1`) 명도 대비 통과, Step 4 익명화 JSON(`"schema": "synapbridge.life.hybrid.v2"`, `"product": "SynapBridge Life"`, `"freeTextStrippedOnDevice": true`) 검증 완료. [로컬 E2E 영수증](../evidence/monitor-e2e.json) |
| 세 기기 리플레이 (`monitor`) | 호스팅 `index.html` (`SHA-256: 2b367ce2a7196b162198db7b96c70f8a0531cb681df5c5adee3e026b22b5e80e`)에서 11:05:55 검토 고정 → 11:06:25 두 합성 관찰 열람 → History 복원 → 탭 새로고침 복원 통과. 외부 생성 요청 0건. [모니터 영수증](../.local/synap-review-261126-a/monitor.json) |
| App Check (`preflight`) | 기존 reCAPTCHA Enterprise 키 허용 도메인에 `signal-replay-demo--synap-review-261126-a-mxr6xvvv.web.app`을 추가했다. `ENFORCED` 및 `billingEnabled: false` 확인. 잠금 릴리스 `5d794d9a29f68ca7`에서 디버그 공급자 없이 토큰 교환 HTTP 200, 생성 요청 0건 확인. [관리 조회](../.local/synap-review-261126-a/preview.json) · [잠금 릴리스 시험](../.local/synap-review-261126-a/preflight.json) |
| 클라우드 & Step 4 실시간 리포트 (`cloud`) | 최종 릴리스 `cf6965ce07ccdb55`에서 ① `/review-ai/` 논문 비교 `generateContent` HTTP 200 (`in_cloud`, `gemini-3.5-flash-lite`, App Check 헤더 확인) 및 ② 메인 앱 Step 4(`/#history`)에서 **`[하이브리드 AI 실시간 리포트 갱신]`** 클릭 시 온디바이스 프라이버시 게이트(`freeTextStrippedOnDevice: true`) 통과 후 실제 `Firebase AI Logic` `ONLY_IN_CLOUD`(`gemini-3.5-flash-lite`)가 호출되어 HTTP 200(`exchanges: [200,200,200,200]`, `generationHttp: [200,200]`)으로 `routerEngine: "in_cloud · gemini-3.5-flash-lite"`와 초임 교사용(1번 탭)·연구자용 `Candidate Phenotype-D`(2번 탭) 이중 리포트가 실시간 응답으로 갱신됨을 확인(`step4LiveCloudVerified: true`). [클라우드 실호출 영수증](../.local/synap-review-261126-a/cloud.json) |
| 온디바이스 폴백 및 Chrome 158 진단 | 11월 25일 Chrome이 `158.0.8127.37`로 자동 업데이트되면서 내장 모델 테이블이 `gemma4_cpu_model (0 MiB)` / `nano_v3_cpu_model`로 전환된 상태를 `tools/verify.cjs device`로 확인했다. 이에 따라 Chrome 158 또는 Nano 미설치 심사위원 브라우저에서는 에러 없이 `on_device_fallback` 로컬 프라이버시 게이트가 즉시 작동하고, `157.0.8103.80` 기준 `on_device` 실호출 증적은 아래 11월 23일 기록으로 보존했다. |

---

## 2026-11-23 KST · 초기 프리뷰 (`synap-review-261123-a`) 실기 검증

2026-11-23 KST, Windows Chrome 157.0.8103.80에서 최종 릴리스 `ff6efacc007fe010`을 검증했다. Firebase 프로젝트는 `signal-replay-demo`, 웹 앱은 `Signal Replay Web`, 채널은 `synap-review-261123-a`다. Hosting이 보고한 만료 시각은 2026-11-30 09:06:24 KST다. [HTTPS 프리뷰 열기](https://signal-replay-demo--synap-review-261123-a-nti65ok8.web.app)

| 검사 | 실제 관측 |
| --- | --- |
| 세 기기 리플레이 | Galaxy Watch·Polar H10·Muse S에서 11:05:55 검토를 고정했다. 11:06:25의 휴식 요청과 활동 지속이라는 두 합성 대안을 연 뒤 History에서 해당 검토를 다시 열었다. 세 행의 표시값과 고정 판정이 원본과 일치했고 새로고침 후에도 복원됐다. [모니터 영수증](../.local/synap-review-261123-a/monitor.json) |
| App Check | 기존 reCAPTCHA Enterprise 키에 새 호스트만 추가했다. 인증된 관리 조회에서 AI Logic 집행 상태가 ENFORCED이고 billingEnabled는 false였다. 생성 잠금 릴리스의 빈 Chrome 프로필에서 디버그 공급자 없이 토큰 교환 200, 생성 요청 0건을 확인했다. [관리 조회](../.local/synap-review-261123-a/preview.json) · [잠금 릴리스 시험](../.local/synap-review-261123-a/preflight.json) |
| 클라우드 | 최종판의 별도 빈 프로필에서 전송 버튼을 누르기 전 페이지의 외부 요청은 0건이었다. 실제 POST는 고정 구간의 미리 본 합성 요약과 고정된 지시·두 출처 메모로 만든 프롬프트와 일치했다. App Check 헤더가 있었고 생성 HTTP 200, SDK 출처 in_cloud, 모델 gemini-3.5-flash-lite를 확인했다. [실제 화면 응답과 HTTP 기록](../.local/synap-review-261123-a/cloud.json) |
| 오프라인 Nano | 영어 모델이 설치된 기존 전용 Chrome 프로필에서 available을 확인했다. 열린 탭만 오프라인으로 바꾸자 navigator.onLine이 false였고 캐시를 끈 요청은 실패했다. 동시에 대조 탭의 같은 호스트 요청은 성공했다. SDK 출처 on_device, 실제 품질 설명, 시험 탭의 클라우드 생성 요청 0건을 확인했다. [실제 화면 응답과 오프라인 대조 기록](../.local/synap-review-261123-a/nano.json) |
| 기존 배포 | 작업 전후 replay-lab-20261121은 de0b27accc5e6423, gemini-check-20261121은 92a64f8892502009였고 라이브에는 릴리스가 없었다. [배포 전](../.local/synap-review-261123-a/before.json) · [배포 후](../.local/synap-review-261123-a/after.json) |

최종 모니터 HTML의 SHA-256은 `58b52e4df3d58b9bb480ff089655571f57d0b2adae8191a7608751e912da13d6`이다. 클라우드와 Nano 시험에서 실제로 받은 AI 번들은 모두 `c7e036e8d4bcb44c1816dd969c1e72ece6c35030b0eb3e35f24bd80ec00b70f7`이었다. 업로드 파일은 모니터 HTML, 합성 수업 HTML 2개, AI 화면 HTML·JS, 연결 대조용 텍스트로 총 6개다. [최종 파일 해시](../.local/synap-review-261123-a/manifest-final.json)

직전 릴리스에서 Gemini 생성 HTTP 200을 받았으나 화면의 출처 문구 검사를 두 번 통과하지 못했다. 진단 실행에서는 모델이 PPG·ECG를 일반 표현으로 바꾸었다. 비교 요청과 응답 스키마에 두 식별자를 명시하고 최종 릴리스에서 세 경로를 모두 다시 실행했다. [진단 기록](../.local/synap-review-261123-a/cloud-failed.json)

## 재현

1. 프리뷰에서 **Back five seconds → Freeze signal review → Reveal later observation**을 누른다. **History**에서 11:05:55의 고정 기록을 선택하고 세 행을 비교한다.
2. 같은 탭에서 **Review this window with Gemini**를 연다. 합성 품질 요약과 두 논문의 출처 메모를 확인하고 **Send summary to Gemini**를 누른다. 결과에 모델명과 `in_cloud`가 표시된다.
3. 온라인 상태에서 **Prepare Nano**를 누른다. 준비되면 해당 탭의 Chrome DevTools Network를 Offline으로 바꾸고 **Explain quality offline**을 누른다. 응답에서 `on_device`를 확인한 뒤 네트워크를 복구한다.

자동화 재현은 이 폴더에서 기존 Playwright와 Windows Chrome으로 실행한다. 아래 프로필명은 이 PC에서 사용한 Nano 전용 프로필이다.

```powershell
$env:PLAYWRIGHT_CORE = node -p "require.resolve('playwright-core',{paths:[require('node:path').dirname(require('node:path').dirname(process.execPath)),process.cwd()]})"
node verify.mjs synap-review-261123-a monitor
node verify.mjs synap-review-261123-a cloud
node verify.mjs synap-review-261123-a nano signal-replay-nano-kBLLht
```
