# semi-lab

**반도체 데이터 이동 병목 기술** — 인텔리전스(폭) + CXL深·Chiplet深(깊이). learn-in-public.

가속기 *주변*(칩·패키지·랙)의 데이터 이동 병목을 매달 갱신되는 업계 인텔리전스로 넓게 깔고,
그 위에서 고른 도메인(우선 CXL·Chiplet)을 **실무 전문가(설계·평가·디버그) 수준**까지 깊게 판다.

## 구조
```
content/            콘텐츠=데이터 + manifest.json (네비 SSOT)
├── manifest.json
├── maps/           병목 지도 · 플레이어 지도 (JSON)
├── intel/          인사이트 카드 · 로드맵 타임라인 (인제스천이 갱신)
└── cxl/            CXL深 L1~L2 챕터 (markdown)
index.html app.js styles.css   무빌드 바닐라 hub (marked/mermaid CDN)
tools/ingest.py     인제스천 PoC (capture→라우팅→append→트레이스)
docs/sources/       인제스천 inbox/processed + 워크플로우 README
00_meta/            plan · sessions/ (세션 로그)
```

## 로컬 프리뷰
```bash
python -m http.server 8080      # http://127.0.0.1:8080  (file:// 불가 — fetch 때문)
```

## 인제스천
```bash
# docs/sources/inbox/ 에 캡처 md(frontmatter) 넣고:
python tools/ingest.py --dry    # 미리보기
python tools/ingest.py          # timeline/insights 갱신 + 트레이스
```
자세히 → `docs/sources/README.md`

## 상태
Phase 0 골격 완료. 빌드 가이드: `C:\idea\migration\semi-lab.md` (먼저 `_COMMON.md`).
