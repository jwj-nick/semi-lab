# CXL深 · L1 — 인지: 무엇을, 왜, 어느 벽

:::tldr
**CXL(Compute Express Link)** = PCIe 물리 계층 위에 얹은 **캐시 일관성(coherent) load/store 인터커넥트**. 가속기·메모리를 CPU와 *같은 메모리 공간*으로 묶어, **메모리 벽**(용량·스트랜딩)과 **인터커넥트 벽**(코히런시 없는 PCIe)을 동시에 친다. 핵심 동기 = **메모리를 박스 밖으로 빼서 풀링·티어링**.
:::

## 1. 어느 벽인가 — 병목 지도에서의 자리

CXL은 [병목 지도](#/bottleneck-map)의 **memory ↔ interconnect 경계**에 꽂힌다.

- **Memory 벽:** GPU/서버당 HBM·DDR 용량은 고정인데 모델·KV-cache는 커진다 → 한 박스에 메모리가 **스트랜딩**(남아도 못 빌려줌)된다. CXL은 이 메모리를 **공유 풀**로 만든다.
- **Interconnect 벽:** PCIe는 데이터를 *옮길* 수는 있어도 **coherent하게 공유**하지 못한다. 가속기가 호스트 메모리를, 호스트가 가속기 메모리를 *캐시 가능한 load/store*로 보려면 새 의미론이 필요하다 — 그게 CXL.

## 2. PCIe로는 왜 안 되는가

PCIe는 **producer-consumer DMA** 모델이다. 디바이스가 호스트 메모리를 읽고 쓰지만, 그 접근은 **비일관(non-coherent)** — 캐시 라인 단위로 하드웨어가 일관성을 보장하지 않는다. 그래서:

- 가속기가 호스트 데이터를 쓰려면 **명시적 DMA + 동기화**. 세밀한 공유(fine-grained sharing)는 비싸다.
- 디바이스에 붙은 메모리는 호스트가 **일반 메모리처럼(`load`/`store`) 못 본다** — 별도 주소공간, 드라이버 매개.
- 메모리는 **물리적으로 그 박스에 갇힌다** — 옆 서버가 굶어도 못 빌려준다.

:::analogy
RTL 검증으로 치면 PCIe는 **메시지-패싱 testbench 인터페이스**(mailbox로 트랜잭션 던지기)에 가깝고, CXL은 **공유 메모리 + 코히런시 모델**(여러 마스터가 같은 주소를 캐시, 하드웨어가 일관성 유지)에 가깝다. AXI 위에 ACE/CHI 코히런시를 얹은 것과 같은 도약.
:::

## 3. CXL이 바꾸는 것 — 한 PHY, 세 의미론

CXL은 **PCIe와 같은 전기 PHY**(같은 레인·속도)를 쓰되, 링크 협상 단계에서 **CXL 모드**로 전환해 세 가지 프로토콜을 멀티플렉싱한다:

| 프로토콜 | 한 줄 | 코히런시 |
|---|---|---|
| **CXL.io** | PCIe 그대로 — 발견·설정·DMA·인터럽트 | 비일관 |
| **CXL.cache** | 디바이스가 **호스트 메모리를 캐시** | 일관 |
| **CXL.mem** | 호스트가 **디바이스 메모리를 load/store** | 일관 |

> "PCIe 위에 얹는다"는 게 레이어 단위로 무슨 뜻인지 — PCIe가 담당하는 일과 CXL이 더하는 일, ARB/MUX·Flex Bus 협상 — 은 바로 다음 [기반 · PCIe와 레이어](#/cxl-pcie)에서 해부한다. 세 프로토콜의 *내부* 구조·flit·Type은 [L2 작동원리](#/cxl-L2)에서.

## 4. 버전 한눈에 — 무엇이 풀렸나

```mermaid
graph LR
  A["CXL 1.1<br/>직접 부착<br/>device↔host 1:1"] --> B["CXL 2.0<br/>스위칭 +<br/>메모리 풀링"]
  B --> C["CXL 3.x<br/>fabric +<br/>메모리 sharing<br/>(back-invalidate)"]
```

- **1.1** — CPU에 디바이스 **직접 부착**. 메모리 확장기의 시작.
- **2.0** — **싱글 레벨 스위치** + **메모리 풀링**: 여러 호스트가 한 풀에서 용량을 *할당*받음(아직 *공유*는 아님).
- **3.x** — **멀티 레벨 fabric** + **메모리 sharing**: 여러 호스트가 *같은* 메모리를 coherent하게 공유(3.0 **back-invalidation**이 가능케 함).

## 5. 왜 지금 — why-now 인과 사슬

LLM이 **메모리 용량·대역폭 바운드** → GPU당 HBM 부족 → 스트랜디드 DRAM 회수 + 티어링 수요 → **CXL.mem 확장·풀링**이 데이터센터 TCO 레버. 동시에 **NVIDIA는 스케일업을 NVLink(독자)로** 묶어 CXL을 메모리 확장에 한정시키려 함 → **개방 표준 vs 독자** 전쟁의 한 전선.

:::gotcha
**CXL ≠ NVLink 대체가 아니다.** CXL은 본질이 **CPU 중심 coherent 메모리 확장/풀링**. GPU-GPU 초고대역 스케일업은 NVLink·UALink의 영역. 둘을 같은 칸에 놓으면 플레이어 지도를 오독한다 — CXL의 1차 전장은 **메모리 벽**이다.
:::

## 6. 플레이어 한 줄 + 실물 예시

[플레이어 지도](#/player-map) CXL 칸: **Astera Labs**(Leo 컨트롤러·Aries 리타이머) · **Marvell Structera** · **Montage MXC** · **Panmnesia**🇰🇷(fabric/스위치) · **Broadcom Atlas**(스위치) · **MemVerge**(티어링 SW). 호스트: Intel(원조)·AMD / 메모리: 삼성·SK하이닉스·Micron(CMM 모듈).

**실물로 잡기:** CXL의 첫 양산 형태는 대개 **메모리 확장 모듈(CMM)** 또는 **컨트롤러 칩**이다 — 예: Astera **Leo**(CXL 메모리 컨트롤러 SoC), 삼성·Micron의 **CXL 메모리 모듈(E3.S 폼팩터, DDR을 CXL로 노출)**. 서버 입장에선 "PCIe 슬롯에 꽂았는데 OS가 *느리지만 큰 DRAM*으로 인식하는" 디바이스다. (이게 왜 Type 3인지는 [L2](#/cxl-L2)에서.)

## 7. 참고 링크

- [CXL Consortium](https://computeexpresslink.org/) — 표준 원본·화이트페이퍼
- [Wikipedia · Compute Express Link](https://en.wikipedia.org/wiki/Compute_Express_Link) — 버전·개요
- [SNIA](https://www.snia.org/) — 메모리 티어링·CXL 활용 교육 자료

```check
Q: PCIe가 멀쩡히 데이터를 옮기는데, CXL.cache/.mem이 추가로 푸는 문제는 정확히 무엇인가? 한 단어로 그 차이의 핵심을 말하고, 그게 '메모리 풀링'을 왜 가능케 하는지 설명하라.
A: 핵심 단어 = **코히런시(cache coherence)**. PCIe는 비일관 DMA라 디바이스/호스트가 같은 메모리를 캐시 가능한 load/store로 안전하게 공유 못 한다. CXL.cache(디바이스→호스트 메모리)·CXL.mem(호스트→디바이스 메모리)은 하드웨어 일관성을 보장 → 디바이스 메모리를 호스트의 일반 주소공간에 'load/store 가능한 메모리'로 노출할 수 있고(=확장), 스위치/fabric을 얹으면 여러 호스트가 한 풀에서 할당·공유(=풀링·sharing)할 수 있다.
H: '옮기기'와 '공유하기'의 차이. DMA vs 캐시 가능한 공유 메모리.
```

```check
Q: CXL과 NVLink를 "같은 종류의 인터커넥트"로 보면 안 되는 이유는? 각자의 1차 전장(어느 벽)을 대라.
A: CXL = CPU 중심 **coherent 메모리 확장·풀링/티어링** → 1차 전장은 **메모리 벽**. NVLink = GPU-GPU **스케일업 초고대역** → 1차 전장은 **인터커넥트 벽(스케일업)**. CXL은 개방 표준, NVLink는 독자 해자. 표준 전쟁의 *다른* 전선이다.
H: 누가 무엇을 묶나 — 메모리를 묶나, GPU를 묶나.
```

---
**다음 → [기반 · PCIe와 레이어](#/cxl-pcie):** "PCIe 위에 얹는다"의 실체 — 레이어의 의미, PCIe가 하는 일 vs CXL이 더하는 일, Flex Bus·ARB/MUX. 그다음 [L2 작동원리](#/cxl-L2).
