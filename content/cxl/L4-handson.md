# CXL深 · L4 — 핸즈온: bias FSM을 모델→RTL로 만든다

:::tldr
**매체 확정 = 모델→RTL 하이브리드.** L3에서 상태·숫자로 내린 **bias coherence FSM**을 ① **Python 골든 모델**로 먼저 고정(실행 가능한 스펙) → ② **SystemVerilog RTL**로 구현 → ③ 모델을 **골든 scoreboard**로 대조 검증. 스타터 킷은 이미 repo에 있다(`handson/cxl-coherence/`). 골든 모델은 **완성·통과**, RTL은 **Nick 구현 파트**.
:::

> 이게 CXL深 사다리의 마지막 칸이자 semi-lab의 정체성 — "분석가가 아니라 **만드는 전문가**"가 실제로 드러나는 곳. L1~L3이 이해였다면 L4는 **산출물**이다.

## 1. 왜 하이브리드인가

| | 모델만 | RTL만 | **하이브리드 (선택)** |
|---|---|---|---|
| 속도 | 빠른 반복 | 느림 | 모델로 스펙 빨리 고정 후 RTL |
| 정합성 | 타이밍 감 없음 | 검증 기준 부재 | **모델 = 골든 레퍼런스** |
| 커리어 | 아키텍트 감 | 만드는 힘 | **둘 다 + 검증 스토리** |

핵심: **모델이 스펙이 되고, RTL이 구현이 되고, 검증이 둘을 잇는다.** codec/NVDLA에서 "골든 C 모델 vs RTL을 scoreboard로 대조"하던 그 흐름 — Nick의 20년 검증 근육이 그대로 자산이 되는 구조다.

```mermaid
graph LR
  L3["L3 설계감<br/>bias FSM·버짓"] --> M["① Python 골든 모델<br/>bias_fsm.py (완성)"]
  M --> R["② SystemVerilog RTL<br/>cxl_coh_fsm.sv (Nick 구현)"]
  M --> V["③ 교차 검증<br/>모델 = scoreboard"]
  R --> V
  V --> OUT["검증된 산출물<br/>(learn-in-public 자산)"]
```

## 2. 스코프 — 무엇을 만들고 무엇을 안 만드나

- ✅ **만든다:** CXL Type 2 HDM 한 영역의 **bias 소유권 FSM** — 상태(HOST/DEVICE bias), 전이(flip), 접근 라우팅(direct / home-agent / back-invalidation / illegal), 버전 분기(2.0 vs 3.0).
- ➕ **다음 단계:** 간이 **flit 링크 레이어**(프레이밍/CRC/retry) — FSM 검증이 끝나면.
- ❌ **안 만든다:** 전체 CXL 컨트롤러, 실제 PHY/SerDes, 정확한 타이밍 클로저. 이건 감각·구조 학습용 미니 프로젝트다.

## 3. Phase M — 골든 모델 (완성)

`handson/cxl-coherence/model/bias_fsm.py` — L3 §3의 규칙을 **실행 가능한 스펙**으로 고정했다. 핵심 규칙(이게 곧 RTL이 맞춰야 할 정답):

```python
# device_access : DEVICE_BIAS -> direct(빠름) / HOST_BIAS -> home_agent(느림)
# host_access   : HOST_BIAS   -> home_agent(정상)
#                 DEVICE_BIAS  -> 3.0: back_invalidate(합법) / 2.0: ILLEGAL(flip 필요)
# flip_to_device / flip_to_host : 소유권 전환 (공짜 아님 — flip thrash 주의)
```

실행하면 self-test가 기대 동작을 못박는다:

```bash
$ python model/bias_fsm.py
== CXL 3.0 ==
  [ok] device_access @DEVICE -> direct (fast)
  [ok] host_access @DEVICE (3.0) -> back-invalidation, legal
== CXL 2.0 ==
  [ok] host_access @DEVICE (2.0) -> ILLEGAL (needs flip)
PASS
```

- `link_budget.py`도 함께 — L3의 버짓을 재현(x16 Gen5/6 ≈ 62/119 GB/s, CXL.mem +110ns). RTL 성능 주장의 sanity-check 기준.

:::analogy
이 골든 모델 = codec의 **레퍼런스 디코더(C 모델)**. 비트스트림 대신 op 시퀀스를 먹이고, RTL 출력이 여기서 어긋나면 버그 — 똑같은 검증 철학이다.
:::

## 4. Phase R — RTL 구현 (▣ Nick 파트)

`handson/cxl-coherence/rtl/cxl_coh_fsm.sv` — 인터페이스·상태 인코딩·리셋·응답 valid는 **스켈레톤으로 완성**, `always_comb`의 next-state/route 디코드가 **너의 구현**이다.

```systemverilog
typedef enum logic { HOST_BIAS=1'b0, DEVICE_BIAS=1'b1 } bias_e;
// req_op:  0=device_access 1=host_access 2=flip_to_device 3=flip_to_host
// resp_route: 0=direct 1=home_agent 2=back_invalidate 3=illegal
always_comb begin
    next_state = state; resp_ok = 1'b0; resp_route = RT_ILLEGAL;
    // TODO(Nick): req_op case 문으로 골든 규칙 구현
end
```

- 리셋 = `HOST_BIAS`(골든과 동일), 1-cycle 응답은 이미 배선됨. **너는 진리표만 채우면 된다.**
- 집=EDA Playground / 회사=VCS 이중 트랙 그대로.

## 5. Phase V — 교차 검증 (모델 = scoreboard)

`tb/`에서 **같은 op 시퀀스**를 모델·RTL 양쪽에 먹이고 `(resp_ok, resp_route, state)`를 대조한다.

- **cocotb 경로(가벼움):** Python TB가 `bias_fsm.py`를 직접 import해 골든으로 쓰고, RTL DUT 출력과 매 사이클 비교. 랜덤 op + 불법 전이(2.0 device-bias host_access) 집중.
- **UVM 경로(정석):** nvdla/codec의 **프로토콜 체커 + 트래픽 제너레이터 + scoreboard** env 재사용. 골든 모델을 reference model로 래핑.
- **커버리지:** 두 버전(2.0/3.0) × 두 상태 × 네 op = 진리표 전 칸 + flip thrash 시퀀스.

## 6. 마일스톤

- [x] **M0** 골든 모델 + self-test PASS (스펙 고정) — *완료*
- [x] **M0.5** 링크 버짓 계산기 (성능 sanity 기준) — *완료*
- [ ] **M1** RTL `always_comb` 진리표 구현 → lint/compile
- [ ] **M2** cocotb 스모크: 골든 vs RTL 방향 시퀀스 일치
- [ ] **M3** 랜덤 + 불법 전이 커버리지, 2.0/3.0 both
- [ ] **M4** (확장) 간이 flit 링크 레이어 + retry

```check
Q: 하이브리드에서 "골든 모델"이 검증상 하는 역할을 한 문장으로 말하고, 왜 RTL을 먼저 짜지 않고 모델을 먼저 고정하는지 설명하라.
A: 골든 모델은 **reference/scoreboard** — RTL 출력이 맞는지 판정하는 '정답'이다. 모델을 먼저 고정하면 (1) 스펙이 실행 가능한 형태로 명확해지고(모호성 제거), (2) RTL을 짜는 순간부터 **자동 대조 기준**이 생겨 버그를 즉시 잡는다. RTL부터 짜면 "무엇이 맞는지"의 기준이 없어 검증이 주관적이 된다 — codec의 골든 C 모델 vs RTL 철학과 동일.
H: 무엇이 정답지 역할을 하나. 기준이 먼저 있어야 하는 이유.
```

```check
Q: 이 미니 프로젝트가 "전체 CXL 컨트롤러"가 아니라 bias FSM으로 스코프를 좁힌 게 왜 옳은 설계 결정인가?
A: bias FSM은 Type 2 코히런시의 **개념적 핵심**(소유권 상태·전이·back-invalidation)을 담으면서도, PHY/타이밍 클로저 같은 방대한 주변부 없이 **상태기계+진리표**로 자기완결된다 → 짧은 시간에 모델·RTL·검증 **전 사이클을 한 바퀴** 돌 수 있다. 학습 목적(감각+만드는 힘+검증 스토리)에 최대 레버리지. 넓게 벌리면 어디서도 완주 못 하는 게 함정.
H: 무엇을 배우려는 프로젝트인가. 완주 가능성 vs 완성도.
```

## 7. 참고

- 스타터 킷: `handson/cxl-coherence/` (README + model + rtl)
- [L3 · 설계감](#/cxl-L3) — 여기서 만든 FSM·버짓의 근거
- [CXL Consortium](https://computeexpresslink.org/) · [표준 · 공식 자료](#/cxl-standard)

---
**CXL深 사다리 완주 (L1→L4).** 다음 선택 — ① **flit 링크 레이어**로 핸즈온 확장, ② **Chiplet深 L1** 착수(공통 바닥 SerDes/SI 공유), ③ L1~L4 공개 전 [uvm-review류 게이트] 정독. Nick 지정.
