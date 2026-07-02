# CXL深 · 기반 — PCIe 위에서: 레이어의 의미와 역할 분담

:::tldr
"CXL은 PCIe 위에서 돈다"는 말의 실체는 **프로토콜 스택 레이어링**이다. PCIe는 세 레이어(**Physical → Data Link → Transaction**)로 나뉘고, 각 레이어는 *한 가지 책임*만 진다. CXL은 이 중 **맨 아래(PHY)를 그대로 상속**하고, 그 위에서 트래픽을 셋으로 가른다 — `.io`는 **PCIe 스택을 재사용**, `.cache`/`.mem`은 **CXL 전용 링크 레이어**로 저지연 경로를 탄다. 둘은 **ARB/MUX**가 하나의 물리 링크에 실어 보낸다. 즉 PCIe = *바닥과 관리 평면*, CXL = *그 위의 coherent 의미론*.
:::

> 앞 [L1 인지](#/cxl-L1)에서 "CXL은 PCIe PHY 위 coherent load/store"라고 했다. 이 페이지는 그 한 문장을 **레이어 단위로 해부**한다. 여기를 통과해야 [L2 작동원리](#/cxl-L2)의 프로토콜·flit·coherence가 "어느 레이어의 일인지" 정확히 꽂힌다.

## 1. "레이어(layer)"란 무엇인가 — 왜 CXL이 PCIe에 올라탈 수 있나

레이어 = **책임의 분리**. 각 레이어는 (a) 위 레이어에 *정해진 서비스*를 제공하고, (b) 아래 레이어와 *정해진 인터페이스*로만 대화한다. 그래서 한 레이어를 갈아끼워도 다른 레이어는 안 바뀐다.

- PHY를 Gen5(32 GT/s)→Gen6(64 GT/s, PAM4)로 올려도 **트랜잭션 의미론(읽기/쓰기)은 그대로**.
- 거꾸로, **새 상위 프로토콜(CXL.cache)을 얹어도 PHY·SerDes·SI는 재사용**.

:::analogy
RTL 설계의 **계층적 추상화**와 같다. AXI 인터커넥트 위에 여러 마스터를 붙일 때, 각 마스터는 AXI 프로토콜 계약만 지키면 되고 물리 배선·타이밍 클로저는 신경 안 쓴다. PHY/링크/트랜잭션 = *신호무결성 / 신뢰전송 / 의미론*의 분업. CXL이 "PCIe 위에 올라탄다"는 건, **검증 끝난 하위 레이어를 상속하고 상위에서 코히런시만 새로 짠다**는 뜻 — semi-lab이 반복하는 "SerDes/SI가 공통 바닥"의 정확한 기술적 근거.
:::

## 2. PCIe 스택 — 세 레이어, 각자의 한 가지 일

```mermaid
graph TB
  subgraph TL["Transaction Layer — '무엇을'"]
    T["TLP 생성/해석 · 메모리/IO/config 読写 · 완료(completion)<br/>주소 라우팅 · 순서 규칙(ordering) · TC/VC · posted vs non-posted"]
  end
  subgraph DL["Data Link Layer — '틀림없이'"]
    D["DLLP · 시퀀스번호 · LCRC · ACK/NAK 재전송<br/>크레딧 기반 흐름제어 (링크 파트너 간 신뢰전송)"]
  end
  subgraph PL["Physical Layer — '전선 위로'"]
    P["SerDes · 인코딩(128b/130b, Gen6 PAM4+FEC/FLIT) · LTSSM 링크훈련<br/>레인 디스큐 · 이퀄라이제이션 (비트/심볼을 채널로)"]
  end
  TL --> DL --> PL
```

| 레이어 | 책임 한 줄 | 핵심 산물 | 실패하면 |
|---|---|---|---|
| **Transaction** | *무엇을* 하는가 (의미) | **TLP**(Transaction Layer Packet) | 잘못된 데이터·순서 |
| **Data Link** | *틀림없이* 전달 | **DLLP**, ACK/NAK, LCRC, 크레딧 | 손실·재전송 폭주 |
| **Physical** | *전선 위로* 실어보냄 | 심볼·LTSSM 링크업 | 링크 다운·비트에러 |

**예시 — 평범한 PCIe 메모리 읽기:** 트랜잭션 레이어가 `MemRd` **TLP**를 만든다 → 데이터링크가 시퀀스번호·LCRC를 붙이고 크레딧 확인 후 내려보낸다 → PHY가 SerDes로 직렬화해 채널로 쏜다 → 반대편에서 역순으로 올라가 `Completion` TLP로 데이터가 돌아온다. **이 경로가 "producer-consumer DMA" — 비일관(non-coherent)이다.** (L1 §2에서 CXL이 넘어서려던 바로 그 모델.)

## 3. Flex Bus — 한 물리 링크, 두 인격

CXL은 **별도 커넥터·PHY를 만들지 않는다.** 같은 물리 링크가 상황에 따라 **PCIe** 또는 **CXL**로 뜬다 — 이 겸용 링크를 **Flex Bus**라 부른다. 어느 인격으로 뜰지는 **링크 훈련(LTSSM) 중 협상**으로 정해진다.

```mermaid
sequenceDiagram
  participant A as Downstream (Host RC)
  participant B as Upstream (Device)
  A->>B: 수정된 TS1/TS2 (alternate protocol = CXL 지원 표시)
  B->>A: 수정된 TS1/TS2 (CXL 지원 응답)
  Note over A,B: 양쪽 모두 CXL 지원 + 합의?
  alt 합의
    A->>B: 링크업 = CXL 모드 (.io + .cache + .mem)
  else 미지원/불합의
    A->>B: 링크업 = 표준 PCIe (fallback)
  end
```

- 협상은 **PCIe 링크 훈련의 ordered set(TS1/TS2)에 얹혀** 진행된다 — 즉 *PCIe 메커니즘을 빌려* CXL로 전환.
- 합의 안 되면 **조용히 PCIe로 폴백** → 하위호환. (CXL 슬롯에 PCIe 카드 꽂아도 동작하는 이유.)

## 4. CXL 모드의 스택 — 어디서 갈라지나

CXL 모드로 뜨면 트래픽이 **두 경로**로 갈린다. 이게 이 페이지의 핵심 그림이다.

```mermaid
graph TB
  IO[".io<br/>발견·설정·DMA·인터럽트<br/>(비일관)"]
  CM[".cache + .mem<br/>coherent load/store<br/>(저지연)"]
  subgraph S1["PCIe 스택 재사용"]
    IOT["PCIe Transaction (TLP)"] --> IOD["PCIe Data Link (DLLP)"]
  end
  subgraph S2["CXL 전용 스택"]
    CMT["CXL.cache/.mem Transaction"] --> CML["CXL Link Layer (flit)"]
  end
  IO --> IOT
  CM --> CMT
  IOD --> MUX["ARB / MUX (아비트레이션·먹싱)"]
  CML --> MUX
  MUX --> PHY["Flex Bus PHY (PCIe 논리PHY + 전기PHY) — 공통 바닥"]
```

- **`.io`** → **PCIe 트랜잭션+데이터링크 레이어를 그대로** 통과. 관리 평면(enumeration·config·DMA). PCIe와 동일한 오버헤드·지연.
- **`.cache` / `.mem`** → **CXL 전용 트랜잭션+링크 레이어**. flit 기반, **지연 최적화**. coherence·메모리 메시지가 여기로.
- **ARB/MUX** → 두 스택을 **하나의 물리 링크에 인터리빙**. 대역폭 배분·아비트레이션이 여기서 일어난다.
- **Flex Bus PHY** → 공유 바닥. 여기가 SerDes/SI.

:::gotcha
**"CXL은 PCIe보다 빠르다"는 반쪽 진실이다.** `.io`는 PCIe 스택을 그대로 타므로 **PCIe와 똑같은 지연**이다. 빨라지는 건 `.cache`/`.mem`뿐 — 이들은 무거운 TLP/DLLP를 우회하는 **전용 flit 링크 레이어**를 타기 때문. 그래서 부팅·설정(.io)은 PCIe 속도, 데이터 평면(.cache/.mem)은 저지연 — **한 링크 안에서 두 지연 등급이 공존**한다. ARB/MUX가 이 둘의 대역폭을 나눈다.
:::

## 5. 역할 분담 — PCIe가 하는 일 vs CXL이 더하는 일

| 일 | PCIe가 담당 | CXL이 더함 |
|---|---|---|
| **전기·SerDes·링크훈련(PHY)** | ✅ 전부 | (상속) |
| **신뢰전송·흐름제어(Data Link)** | ✅ (.io 경로) | `.cache`/`.mem`용 **전용 링크 레이어** 별도 |
| **발견·열거·설정(enumeration)** | ✅ (CXL.io = PCIe) | (그대로 사용) |
| **DMA·인터럽트** | ✅ (CXL.io) | (그대로 사용) |
| **캐시 일관성(coherence)** | ❌ 없음 | ✅ `.cache`/`.mem` + 홈 에이전트·bias·back-inval |
| **디바이스 메모리를 호스트 주소공간에 매핑(HDM)** | ❌ | ✅ `.mem` |
| **저지연 coherent 경로** | ❌ | ✅ flit 링크 레이어 |

한 줄 요약: **PCIe = 바닥(PHY) + 관리 평면(.io). CXL = 그 위에 얹은 coherent 데이터 평면(.cache/.mem).**

## 6. RTL 엔지니어의 렌즈

이 스택은 검증 엔지니어에게 낯익다. **레이어 = 검증 경계.**

- **PHY** — SerDes/SI·PLL·이퀄라이제이션. (아날로그/혼성, 별도 팀 영역)
- **Link Layer** — flit 프레이밍·CRC·retry·크레딧: **프로토콜 체커 + 에러주입** 검증. codec/NVDLA의 링크 레벨 검증과 동형.
- **Transaction Layer** — 의미론·순서·HDM 디코드·coherence FSM: **스코어보드 + 레퍼런스 모델**로 검증.
- **ARB/MUX** — 다중 클래스 아비터: codec 다중 스트림 아비터·NVDLA 트래픽 클래스 스케줄러와 **같은 설계 문제**(대역폭 보장 vs 지연 vs 기아).

> 즉 CXL 컨트롤러의 핸즈온(L4) 진입점은 **link layer의 flit/retry**와 **ARB/MUX 아비터** — 20년 검증 자산이 그대로 재사용된다.

## 7. 참고 링크

- [CXL Consortium](https://computeexpresslink.org/) — 스펙·화이트페이퍼 (CXL.io/.cache/.mem, Flex Bus, ARB/MUX 정의)
- [PCI-SIG](https://pcisig.com/) — PCIe 베이스 스펙 (3-layer 스택·LTSSM·TLP/DLLP)
- [Wikipedia · Compute Express Link](https://en.wikipedia.org/wiki/Compute_Express_Link) · [PCI Express](https://en.wikipedia.org/wiki/PCI_Express) — 빠른 개요
- [SNIA](https://www.snia.org/) — CXL 메모리·티어링 교육 자료

```check
Q: "CXL은 PCIe보다 저지연"이라는 말이 왜 반쪽만 맞나? 세 프로토콜을 레이어 경로로 나눠 설명하라.
A: `.io`는 **PCIe의 트랜잭션(TLP)+데이터링크(DLLP) 스택을 그대로** 타므로 지연이 PCIe와 동일하다. 저지연은 `.cache`/`.mem`에만 해당 — 이들은 무거운 TLP/DLLP를 우회하고 **CXL 전용 flit 링크 레이어**를 타기 때문. 세 프로토콜이 ARB/MUX에서 한 PHY로 먹싱되므로, 한 링크 안에 '관리 평면(.io, PCIe 지연)'과 '데이터 평면(.cache/.mem, 저지연)' 두 등급이 공존한다.
H: 어느 프로토콜이 PCIe 스택을 재사용하고, 어느 것이 전용 링크 레이어를 쓰나.
```

```check
Q: Flex Bus 링크가 부팅 때 PCIe 카드를 꽂아도 동작하고, CXL 디바이스를 꽂으면 CXL로 뜨는 메커니즘의 이름과 원리는?
A: **Alternate protocol negotiation** (링크 훈련 LTSSM 중 수정된 TS1/TS2 ordered set으로 CXL 지원을 교환). 양쪽이 CXL을 지원하고 합의하면 CXL 모드(.io+.cache+.mem)로, 아니면 **표준 PCIe로 폴백**. 즉 CXL 전환 자체가 PCIe의 링크훈련 메커니즘에 얹혀 이뤄지므로 하위호환이 보장된다.
H: PCIe 링크훈련의 어느 단계에, 무엇을 얹어 협상하나.
```

---
**다음 → [L2 작동원리](#/cxl-L2):** 이제 각 프로토콜의 *내부* — `.mem` 읽기 트랜잭션 흐름, Type 1/2/3, flit 구조, coherence(bias/back-invalidation).
