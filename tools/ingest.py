#!/usr/bin/env python3
"""
semi-lab 인제스천 PoC — capture → route → append → trace.

Layer A(인텔리전스) 자동 갱신 엔진의 씨앗. K(invest) 인제스천 엔진과 같은 모양:
  발표/논문/키노트 → [캡처] frontmatter md를 inbox에 → [라우팅] wall/route 판별 →
  [갱신] timeline.json / insights.json append → [트레이스] _sources.json 기록 → processed로 이동.

무의존(표준 라이브러리만). 지능(증류·요약)은 사람/Claude가 캡처 단계에서 하고,
이 도구는 라우팅·검증·append·트레이스의 '배선'을 결정론적으로 담당한다 (P1: 콘텐츠가 엔진을 당김).

사용:
  python tools/ingest.py            # inbox 전체 처리
  python tools/ingest.py --dry      # 미리보기(쓰지 않음)

캡처 포맷 (docs/sources/inbox/*.md):
  ---
  id: src-<slug>
  title: "제목"
  url: https://...
  date: "2025"            # timeline year 로도 사용
  tier: standard|vendor|paper|analyst|synthesis
  route: timeline|insight
  wall: interconnect|memory|power|compute
  kind: why-now|cross-link|hype-watch|thesis   # route=insight 일 때
  players: [A, B]
  ---
  본문(요약/증류) …
"""
from __future__ import annotations
import json, sys, shutil
from pathlib import Path

# Windows 콘솔(cp949)에서도 UTF-8 출력이 깨지지 않게
try:
    sys.stdout.reconfigure(encoding="utf-8")  # py3.7+
except Exception:
    pass

ROOT = Path(__file__).resolve().parents[1]
INBOX = ROOT / "docs" / "sources" / "inbox"
PROCESSED = ROOT / "docs" / "sources" / "processed"
TIMELINE = ROOT / "content" / "intel" / "timeline.json"
INSIGHTS = ROOT / "content" / "intel" / "insights.json"
TRACE = ROOT / "content" / "intel" / "_sources.json"

VALID_WALLS = {"interconnect", "memory", "power", "compute"}
VALID_ROUTES = {"timeline", "insight"}


def parse_capture(text: str) -> tuple[dict, str]:
    """--- frontmatter --- 본문 → (meta, body). pyyaml 없이 최소 파싱."""
    if not text.lstrip().startswith("---"):
        raise ValueError("frontmatter(---)로 시작해야 함")
    _, fm, body = text.split("---", 2)
    meta: dict = {}
    for line in fm.strip().splitlines():
        if not line.strip() or ":" not in line:
            continue
        key, val = line.split(":", 1)
        key, val = key.strip(), val.strip()
        if val.startswith("[") and val.endswith("]"):
            meta[key] = [v.strip().strip('"\'') for v in val[1:-1].split(",") if v.strip()]
        else:
            meta[key] = val.strip('"\'')
    return meta, body.strip()


def load_json(path: Path) -> dict:
    return json.loads(path.read_text(encoding="utf-8"))


def save_json(path: Path, data: dict) -> None:
    path.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def validate(meta: dict) -> list[str]:
    errs = []
    for req in ("id", "title", "route"):
        if not meta.get(req):
            errs.append(f"필수 필드 누락: {req}")
    if meta.get("route") not in VALID_ROUTES:
        errs.append(f"route는 {VALID_ROUTES} 중 하나 (받음: {meta.get('route')})")
    if meta.get("wall") and meta["wall"] not in VALID_WALLS:
        errs.append(f"wall은 {VALID_WALLS} 중 하나 (받음: {meta['wall']})")
    return errs


def route_timeline(meta: dict, body: str, dry: bool) -> str:
    data = load_json(TIMELINE)
    if any(e["id"] == f"tl-{meta['id']}" for e in data["events"]):
        return "skip (이미 timeline에 존재)"
    event = {
        "id": f"tl-{meta['id']}",
        "year": str(meta.get("date", "")),
        "label": meta["title"],
        "wall": meta.get("wall", ""),
        "note": body,
        "source": {"label": meta.get("title", ""), "url": meta.get("url", ""), "tier": meta.get("tier", "")},
    }
    if not dry:
        data["events"].append(event)
        save_json(TIMELINE, data)
    return f"timeline += {event['id']} ({event['year']})"


def route_insight(meta: dict, body: str, dry: bool) -> str:
    data = load_json(INSIGHTS)
    if any(c["id"] == f"ins-{meta['id']}" for c in data["cards"]):
        return "skip (이미 insights에 존재)"
    card = {
        "id": f"ins-{meta['id']}",
        "title": meta["title"],
        "wall": meta.get("wall", ""),
        "kind": meta.get("kind", "why-now"),
        "body": body,
        "players": meta.get("players", []),
        "links": [],
        "source": {"label": meta.get("title", ""), "url": meta.get("url", ""), "tier": meta.get("tier", "")},
        "date": str(meta.get("date", "")),
    }
    if not dry:
        data["cards"].append(card)
        save_json(INSIGHTS, data)
    return f"insight += {card['id']} [{card['kind']}]"


def record_trace(meta: dict, result: str, dry: bool) -> None:
    if dry:
        return
    trace = load_json(TRACE) if TRACE.exists() else {"sources": []}
    trace["sources"].append({
        "id": meta["id"], "title": meta.get("title", ""), "url": meta.get("url", ""),
        "tier": meta.get("tier", ""), "route": meta.get("route", ""), "result": result,
    })
    save_json(TRACE, trace)


def main() -> int:
    dry = "--dry" in sys.argv
    if not INBOX.exists() or not any(INBOX.glob("*.md")):
        print(f"inbox 비어있음: {INBOX}")
        return 0
    PROCESSED.mkdir(parents=True, exist_ok=True)
    n_ok = n_err = 0
    print(f"== semi-lab ingest {'(dry-run)' if dry else ''} ==")
    for f in sorted(INBOX.glob("*.md")):
        try:
            meta, body = parse_capture(f.read_text(encoding="utf-8"))
            errs = validate(meta)
            if errs:
                print(f"  [!!] {f.name}: {'; '.join(errs)}")
                n_err += 1
                continue
            if meta["route"] == "timeline":
                result = route_timeline(meta, body, dry)
            else:
                result = route_insight(meta, body, dry)
            record_trace(meta, result, dry)
            print(f"  [ok] {f.name}  ->  {result}")
            if not dry and not result.startswith("skip"):
                shutil.move(str(f), str(PROCESSED / f.name))
            n_ok += 1
        except Exception as e:  # noqa: BLE001
            print(f"  [!!] {f.name}: {e}")
            n_err += 1
    print(f"== 완료: {n_ok} 처리, {n_err} 오류 ==")
    return 1 if n_err else 0


if __name__ == "__main__":
    raise SystemExit(main())
