# semi-lab — 빌드 워크스페이스 (부트스트랩)

> **부트 포인터.** 실제 빌드는 아래 가이드를 따른다. 지금은 빈 골격만 존재.

## 새 세션 시작 ★
이 워크스페이스(`C:\01_Labs\semi-lab`)에서 Claude 실행 (그래야 도메인 `.claude` 로드). 순서:
1. **먼저:** `C:\idea\migration\_COMMON.md` — 모든 hub 공통 규약
2. **그다음:** `C:\idea\migration\semi-lab.md` — 이 hub 빌드 가이드 (두 층·Phase·deliverable)
3. **출처 비전:** `C:\idea\2026-06-28_semi-lab-plan.md`

## 정체성
반도체 데이터이동 병목 기술 — **인텔리전스(폭, 쉬운 업데이트) + 심화(깊이, 실무 전문가).** 우선 깊이 = **CXL深·Chiplet深** (공통 바닥 SerDes/SI).

## ★ 특별 주의
- **공개 가능** (공개 산업정보 + 내 분석/깊이 = learn-in-public 커리어 자산).
- **두 엔진 재사용:** K(invest) 인제스천 + nvdla/codec 설계+검증 환경(심화 핸즈온).
- Nick의 길 = 분석가 아니라 **만드는 전문가**(모델·RTL). 깊이(모델 vs RTL) = Nick 확정.
- 플레이어 연결 필수 (Astera·Marvell·Broadcom·NVIDIA·Panmnesia… / 개방표준 vs NVLink 구도).

## 상태
**Phase 0 골격 완료** (2026-07-02). proof = 병목 지도 + 플레이어 지도 + CXL深 L1~L2 + 인제스천 PoC.
- 앱: 무빌드 바닐라 hub (`index.html`/`app.js`/`styles.css`), `content/manifest.json` 구동. 프리뷰 = `python -m http.server 8080`.
- 인제스천: `tools/ingest.py` (capture→라우팅→append→트레이스). 워크플로우 = `docs/sources/README.md`.
- 세션 로그: `00_meta/sessions/2026-07-02_phase0.md`.

다음: ① Nick 로컬 프리뷰 확인 → ② 원격 repo+배포(확인 후) → ③ **★ 핸즈온 깊이 모델 vs RTL 확정** → L3 착수.

## 규칙 (요약 — 상세 _COMMON)
- P1 콘텐츠가 엔진 당김(speculative 금지) · P2 NCC 자율 점진 개선(세션 끝 1줄)
- 민감 런타임 데이터 repo 밖 · 흡수=재해석(복붙/링크 아님)
- 이건 빌드 세션(계획 재토론 아님) · 막히면 Nick에게 결정 질문
