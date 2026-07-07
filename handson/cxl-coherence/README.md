# CXL Type 2 bias coherence — 핸즈온 (하이브리드: 모델 → RTL)

CXL深 L4 핸즈온의 스타터 킷. **[L4 · 핸즈온](../../content/cxl/L4-handson.md)** 가이드가 이 코드를 설명한다.

## 무엇
CXL Type 2 HDM의 **bias 소유권 상태기계**(L3 §3)를 만든다.
- **골든 모델**(Python) = 실행 가능한 스펙 — 먼저 완성.
- **RTL**(SystemVerilog) = 그 모델을 구현 — Nick이 채운다.
- **검증** = 모델을 골든 scoreboard로 RTL을 대조.

## 구조
```
handson/cxl-coherence/
├── model/
│   ├── bias_fsm.py      # 골든 FSM 모델 (완성, self-test 포함)
│   └── link_budget.py   # 링크 버짓/latency 계산기 (완성)
├── rtl/
│   └── cxl_coh_fsm.sv   # RTL 스켈레톤 — ▣ Nick 구현 파트 (next-state TODO)
└── tb/                  # (다음) cocotb 또는 UVM — 모델을 scoreboard로
```

## Quick start
```bash
# 골든 모델 self-test (기대 동작 = RTL이 맞춰야 할 정답)
python model/bias_fsm.py

# 링크 버짓/latency 감각
python model/link_budget.py
```

## 하이브리드 워크플로우
1. **모델 확정** — `bias_fsm.py` self-test PASS = 스펙 고정.
2. **RTL 구현** — `cxl_coh_fsm.sv`의 `always_comb` TODO를 골든 규칙대로 채운다.
3. **교차 검증** — `tb/`에서 랜덤 op 시퀀스를 모델·RTL 양쪽에 먹이고 `(ok, route, state)` 대조.
   nvdla/codec의 프로토콜 체커·트래픽 제너레이터 패턴 재사용.

## 경계
- 지연/대역폭 숫자는 **APPROX** (자릿수 감각용). 정확값은 CXL/PCIe 사양.
- 스코프는 **bias FSM + (다음) 간이 flit 링크 레이어**까지. 전체 CXL 컨트롤러가 아니다.
