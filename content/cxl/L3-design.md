# CXL深 · L3 — 설계감: 숫자로 내려가기

:::tldr
L1~L2가 "무엇을·왜"였다면 **L3는 "얼마나"** 다. 세 가지를 숫자·상태로 내린다: **① 링크 버짓**(대역폭이 어디서 오고 무엇이 깎나) · **② latency 분해**(왜 CXL.mem이 한 hop 더 드나, 구성요소별) · **③ coherence FSM**(bias 상태·전이, back-invalidation). 이 세 개가 L4 핸즈온에서 **모델/RTL로 만들 대상**이다.
:::

> ⚠️ **정확도 경계 (먼저):** 아래 수치는 세대·구현·벤더마다 다르다. 목적은 *정답 표*가 아니라 **버짓을 스스로 세우는 감각**이다. 정확한 값은 PCIe/CXL 사양·벤더 데이터시트로 확정하라 — L3의 산출물은 "어떤 항을 더하고 무엇이 지배적인가"를 아는 것.

## 1. 링크 버짓 — 대역폭은 어디서 오나

CXL은 PCIe PHY를 상속하므로 대역폭은 **PCIe 세대가 정한다**. 유효 대역폭의 골격:

```
유효 BW ≈ (레인 수) × (레인당 전송률) × (인코딩 효율) × (1 − 프로토콜 오버헤드)
```

| 항 | PCIe 5.0 (CXL 2.0) | PCIe 6.0 (CXL 3.0) |
|---|---|---|
| 레인당 전송률 | 32 GT/s (NRZ) | 64 GT/s (**PAM-4**) |
| 인코딩 | 128b/130b (≈98.5%) | FLIT + **FEC** (고정 오버헤드) |
| x16 raw (편방향) | 32 × 16 ≈ 512 Gb/s | 64 × 16 ≈ 1024 Gb/s |
| ≈ 유효 (편방향) | **≈ 63 GB/s** | **≈ 121 GB/s** |

- **자릿수 감:** x16 한 방향이 Gen5 ~64 GB/s → Gen6 ~128 GB/s. vs-NVLink에서 본 NVLink5 ~1.8 TB/s와 **10배 이상 차이** — CXL이 대역폭 경쟁을 안 하는 이유가 여기 숫자로 박힌다.
- **무엇이 깎나:** PAM-4는 심볼당 2비트로 대역폭을 2배로 올리지만 **SNR이 나빠져 FEC가 필수** → FEC·flit 헤더·CRC가 유효 대역폭을 수 % 깎는다. 이게 **flit 크기**(68B→256B) 설계의 이유: 큰 flit일수록 헤더 오버헤드 비율↓, 대신 지연 입자도↑.

:::analogy
codec의 **비트레이트 버짓**과 똑같은 사고다: 총 대역(채널) − 헤더/보호(FEC·CRC) = 페이로드. codec에서 "컨테이너·NAL 오버헤드 빼고 실효 비트레이트" 계산하던 감각이 그대로 링크 버짓으로 전이된다.
:::

## 2. Latency 분해 — 왜 한 hop 더인가

CXL.mem 접근이 로컬 DDR보다 느린 건 **경로에 계층이 더 끼기 때문**. 로컬 DDR은 CPU 메모리 컨트롤러 직결이지만, CXL.mem은 **PHY → 링크 레이어(flit) → CXL 컨트롤러 → 미디어**를 왕복한다.

<figure class="fig">
  <svg viewBox="0 0 460 150" role="img" aria-label="로컬 DDR과 CXL.mem 지연 구성 비교">
    <text class="f-dim" x="4" y="34" font-size="10.5">로컬 DDR</text>
    <rect class="f-mem" x="120" y="20" width="130" height="22" rx="3"/>
    <text class="f-on" x="185" y="35" text-anchor="middle" font-size="9.5" style="fill:var(--on-accent)">미디어 접근 ~90ns</text>
    <text class="f-dim" x="4" y="86" font-size="10.5">CXL.mem</text>
    <rect class="f-acc"  x="120" y="72" width="72"  height="22" rx="2"/>
    <rect class="f-acc2" x="192" y="72" width="58"  height="22" rx="0"/>
    <rect class="f-warn" x="250" y="72" width="58"  height="22" rx="0"/>
    <rect class="f-mem"  x="308" y="72" width="130" height="22" rx="2"/>
    <g font-size="8.5" text-anchor="middle" class="f-on">
      <text x="156" y="87" style="fill:var(--on-accent)">PHY</text>
      <text x="221" y="87" style="fill:var(--on-accent)">link</text>
      <text x="279" y="87" style="fill:var(--on-accent)">ctrl</text>
      <text x="373" y="87" style="fill:var(--on-accent)">미디어</text>
    </g>
    <text class="f-faint" x="120" y="118" font-size="9">← 로컬 대비 +한 hop(PHY+link+controller) ≈ +100~150ns · NUMA-remote 체급 →</text>
    <text class="f-faint" x="120" y="134" font-size="9">근사치 · 세대/구현마다 다름 — 스위치/fabric 경유 시 홉당 더 누적</text>
  </svg>
  <figcaption>같은 미디어라도 CXL은 앞단 계층이 지연을 더한다 — 그래서 "느리지만 큰" 티어</figcaption>
</figure>

- **지배 항:** 추가 지연의 대부분은 **컨트롤러 + 링크 레이어 왕복**. PHY도 무시 못 함(SerDes·EQ).
- **설계 레버:** flit을 작게(68B) = 지연 최적, 크게(256B) = 대역폭·FEC 효율. **지연 vs 대역폭 트레이드오프**가 flit 설계에 박혀 있다.
- **결론(L2 재확인):** CXL.mem은 로컬 DDR **대체가 아니라 계층**. tiered memory가 유일하게 말이 되는 사용 모델.

## 3. Coherence FSM — bias의 상태와 전이

Type 2(가속기+자체 메모리)가 어려운 핵심: **호스트와 디바이스가 같은 HDM을 두고 누가 "주인"이냐**를 상태로 관리해야 한다. 이게 **bias 상태기계**다.

```mermaid
stateDiagram-v2
  [*] --> HostBias
  HostBias --> DeviceBias: flip (디바이스 독점 선언)
  DeviceBias --> HostBias: flip back (호스트 접근 필요)
  HostBias --> HostBias: 디바이스가 자기 HDM 접근 = 홈에이전트 경유 (안전·느림)
  DeviceBias --> DeviceBias: 디바이스 직접 접근 (빠름, 호스트 캐싱 없음 보장)
```

- **Host bias** — 일관성 주도권이 **호스트 홈 에이전트**. 디바이스가 자기 메모리를 봐도 호스트를 거쳐 확인 → 안전하지만 느림.
- **Device bias** — 디바이스가 **호스트 개입 없이** 자기 HDM 직접 접근 → 빠름. 단 "지금 호스트가 이 라인을 캐시 안 함"이 보장돼야 함.
- **flip 비용:** bias 전환은 공짜가 아니다(동기화·캐시 상태 정리). 커널/드라이버가 워크로드 국소성에 맞춰 flip을 관리 → **잘못 치면 flip thrash**.
- **CXL 3.0 back-invalidation:** 메모리(디바이스) 쪽이 **호스트 캐시를 무효화 요청**할 수 있게 됨 → 비로소 여러 호스트의 **진짜 sharing**이 성립. bias만으로는 불가능했던 것.

:::gotcha
**bias FSM은 "캐시 코히런스 프로토콜 상태기계"의 축소판이다.** RTL 검증에서 MESI/MOESI 스눕 시퀀스, 락스텝 체커를 다뤘다면 그 근육이 그대로 쓰인다 — 차이는 **경계가 칩 안 코어간이 아니라 링크 건너 호스트↔디바이스**라는 것. flip thrash = codec에서 겪던 "캐시/버퍼 핑퐁"과 같은 병리.
:::

## 4. 풀링 vs sharing — 정량 감각

| | **풀링 (2.0)** | **sharing (3.0)** |
|---|---|---|
| 의미 | 한 풀에서 호스트별로 용량 **할당**(배타적) | 여러 호스트가 **같은** 메모리를 coherent 접근 |
| 필요 기술 | 스위치 + HDM 재할당 | back-invalidation |
| 이득 | 스트랜디드 DRAM 회수 (TCO) | 공유 데이터셋·메시징 zero-copy |
| 난이도 | 낮음 (Type 3) | 높음 (일관성 fabric) |

- **왜 풀링이 먼저 돈이 되나:** 데이터센터에서 서버별 DRAM은 평균 **수십 %가 유휴/스트랜디드**. 풀로 묶어 회수하면 같은 성능에 DRAM 구매량↓ = 직접적 TCO 절감. sharing은 더 크지만 소프트웨어·일관성 성숙이 필요.

## 5. 무엇을 설계/모델링하나 — L4로 가는 다리

L3의 세 덩어리는 각각 **핸즈온 대상**이 된다:

| L3 개념 | L4에서 만들 것 | 검증 포인트 |
|---|---|---|
| 링크 버짓 | 대역폭·오버헤드 계산 모델 | flit 크기 → 유효 BW 곡선 |
| latency 분해 | hop별 지연 누적 모델 | 로컬 vs CXL vs fabric |
| bias FSM | **coherence 상태기계** (모델 or RTL) | flip 시퀀스·불법 전이 체커 |
| flit 경로 | link layer flit 프레이밍/retry | CRC·재전송·VC 아비트레이션 |

- **가장 "만들기 좋은" 후보:** **bias/coherence FSM** + **간이 flit 링크 레이어**. 둘 다 상태·프로토콜 중심이라 **codec/NVDLA의 프로토콜 체커·트래픽 제너레이터 검증 환경이 그대로 재사용**된다.
- 매체(모델 vs RTL)는 L4에서 확정 — 같은 FSM을 **Python 골든 모델**로 짤지, **SystemVerilog RTL + UVM 체커**로 짤지가 갈린다.

```check
Q: PCIe 6.0가 5.0 대비 레인당 전송률은 2배(32→64 GT/s)인데, 그 2배가 "공짜"가 아닌 이유와, 그 대가가 flit 설계에 남긴 흔적을 설명하라.
A: 6.0은 **PAM-4**(심볼당 2비트)로 대역폭을 2배로 올리지만, 다치 신호라 **SNR이 나빠져 FEC(전방오류정정)가 필수**가 된다. FEC·헤더·CRC는 유효 대역폭을 깎는 고정 오버헤드 → 이를 상쇄하려 **flit을 크게(68B→256B)** 만들어 헤더 비율을 낮춘다. 대신 큰 flit은 **지연 입자도**가 커져 latency-대역폭 트레이드오프가 생긴다. 즉 "2배 대역폭"의 대가 = FEC 오버헤드 + flit 설계 긴장.
H: PAM-4가 왜 FEC를 부르나. 오버헤드를 줄이려 flit을 어떻게 바꿨나.
```

```check
Q: CXL 2.0의 bias 모드만으로는 "여러 호스트가 같은 메모리를 공유"가 안 되고 3.0 back-invalidation이 필요한 이유를, 상태기계 관점에서 설명하라.
A: bias는 **한 디바이스 HDM의 주인이 호스트냐 디바이스냐**를 관리하는 상태기계다 — 단일 소유권 모델이라, 여러 호스트가 동시에 같은 라인을 캐시하면 **누가 최신인지 무효화할 메커니즘이 없다**. back-invalidation은 **메모리 측이 호스트 캐시를 능동적으로 무효화**할 수 있게 해, 공유 라인이 갱신될 때 다른 호스트 캐시를 정리 → 비로소 다중 호스트 coherent sharing이 성립. 즉 bias(소유권 flip)만으론 부족하고, **역방향 무효화 경로**가 추가돼야 진짜 sharing이 된다.
H: bias가 관리하는 건 몇 명의 소유권인가. 공유하려면 누가 누구 캐시를 무효화해야 하나.
```

## 6. 참고 링크

- [CXL Consortium · 사양](https://computeexpresslink.org/) — flit·coherence·bias 정의의 1차 출처
- [PCI-SIG](https://pcisig.com/) — PCIe 5.0/6.0 전송률·PAM-4·FLIT 근거
- [표준 · 공식 자료](#/cxl-standard) — 버전·관련표준 지형

---
**다음 → L4 · 핸즈온:** L3의 FSM·링크 버짓을 **실제로 만든다**. 매체(**Python 골든 모델 vs SystemVerilog RTL+UVM**)는 Nick 확정 사항 — 정해지면 이 자리에서 미니 프로젝트로 구현·검증한다.
