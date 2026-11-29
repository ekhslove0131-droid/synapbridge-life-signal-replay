# SynapBridge Hybrid AI V2 설계 명세 (`#BuildHybridAI 2026`)

작성일: 2026-11-26 KST · 목표 마감: **2026-12-01 07:00 KST** (`Devpost #BuildHybridAI 2026`)  
대상 작업 폴더: `D:\Projects\Mac-20261110\apps\signal-replay-demo\synapbridge-design`

---

## 0. 핵심 관통 철학: ‘한 아이의 하루 일과’를 잇는 선후(先後) 보정과 명징한 근거 리포트

SynapBridge는 ‘실생활 행동 데이터’와 ‘언어 학습 데이터’를 병렬로 나열하는 도구가 아닙니다. **한 아이의 하루 시간을 따라가며 오전(가정·일상)의 생리적 임계치 보정이 오후(교실·치료실)의 교육적 판단 근거가 되는 순차적 파이프라인(Sequential Daily Pipeline)** 입니다.

1. **Step 1 (`Daily Monitor` · 오전/일상 전환 관찰) & Step 2 (`Calibration` · 부모·행동치료사 라벨링으로 임계치 고도화):**
   - 일상 전환기(예: 놀이 → 정리)에 아이가 짜증이나 긴장을 보일 때, 다중 논문(E01–E05)에서 도출된 **34+ 파생변수 사각형 타일 매트릭스**와 **동기화 파형(`±4.0 z` 클램프)** 을 통해 겉으로 비슷한 행동을 **감각추구(Sensory Seeking) / 상동행동(Stereotypy) / 떼쓰기(Tantrum) / 멜트다운 전조(Pre-Meltdown Overload)** 로 분별할 근거를 확인합니다.
   - 부모·행동치료사가 당시 실제 행동 라벨과 당일 컨디션(수면 부족, 피로, 주변 소음)을 입력하면, 표준 모델(`Population Baseline: T = +2.0 z, w = 1.0`)이 **그 아이 고유의 오늘자 보정 임계치($T_i$, 극성 포함)와 가중치($w_i$)** 로 정교화되고 특화 서브모델(Phenotype Sub-model)로 라우팅됩니다.
2. **Step 3 (`Learning & Staircase` · 오후 교실/치료실 언어 코퍼스 & 발달 계단):**
   - 앞단(Step 1·2)에서 **오늘의 행동적 과부하·거부 임계선($T_i, w_i$)** 이 정확히 보정되어 전달(Carry-over)되었기 때문에, 오후 언어 수업에서 아이가 침묵하거나 되묻거나 짜증을 낼 때 AI가 흑백 단정을 내리는 대신 **명징한 참조 렌즈(Reference Lens)** 를 제공합니다.
   - 즉, **“이미 일상 임계선을 넘은 상태에서 시작된 ‘학습 거부/피로성 행동 짜증’인지, 아니면 일상 기준선은 안정적인데 특정 언어 단계(이해·판단 / 단어 인출 / 한국어·영어 특정 조음)가 어려워 발화 구간에서만 치솟는 ‘인지·조음 좌절’인지”** 를 **4구간 생체 궤적(① 자극 직후 인지 → ② 해석·단어선택 준비 → ③ 발화 중 → ④ 발화 직후 +5s 회복/잔류 부하)** 과 **기본 검증 루프(`1/3 가설 → 2/3 대조 → 3/3 프로파일 확정`)** 로 분리합니다.
   - 나아가 **`[검증된 현재 프로파일] → [다음 디딤돌 계단(i+1)] → [보편적 발달 목표]`** 의 **발달 계단(Developmental Staircase)** 을 시각화하여, 계단을 무리하게 건너뛸 때 발화 직후 잔류 부하가 보정 임계치($T_i$)를 돌파하며 **실생활 멜트다운으로 전이되는 위험 경로**를 예방합니다.
3. **Step 4 (`Clear Report` · 저연차 교사도 아이와 함께 성장하는 하이브리드 AI 이중 리포트):**
   - 발달학 인프라가 부족한 지역의 **저연차·초임 교사**라도 아이를 ‘말을 안 듣는 아이’로 오해하지 않고 데이터 근거를 통해 아이와 함께 연구·성장할 수 있도록, **[On-Device Gemini Nano 프라이버시 게이트 ↔ Cloud Gemini 다단계 디시전 라우팅]** 이 하루 전체(오전 보정 + 오후 코퍼스 궤적)를 종합한 **① 교사·치료사용 명징한 판단 근거 및 내일의 `i+1` 계단 가이드**와 **② 연구자·코호트 확장용 인과 가설 & 서브모델 라우팅 리포트**를 생성합니다.

---

## 1. 네비게이션 흐름 및 상단 `#BuildHybridAI 2026` 상태 바 원칙

### 1.1 하루 일과 순서의 4단계 탭 배열 (기존 Hash Route 하위 호환 유지)
| 순서 | 탭 타이틀 (EN / KO) | Hash Route | 핵심 역할 |
| --- | --- | --- | --- |
| **Step 1** | **`1. Daily Monitor` / `1. 일상 모니터`** | `#today` | 34+ 파생변수 사각형 타일 매트릭스(`30/60/180s`) + `±4.0 z` 클램프 파형 + 논문 인과 & 실생활 4행동 분별 + 사전 고정(`Freeze`) |
| **Step 2** | **`2. Calibration` / `2. 임계치 보정`** | `#personalization` | 부모/치료사 행동 라벨링 & 컨디션(수면·피로·소음) 입력 → 개인별 $T_i$·$w_i$ 정밀 보정 → 서브모델 라우팅 & Step 3 기준선 전달(Carry-over) |
| **Step 3** | **`3. Learning & Staircase` / `3. 언어·발달계단`** | `#learning` | 교사 텍스트/아동 생체·발화 분리 코퍼스 + 5대 생체변수 4구간 궤적 + `1/3→2/3→3/3` 대조 검증 루프 + 발달 계단(`i+1`) 멜트다운 예방 |
| **Step 4** | **`4. Clear Report` / `4. 하루 통합 리포트`** | `#history` | 오전 보정($T_i, w_i$) + 오후 코퍼스 궤적 통합 → On-Device Nano 1차 게이트 + Cloud Gemini 디시전 라우팅 & 이중 리포트(초임 교사용 / 연구자용) |

### 1.2 상시 노출 `#BuildHybridAI 2026` 파이프라인 상태 바
- 모든 화면 상단에 **Hybrid AI Execution Bar**를 배치하여 심사위원이 어느 탭에서든 아키텍처를 즉시 파악할 수 있게 합니다:
  - **`[On-Device Gate · Gemini Nano ONLY_ON_DEVICE]`**: 원시 생체신호(PPG/EDA/ECG/EEG)·아동 음성·자유 메모 로컬 보호 및 1차 임계·품질 판정. 심사위원 브라우저에 Chrome Prompt API(`LanguageModel`)가 비활성/미설치된 경우에도 에러 없이 **`Local Deterministic Guard Active (Nano Fallback Ready)`** 배지로 안전하게 폴백.
  - **`[Carry-over Calibration Lens]`**: 현재 적용 중인 서브모델 및 보정 상태(예: `Calibrated by Parent @ 11:05:55 · EDA T=+1.8z, w=1.40x → Carried over to Step 3`).
  - **`[Cloud Decision Router · Gemini 3.5 Flash-Lite ONLY_IN_CLOUD]`**: 익명화된 파생변수 벡터 + 검증 프로파일 기반 서브모델 라우팅 및 이중 리포트 생성 (`App Check ENFORCED`).

---

## 2. 단계별 상세 아키텍처 및 데이터 모델 (`src/data/hybrid-model.ts`)

### 2.1 Step 1 — 파생변수 사각형 타일(Tile) 매트릭스 & 실생활 4행동 분별
- **사각형 타일 내부 규격:**
  - **상단 헤더:** 기기 배지(`Watch` / `H10` / `Muse` / `Composite`), 파생변수명, 선택 구간(`30s / 60s / 180s`), 가중치 배지(`w=1.40`), 유효표본 품질(`61/61` 또는 `49/61`)
  - **상단 메인 수치 (변화 지수):** 개인 기준선 대비 강건 표준화 편차 **`z`** (예: `+3.7 z`) 및 개인 보정 임계치 비교(`vs T: +1.8 z [upper]`)
  - **하단 보조 수치 (변화율):** 60초 표준화 추세 기울기 **`z/min`** (예: `▲ +3.9 z/min`) 및 원시 물리량(`0.0148 µS/s`)
  - **타일 색상 및 극성(`Polarity`) 체계:**
    - `upper` (상한 임계형: `eda_slope`, `eda_median`, `hr_median`, `eeg_beta_rel` 등) → $z \ge T_i$ 시 **Amber (`△ Exceeded T`)**
    - `lower` (하한 임계형: `eeg_alpha_rel` 억제 등) → $z \le -T_i$ 시 **Amber (`△ Below -T`)**
    - `abs` (양방향 절대값 임계형) → $|z| \ge T_i$ 시 **Amber**
    - `context_only` (논문 반례·구간 한계 참조형: `rr_rmssd`, `rr_sdnn`, `ibi_rmssd` 등 E01/E05 근거 변수) → $|z|$가 크더라도 단독 경보(Amber)로 올리지 않고 **Slate-Cyan (`◇ Context · E01/E05`)** 으로 분리하여 “HRV 급락(`−7.5 z`)은 관찰되나 E01 반례 및 E05 60초 구간 조건에 따라 다른 자율신경·움직임 타일과 교차 확인한다”는 인과 규율을 시각적으로 강제
    - `gap` / `uncalibrated` → 유효표본 $< 75\%$ 또는 `scale === null` 시 **Striped-Muted (`▤ Quality Hold`)**
- **신규 복합 파생변수 슬롯 (`+ Add Derived Tile`):**
  - 기본 34개 변수 외에 다중 논문 결합 가설을 테스트하는 복합 파생변수(예: `Autonomic Surge Index [E01 HR + E03 EDA]`, `Calm-Motion Dissociation [EDA − Motion]`, `Frontal Theta/Beta Load Ratio [E04]`)를 매트릭스에 즉시 추가·제거할 수 있습니다.
- **실생활 4행동 분별 근거 엔진 (Differential Behavior Evidence Matrix):**
  - 현재 시점(`11:05:55`)의 보정 가중치 반영 타일 벡터를 바탕으로 4가지 실생활 행동 가설의 부합도(Support Score)와 판별 근거를 나란히 제시합니다:
    1. **멜트다운 전조 과부하 (Pre-Meltdown Autonomic Overload):** 큰 움직임(`motion_var -0.4 z`) 없이 전환 자극 직후 `eda_slope (+3.7 z)` 급등 + `hr_median (+1.1 z)` 상승 + `rr_rmssd (-7.5 z)` 동반 하강 (`E01 + E02 + E03` 부합 → **High Support**)
    2. **감각추구 (Sensory Seeking):** 높은 신체 활동(`motion_var` ↑)이 선행하고 자율신경 긴장은 활동량에 비례하는 패턴 (현재 `motion_var -0.4 z`로 낮음 → **Low Support**)
    3. **상동행동 / 자기조절 (Stereotypy / Self-Regulation):** 반복 움직임 속 `eda_slope` 안정 또는 하강 패턴 (현재 `eda_slope +3.9 z/min` 급상승 중 → **Low Support**)
    4. **목표 지향적 떼쓰기 (Goal-Directed Tantrum):** 즉각적 외현 행동 폭발 및 요구 관철 시 빠른 진정 (후속 관찰 `11:06:25` 확인 전까지 **Pending Follow-up**)

### 2.2 Step 2 — 부모 라벨링 보정 & Step 3 기준선 전달(Carry-over)
- **입력 항목:**
  1. **부모·행동치료사 현장 라벨 (`Parent / Therapist Ground-Truth Label`):** `Pre-Meltdown Overload` / `Sensory Seeking` / `Stereotypy` / `Goal-Directed Tantrum` / `Calm Transition` 프리셋 및 원클릭 보정 시나리오 제공
  2. **오늘의 컨디션·환경 영향 변수 (`Daily Context Modifiers`):** 수면(`Sleep < 6h` / `Normal`), 오후 피로도(`High Fatigue` / `Rested`), 감각 환경(`Noisy Transition` / `Quiet`), 변경 노트
  3. **개별 파생변수 임계치($T_i$) · 가중치($w_i$) · 극성(`Polarity`) 슬라이더 및 자동 보정:**
     - 부모가 “어제 수면이 부족(`<6h`)했고, `11:05:55` 장면은 떼쓰기가 아니라 **멜트다운 전조 감각·전환 과부하**였다”고 라벨링하면:
       - `eda_slope` 임계치 $T$: `+2.0 z → +1.7 z`, 가중치 $w$: `1.00 → 1.45`
       - `hr_median` 임계치 $T$: `+2.0 z → +1.8 z`, 가중치 $w$: `1.00 → 1.25`
       - `rr_rmssd` 극성: `context_only` 유지 (`w = 0.65`, E01/E05 맥락 보조)
       - `motion_var` 임계치 $T$: `+2.0 z → +2.2 z`, 가중치 $w$: `1.00 → 0.85` (움직임 교란 배제)
- **Step 3 전달 렌즈 (`Carry-over Reference Lens to Step 3`):**
  - 보정된 프로파일은 **`Morning Calibrated Behavioral Threshold (Composite T_behav)`** 로 확정되어 Step 3(`Learning & Staircase`) 상단에 고정 배지로 전달됩니다.
  - 오후 수업 시작 시점(Phase ① 이전 기저 상태)의 생체 부하가 이 보정 임계선 아래인지 위인지를 먼저 판별함으로써, **“수업 전부터 이미 과부하인 상태(행동/컨디션 요인)”** 와 **“수업 시작 시엔 안정적이었으나 특정 코퍼스 단계에서만 막힌 상태(인지/언어/조음 병목)”** 를 엄격히 구분합니다.

### 2.3 Step 3 — 교사/아동 분리 코퍼스, 4구간 생체 궤적, `1/3→2/3→3/3` 검증 루프 & 발달 계단
- **선생님 vs 아이 데이터 구조 분리:**
  - **Teacher Stimulus Record (오디오 파형 없음):** `{ trialId, time, context, promptIntent, targetCorpusStage, presentedText: { ko, en }, targetPhonemeOrRule: { ko, en } }`
  - **Child Response & 4-Phase Biometric Trajectory:**
    - 발화 관측: `{ utteranceState: 'delayed_echoic' | 'silent_refusal' | 'lexical_pause' | 'misarticulation' | 'fluent', latencySec, observedTranscript: { ko, en }, responseMode: 'speech' | 'aac' | 'gesture' | 'none' }`
    - **5대 핵심 파생변수 (`eeg_theta_frontal`, `eeg_beta_alpha_ratio`, `eeg_alpha_suppression`, `watch_eda_slope`, `h10_hr_rmssd`) × 4구간 궤적 (`z` 점수):**
      - `Phase 1 (Post-Stimulus Perception, 0~2s)`: 자극 유입 직후 감각·주의 유입
      - `Phase 2 (Comprehension & Lexical Prep, 2~4s)`: 구문 해석 및 어휘 인출 준비 구간
      - `Phase 3 (During Utterance / Attempt, 4~7s)`: 발성 개시 및 조음 실행 구간
      - `Phase 4 (Post-Utterance Recovery / Residual Load, +5s)`: 발화 종료 5초 뒤 회복 여부 (**핵심:** 여기서 `eda_slope`와 `hr`이 보정 임계치 $T_i$ 아래로 내려가지 않고 잔류·누적되면 다음 시행에서 멜트다운으로 전이됨)
- **4가지 대조 시행(Contrastive Trials) & `1/3 가설 → 2/3 대조 → 3/3 프로파일 확정` 루프:**
  1. **Trial A (대조군 1 · 전조 과부하로 인한 행동적 거부):** 자극 제시 전(Phase 1)부터 이미 오전 보정 임계치($T_i$)를 초과(`EDA +2.4 z`)한 상태 → 언어 병목이 아니라 **휴식·감각 조절이 먼저 필요한 상태**로 분리
  2. **Trial B (주 장면 11:06 · 2단계 복합 지시 이해·판단 병목):** 기저 상태는 안정(`EDA +0.6 z`)이고 1단계(`상자에 넣기`)는 수행했으나, 2단계 공간 관계어(`"파란 블록을 선반 위에"`) 해석 구간(Phase 2)에서 `EEG 전두 세타(+2.1 z)`·`베타/알파비(+2.3 z)`·`EDA(+3.7 z)`가 동시 상승하며 1.8초 뒤 `"선반 위요?"` 되묻기 발생 (`1/3 가설 수립`)
  3. **Trial C (대조군 2 · 단일 위치 지시 + 어휘 인출 대조):** 문장을 1단계로 쪼개자(`"선반 위에 놓아요"`, 11:07) Phase 2 이해 부하가 사라지고(`세타 +0.8 z`) 수행 완료, Phase 4 잔류 부하도 `+0.9 z`로 빠르게 회복 (`2/3 대조 검증: 어휘 자체의 부재가 아니라 2단계 복합 구문 처리 병목임을 확인`)
  4. **Trial D (대조군 3 · 한국어 받침 `ㄴ`/유음 및 영어 `/lf/` 조음 단계 대조):** 단일 단어 따라말하기(`"선반"` / `"shelf"`)에서는 Phase 1·2(인지·이해·단어선택)가 모두 안정(`+0.4 z`)이나, 실제 발음 산출(Phase 3)과 직후(Phase 4)에만 조음 긴장(`베타/알파비 +1.9 z`, `EDA +1.6 z`)이 소폭 상승 (`3/3 프로파일 확정: ① 2단계 복합 구문 병목 + ② 어말 종성/자음군 조음 미세 부하 분리 완료`)
- **발달 계단 (Developmental Staircase) & 멜트다운 예방 경로:**
  - **현재 확정 위치 (`Stair i`):** 단일 사물+단일 위치 지시 수행 가능 (`1-Step Spatial Noun+Locative`), 어말 받침 `ㄴ` / `/lf/` 단독 산출 시 경미한 조음 긴장
  - **다음 디딤돌 계단 (`Stair i+1 · Recommended Stepping Stone`):** 시각 단서(바구니/선반 카드)를 동반한 **순차 2단계 분절 지시(`First box → Next shelf`)** + 목표 어휘(`선반`/`shelf`) 무압박 모델링 (Phase 4 잔류 부하 `+0.9 z < T=+1.7 z` 유지 → **안전 성장 경로**)
  - **보편 목표치 (`Stair i+2 · Universal Target`):** 시각 단서 없는 연속 2단계 복합 구문 + 즉시 조음 교정 요구 (직행 시 Phase 4 잔류 부하가 `+3.7 z -> +4.5 z`로 누적되어 보정 임계치 돌파 → **멜트다운 전이 위험 경고**)

### 2.4 Step 4 — 저연차 교사도 함께 성장하는 명징한 이중 리포트 (`History / Clear Report`)
- **Report 1 · 초임 교사·치료사용 명징한 판단 근거 & 내일의 발달 계단 가이드:**
  - **오해 방지 요약 (Why Not Willful Refusal):** “오전 보정 기준선(`T = +1.7 z`)에 비추어 볼 때, 11:06 수업 시작 시점 아이의 각성 수준(`+0.6 z`)은 안정적이었습니다. 짜증이나 되묻기는 ‘공부하기 싫어서’가 아니라, **2단계 복합 지시문 처리(Phase 2 전두 세타·EDA 급등)와 목표 어휘 조음(Phase 3)** 에서 발생한 인지적 과부하 신호입니다.”
  - **내일 바로 쓰는 `i+1` 계단 처방:** 지시를 한 문장에 묶지 말고 시각 카드와 함께 1단계씩 끊어 제시(`Stair i+1`)하며, 발화 직후 5초간 잔류 긴장(`Phase 4`)이 내려가는지 확인한 뒤 다음 과제로 넘어갈 것을 안내.
- **Report 2 · 연구자·코호트 확장용 상관→인과 가설 & Phenotype 라우팅 리포트:**
  - 다중 논문(E01 심박 기준선, E02 3분 선행 분리, E03 다중신호 개인차, E04 EEG 대역, E05 초단기 HRV 한계) 결합 구조와 당일 수면(`<6h`) 보정 효과 요약.
  - 검증 라벨 누적에 따른 **아동 상태 아키타입(Phenotype Archetypes: `A. 전환기 자율신경 급등형`, `B. 복합구문 작업기억 병목형`, `C. 조음 운동긴장 누적형`, `D. 고활동 감각추구 아티팩트형`)** 세분화 및 서브모델 라우팅 트리 제시.

---

## 3. 구현 단계 및 검증 체크리스트

1. **Phase 1 (`src/data/hybrid-model.ts`)**:
   - 34개 기본 변수 + 커스텀 복합 파생변수 타일 계산기 (`z`, `z/min`, `usable/61`, `polarity`, `T_i`, `w_i`)
   - 실생활 4행동(감각추구/상동/떼쓰기/멜트다운 전조) 분별 근거 스코어러
   - 부모 라벨링 프리셋 + 컨디션 영향 변수 + 서브모델(A/B/C/D) 라우터 + Step 3 전달(Carry-over) 상태
   - Step 3 교사/아동 분리 코퍼스 4시행(Trials A–D) × 5대 생체변수 4구간 궤적 + `1/3→2/3→3/3` 검증 루프 + 발달 계단(`Stair i / i+1 / i+2`) 데이터셋
2. **Phase 2 (`WearableMonitor.tsx`, `App.tsx`, `monitor.css`, `style.css`)**:
   - 상단 `#BuildHybridAI 2026` 하이브리드 상태 바 + 4단계 일과 탭 네비게이션
   - **Step 1 (`Daily Monitor`)**: 사각형 파생변수 타일 매트릭스(`Core 12` / `All 34` / `30·60·180s` / `+ Add Derived Tile`) + `±4.0 z` 고정 클램프 파형(`◇ Context only · E01/E05`) + 논문 인과 & 실생활 4행동 분별 패널 (1440×900 한눈에 들어오는 밀도)
   - **Step 2 (`Calibration`)**: 부모 라벨링 & 컨디션 보정 → 변수별 $T_i, w_i$ 슬라이더 & 프리셋 → 서브모델 라우팅 & Step 3 Carry-over 배지
3. **Phase 3 & 4 (`App.tsx`, `local-ai.ts`, `hosting/review.mjs`)**:
   - **Step 3 (`Learning & Staircase`)**: 교사/아동 분리 코퍼스 + 4구간 생체 궤적 + `1/3→2/3→3/3` 대조 검증 + 발달 계단(`i+1`) UI
   - **Step 4 (`Clear Report`)**: On-Device Nano 게이트 + Cloud Gemini 이중 리포트(초임 교사용 / 연구자용)
