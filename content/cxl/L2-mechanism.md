# CXL深 · L2 — 작동 원리: 세 프로토콜 · Type · flit · coherence

:::tldr
CXL은 **PCIe PHY를 공유**하되 링크 협상에서 CXL 모드로 들어가, **`.io`/`.cache`/`.mem`** 세 프로토콜을 **flit 단위로 멀티플렉싱**한다. 디바이스는 어떤 프로토콜을 쓰느냐로 **Type 1/2/3**이 갈리고, coherence는 **bias 모드**(Type 2)와 **back-invalidation**(3.0)으로 관리된다. RTL 관점에선 **link layer + transaction layer 스택** — codec/NVDLA의 AXI/프로토콜 검증 경험이 그대로 전이된다.
:::

## 1. 물리 바닥 (복습) — 어느 레이어의 일인지

앞 [기반 · PCIe와 레이어](#/cxl-pcie)에서 스택을 해부했다. 한 줄 복습: CXL은 **PCIe PHY를 상속**(Flex Bus, alternate protocol negotiation)하고, `.io`는 **PCIe 스택 재사용**, `.cache`/`.mem`은 **CXL 전용 flit 링크 레이어**를 타며, **ARB/MUX**가 하나의 링크에 먹싱한다. 이 페이지의 프로토콜·flit·coherence는 전부 **트랜잭션/링크 레이어의 일** — PHY(SerDes/SI)는 공통 바닥으로 상속된 것이다.

> 즉 아래 내용은 "PHY 위 두 레이어(link·transaction)에서 무슨 일이 벌어지나"의 상세다.

## 2. 세 프로토콜 — 무엇을, 어느 방향으로

| | 방향 | 의미 | 일관성 | 기반 |
|---|---|---|---|---|
| **CXL.io** | 양방향 | 발견·열거·설정·DMA·인터럽트·에러 | 비일관 | PCIe TLP 그대로 |
| **CXL.cache** | **디바이스 → 호스트 메모리** | 디바이스가 호스트 메모리를 **캐시** | 일관 | 코히런시 엔진 |
| **CXL.mem** | **호스트 → 디바이스 메모리** | 호스트가 디바이스 메모리(HDM)를 **load/store** | 일관 | 메모리 프로토콜 |

- **`.io`는 항상 있다** — 발견·설정의 부트스트랩. 코히런시 없는 PCIe 의미론.
- **`.cache`는 디바이스가 주체** — 가속기가 호스트 데이터를 캐시 라인으로 끌어와 작업. 호스트 홈 에이전트가 일관성 추적.
- **`.mem`은 호스트가 주체** — 디바이스 메모리를 **HDM(Host-managed Device Memory)** 으로 호스트 주소공간에 매핑, 평범한 `load`/`store`로 접근.

**예시 — CXL.mem 읽기 한 번(Type 3 메모리 확장기):** CPU가 CXL 메모리 영역의 주소를 `load` → 홈 에이전트가 그 주소가 **HDM(디바이스 메모리)** 임을 디코드 → `.mem` 요청(`MemRd`)을 flit으로 링크에 실어 디바이스로 → 디바이스 컨트롤러가 자기 DRAM에서 캐시라인을 읽어 `MemData` flit으로 응답. **TLP/DLLP 없이 flit 경로** — 그래서 PCIe DMA보다 지연이 낮다.

```mermaid
sequenceDiagram
  participant C as CPU core
  participant HA as Home Agent (호스트)
  participant D as CXL Type3 컨트롤러
  C->>HA: load (HDM 주소)
  HA->>D: CXL.mem MemRd (flit)
  D->>D: 자체 DRAM 읽기
  D-->>HA: MemData (cacheline, flit)
  HA-->>C: 데이터 반환
```

> Type 3은 `.cache`가 없어 **디바이스가 호스트 캐시를 건드리지 않는다** → 위 흐름에 snoop·bias가 없다. Type 2였다면 여기에 coherence 협상(§5)이 낀다.

## 3. 디바이스 Type — 프로토콜 조합이 곧 정체성

```mermaid
graph TB
  subgraph T1["Type 1 — .io + .cache"]
    A1["가속기, 자체 메모리 없음<br/>호스트 메모리를 캐시<br/>예: SmartNIC, NIC형 가속기"]
  end
  subgraph T2["Type 2 — .io + .cache + .mem"]
    A2["가속기 + 자체 메모리(HDM)<br/>양방향 캐시 → bias 모드 필요<br/>예: GPU/연산 가속기"]
  end
  subgraph T3["Type 3 — .io + .mem"]
    A3["메모리 디바이스<br/>호스트가 디바이스 메모리 접근<br/>예: 메모리 확장기/풀(Astera Leo)"]
  end
```

- **Type 1** = `.io`+`.cache`. 디바이스가 **호스트 메모리만 캐시**, 자체 호스트-노출 메모리 없음. (코히런트 가속기/NIC)
- **Type 2** = `.io`+`.cache`+`.mem`. 디바이스가 **자체 메모리도** 갖고 **호스트 메모리도 캐시** → 양방향 → **coherence가 가장 복잡**(§5 bias).
- **Type 3** = `.io`+`.mem`. **메모리 확장/풀링**의 주역. 디바이스는 호스트 메모리를 캐시하지 않음 → 단순·저비용. **CXL 상용화 1차 물결**.

:::gotcha
**Type ↔ 프로토콜 매핑을 외워라, 그러나 진짜 핵심은 "왜 Type 3이 먼저 떴나"다.** Type 3은 `.cache`가 없어 디바이스가 호스트 일관성에 관여 안 함 → 컨트롤러가 단순·저지연·저리스크. 그래서 **메모리 확장기**(Astera Leo, 삼성·Micron CMM)가 CXL의 첫 양산 제품군이 됐다. Type 2(GPU coherent)는 bias·검증 복잡도가 커서 더 느리게 온다.
:::

## 4. flit — 멀티플렉싱의 단위

세 프로토콜은 **flit(flow control unit)** 으로 시분할 멀티플렉싱된다.

- **68-byte flit** — CXL 1.1/2.0. PCIe보다 **지연 최적화**(작은 고정 헤더, 빠른 디코드). `.cache`+`.mem`은 이 저지연 경로.
- **256-byte flit** — CXL 3.0 (PCIe 6.0 PAM4 / FLIT 모드와 정렬). 대역폭·FEC 효율↑.
- `.io`(PCIe TLP)와 `.cache`/`.mem`(CXL 플릿)이 **같은 링크에서 인터리빙** — 컨트롤러는 둘을 동시에 스케줄.

:::analogy
RTL로 보면 이건 **하나의 물리 링크 위 여러 가상 채널(VC) 아비트레이션**. codec의 다중 스트림 버스 아비터, NVDLA의 다중 트래픽 클래스 스케줄러와 같은 설계 문제 — 대역폭 보장 vs 지연 vs 기아 방지.
:::

## 5. Coherence — bias와 back-invalidation (L3 예고)

Type 2가 어려운 이유: **호스트와 디바이스가 같은 데이터를 동시에 캐시**할 수 있다.

- **Host bias** — 데이터 일관성을 **호스트 홈 에이전트**가 주도. 디바이스가 자기 메모리를 봐도 호스트를 거쳐 일관성 확인(안전·느림).
- **Device bias** — 디바이스가 자기 메모리를 **호스트 개입 없이** 접근(빠름). 디바이스가 "지금 내가 독점" 보장 시.
- **CXL 2.0**까지는 이 **bias 플립**으로 관리. **CXL 3.0**은 **back-invalidation**(메모리가 호스트 캐시를 무효화 요청) 추가 → 비로소 **여러 호스트의 진짜 메모리 sharing** 가능.

> bias 상태기계·snoop 흐름·정확한 latency 수치는 **L3 설계감**에서 정량화한다. 여기선 "왜 Type 2가 복잡하고, 3.0이 무엇을 풀었나"까지.

## 6. Latency — 왜 tiered memory인가

CXL.mem 접근은 로컬 DDR보다 **한 hop(PHY+컨트롤러+프로토콜) 더** 든다. 대략:

- **로컬 DDR** = 기준.
- **CXL.mem(직접 부착)** ≈ 로컬 DDR + 수십 ns 급(컨트롤러·PHY 왕복). NUMA-remote DRAM과 비슷한 체급.
- **스위치/fabric 경유** = 더 멀어짐(홉 누적).

> ⚠️ 정확한 수치는 컨트롤러·세대·구현마다 다르다 — L3에서 **링크 버짓으로 직접 계산**한다. L2의 결론: CXL은 **로컬 DRAM 대체가 아니라 "느리지만 큰" 계층** → **tiered memory**(뜨거운 데이터=HBM/DDR, 차가운 데이터=CXL)가 자연스러운 사용 모델.

```mermaid
graph LR
  CPU["CPU core"] -->|"~기준"| HBM["HBM/DDR (뜨거움·작음)"]
  CPU -->|"+한 hop"| CXL["CXL.mem (차가움·큼)"]
  CXL -.->|"+홉 누적"| FAB["CXL fabric pool"]
```

:::gotcha
**latency tax가 곧 NVIDIA가 스케일업을 NVLink로 가는 이유다.** GPU-GPU는 coherent 메모리 의미론보다 **순수 초고대역·저지연**이 우선 → CXL의 코히런시 오버헤드가 부담. CXL은 그래서 **CPU측 메모리 풀/확장**에서 이기고, GPU 스케일업은 NVLink/UALink가 가져간다. 이 분업을 모르면 표준 전쟁 지도를 못 읽는다.
:::

## 7. RTL 엔지니어의 진입점

CXL 컨트롤러를 블록으로 보면 익숙한 스택이다:

```
┌─────────────────────────────┐
│ Transaction Layer           │  ← .io/.cache/.mem 의미론, HDM 디코드, coherence 엔진
├─────────────────────────────┤
│ Link Layer                  │  ← flit 프레이밍, CRC/retry, VC 아비트레이션
├─────────────────────────────┤
│ PHY (PCIe 공유)             │  ← SerDes, 채널 EQ, 링크 협상  ← 공통 바닥(SerDes/SI)
└─────────────────────────────┘
```

- **핸즈온 후보(L4):** link layer의 **flit 프레이밍/retry**, transaction layer의 **HDM 디코드 + 간이 coherence FSM**을 모델/RTL로. codec/NVDLA의 **AXI 마스터/슬레이브 + 프로토콜 체커 + 트래픽 제너레이터** 검증 환경이 그대로 재사용된다.

```check
Q: 어떤 디바이스가 "CXL.io + CXL.mem만 쓰고 CXL.cache는 안 쓴다." 이 디바이스의 Type은? 왜 이 조합이 CXL의 첫 양산 물결이 됐는지 코히런시 복잡도 관점에서 설명하라.
A: **Type 3 (메모리 확장기/풀)**. `.cache`가 없으니 디바이스가 호스트 메모리를 캐시하지 않음 → 디바이스는 호스트 일관성 프로토콜에 *참여하지 않는다* → 컨트롤러가 단순(코히런시 엔진·bias·snoop 불필요)·저지연·저검증리스크. 그래서 Astera Leo·삼성/Micron CMM 같은 메모리 확장기가 CXL 첫 양산이 됐다. 반대로 Type 2(GPU)는 양방향 캐시 + bias FSM이라 훨씬 늦다.
H: 세 프로토콜 중 무엇이 빠졌나, 그게 코히런시 부담을 어떻게 줄이나.
```

```check
Q: CXL.mem이 로컬 DDR을 '대체'하지 못하는 물리적 이유 한 가지와, 그 결과 업계가 채택한 사용 모델의 이름을 대라.
A: 물리적 이유 = **추가 hop의 latency**(PHY+컨트롤러+프로토콜 왕복으로 로컬 DDR보다 수십 ns+ 높음, NUMA-remote 체급). 결과 사용 모델 = **tiered memory(메모리 티어링)** — 뜨거운 데이터는 HBM/DDR, 차가운/대용량은 CXL. CXL은 '느리지만 큰' 계층으로 포지셔닝.
H: 빠르기로 못 이기면 무엇으로 이기나(용량). 데이터 온도.
```

## 8. 참고 링크

- [CXL Consortium](https://computeexpresslink.org/) — .io/.cache/.mem·Type·flit·coherence 스펙
- [Wikipedia · Compute Express Link](https://en.wikipedia.org/wiki/Compute_Express_Link) — Type 1/2/3·버전 요약
- [SNIA](https://www.snia.org/) — HDM·티어링 활용 자료

---
**다음 → [심화 · CXL vs NVLink](#/cxl-nvlink):** NVIDIA 상대 기술(NVLink·C2C·NVSwitch·Fusion) 분석 — 어디서 경쟁하고 어디서 상보적인가. **그다음 사다리 → [L3 설계감](#/cxl-L3):** 링크 버짓·latency를 *숫자로*, bias FSM·snoop 흐름. **핸즈온(L4):** link/transaction 레이어 모델·RTL.
