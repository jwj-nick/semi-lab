# 인제스천 워크플로우 (Layer A 자동 갱신)

발표·논문·키노트 → **캡처** → **라우팅** → **지도/타임라인/카드 갱신** → **트레이스**.

```
docs/sources/
├── inbox/       ← 새 캡처 md (frontmatter). 여기 넣고 ingest 실행
├── processed/   ← 처리 완료된 캡처 (트레이스 원본 보존)
└── _private/    ← .gitignore. 비공개 원문/스크린샷 (repo 밖 취급)
```

## 캡처 작성
`inbox/`에 `src-<slug>.md`:

```markdown
---
id: src-<slug>
title: "한 줄 제목"
url: https://...
date: "2025"          # timeline year 로 사용
tier: standard|vendor|paper|analyst|synthesis
route: timeline|insight
wall: interconnect|memory|power|compute
kind: why-now|cross-link|hype-watch|thesis   # route=insight
players: [Astera Labs, Marvell]
---
증류된 본문 — 사실 + 함의. (지능=사람/Claude가 여기서, 도구는 배선만)
```

## 실행
```bash
python tools/ingest.py --dry   # 미리보기
python tools/ingest.py         # timeline/insights append + processed 이동 + _sources.json 트레이스
```

## 원칙
- **콘텐츠가 엔진을 당긴다(P1):** 지금은 수동 캡처 + 결정론적 라우팅 PoC. 소스 스트림이 커지면 자동 캡처(WebFetch/스크린샷)·LLM 라우팅으로 승격.
- **트레이스 필수:** 모든 카드/이벤트는 `_sources.json`으로 출처가 추적된다.
- **민감/저작권 원문은 `_private/`** (gitignore) — 앱엔 재해석분 + 공개 링크만 (_COMMON §7·§8).
- 향후 확장: `route: player` (플레이어 지도 갱신), 중복 병합, 티어별 신뢰도 가중.
