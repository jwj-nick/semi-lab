# CXL深 · 심화 — CXL vs NVLink: 개방 표준 대 독자

:::tldr
CXL과 NVLink는 흔히 라이벌로 묶이지만, **1차 전장이 다르다.** CXL = **CPU 중심 coherent 메모리 확장·풀링**(개방 표준, PCIe 대역폭에 종속). NVLink = **GPU 스케일업 초고대역 fabric**(독자, CXL보다 10배+ 대역폭). 둘이 *직접* 부딪치는 곳은 **coherent 가속기 부착**(CXL Type 2 ↔ NVLink-C2C) 한 지점뿐. GPU 스케일업의 진짜 개방 라이벌은 **UALink**다. 그래서 지도는 "CXL vs NVLink"가 아니라 **개방 진영(CXL+UALink+UEC) vs 독자(NVLink)**로 읽어야 한다.
:::

> 이 페이지는 [플레이어 지도](#/player-map)의 "개방 표준 vs 독자" 축을 **기술적으로** 뒷받침한다. L1~L2에서 쌓은 CXL 이해 위에, NVIDIA가 왜·어떻게 다른 길을 갔는지 얹는다.

## 1. NVIDIA의 인터커넥트 스택 — 무엇을 묶나

NVIDIA는 **레벨마다 독자 인터커넥트**를 깔았다. 이 수직 스택이 해자다.

```mermaid
graph TB
  subgraph RACK["랙 스케일 (스케일업 도메인)"]
    SW["NVSwitch<br/>all-to-all GPU fabric<br/>예: GB200 NVL72 = 72 GPU 단일 도메인"]
  end
  subgraph NODE["노드/보드"]
    NV["NVLink<br/>GPU↔GPU 초고대역<br/>NVLink5 ≈ 1.8 TB/s per GPU(aggregate)"]
    C2C["NVLink-C2C<br/>CPU↔GPU coherent<br/>Grace-Hopper ≈ 900 GB/s"]
  end
  subgraph PKG["패키지"]
    HBI["NV-HBI<br/>다이↔다이(2-die Blackwell)<br/>≈ 10 TB/s"]
  end
  SW --- NV
  NV --- C2C
  C2C --- HBI
```

- **NVLink** — GPU↔GPU 링크. 세대마다 배증(NVLink4 Hopper ~900 GB/s → NVLink5 Blackwell ~1.8 TB/s per GPU, aggregate). *CXL(.mem)의 PCIe 종속 대역폭과 자릿수가 다르다.*
- **NVSwitch** — 스위치 칩으로 **all-to-all fabric**. 랙 하나(NVL72)를 **72 GPU가 하나의 메모리 도메인**처럼 보이게. 이게 "스케일업"의 실체.
- **NVLink-C2C** — CPU↔GPU **coherent** 칩간 링크(Grace-Hopper 900 GB/s). CPU·GPU가 주소공간을 캐시 일관성으로 공유 — **여기서 CXL Type 2와 개념이 겹친다.**
- **NV-HBI** — 패키지 내 다이간(Blackwell 2-die ~10 TB/s). chiplet深의 D2D 영역.

## 2. 축별 대비 — 왜 같은 칸에 못 넣나

| 축 | **CXL** | **NVLink** |
|---|---|---|
| **1차 목적** | CPU 중심 coherent 메모리 확장·풀링·티어링 | GPU 스케일업 fabric (+ coherent C2C) |
| **개방성** | 개방 다벤더 표준 | 독자 (NVLink Fusion = 부분 개방) |
| **대역폭** | PCIe 종속 (Gen6 x16 ≈ 수십~100+ GB/s/방향) | 초고대역 (NVLink5 ≈ 1.8 TB/s/GPU aggregate) |
| **coherence** | 호스트 관리 표준 모델 (bias·back-inval) | 독자·GPU 최적화 (C2C coherent) |
| **토폴로지** | 직접→스위치(2.0)→fabric(3.x) | 스위치 all-to-all(NVSwitch), 랙 도메인 |
| **지연 성향** | +한 hop = "메모리 티어" | GPU 밀결합 최적 |
| **이기는 곳** | 메모리 풀/티어·TCO·CPU 부착 | LLM 학습/추론 스케일업·GPU collective |

**대역폭 자릿수 — 눈으로:**

<figure class="fig">
  <svg viewBox="0 0 440 150" role="img" aria-label="CXL과 NVLink 대역폭 비교 막대">
    <g font-size="11">
      <text class="f-dim" x="4" y="28" font-size="10.5">CXL.mem (PCIe6 x16)</text>
      <rect class="f-acc" x="150" y="16" width="19" height="20" rx="3"/>
      <text class="f-faint" x="174" y="30" font-size="9.5">~0.12 TB/s</text>
      <text class="f-dim" x="4" y="70" font-size="10.5">NVLink-C2C</text>
      <rect class="f-prop" x="150" y="58" width="140" height="20" rx="3"/>
      <text class="f-faint" x="295" y="72" font-size="9.5">~0.9 TB/s</text>
      <text class="f-dim" x="4" y="112" font-size="10.5">NVLink 5 (GPU aggr.)</text>
      <rect class="f-prop" x="150" y="100" width="280" height="20" rx="3"/>
      <text class="f-on" x="290" y="114" font-size="9.5" text-anchor="middle" style="fill:var(--on-accent)">~1.8 TB/s</text>
    </g>
    <text class="f-faint" x="150" y="140" font-size="9">방향/집계 기준이 섞인 근사치 — 자릿수 감(感)만 볼 것. NV-HBI(다이간)는 ~10 TB/s로 축 밖.</text>
  </svg>
  <figcaption>CXL은 이 축에서 경쟁하지 않는다 — 승부는 대역폭이 아니라 메모리 용량·TCO</figcaption>
</figure>

:::gotcha
**대역폭 숫자만 보고 "NVLink 압승"이라 결론내면 오독이다.** CXL은 GPU 대역폭 경쟁을 *하려는 게 아니다.* CXL의 승부처는 **메모리 용량/TCO** — 스트랜디드 DRAM 회수, 티어링. 실제로 **NVIDIA 시스템조차 CPU측 메모리 확장엔 CXL을 쓴다.** 두 기술은 대부분 **상보적**이고, 겹치는 접점은 §3의 한 곳뿐.
:::

## 3. 진짜로 겹치는 단 한 곳 — coherent 가속기 부착

CXL과 NVLink가 *직접* 경쟁하는 유일한 지점: **가속기를 CPU와 coherent하게 붙이는 방식.**

- **CXL Type 2** (`.io`+`.cache`+`.mem`, bias 모드) = 개방 표준으로 가속기↔CPU 일관성.
- **NVLink-C2C** = NVIDIA 독자로 GPU↔CPU 일관성 (Grace-Hopper). 훨씬 높은 대역폭, 대신 NVIDIA 생태계 종속.

여기서 선택은 **"개방 표준의 유연성 vs 독자의 대역폭·통합"** — 개방 대 독자 긴장이 가장 압축된 지점이다.

## 4. 스케일업의 진짜 개방 라이벌 = UALink (CXL 아님)

GPU-GPU 스케일업에서 NVLink에 맞서는 건 CXL이 아니라 **UALink**다.

```mermaid
graph LR
  subgraph OPEN["개방 진영"]
    CXLb["CXL<br/>(메모리 확장·풀)"]
    UAL["UALink<br/>(GPU 스케일업)"]
    UEC["Ultra Ethernet<br/>(스케일아웃)"]
  end
  subgraph PROP["독자 진영 (NVIDIA)"]
    NVL["NVLink / NVSwitch<br/>(스케일업)"]
    NVe["+ 스케일아웃: Spectrum-X / InfiniBand"]
  end
  UAL -. 정면 대치 .-> NVL
  CXLb -. 상보 .-> NVL
```

- **UALink** (AMD·Broadcom·Intel·MS·Meta 등) = 개방 스케일업 표준 → **NVLink 정면 대치**.
- **Ultra Ethernet(UEC)** = 개방 스케일아웃 → InfiniBand/Spectrum-X 대치.
- **CXL** = 메모리 축에서 **상보적** (개방 진영의 메모리 담당).

> 그래서 올바른 프레임: **CXL + UALink + UEC (개방) vs NVLink 수직스택 (독자).** CXL 혼자 NVLink와 싸운다고 보면 지도를 못 읽는다.

## 5. NVLink Fusion — 독자 진영의 방어적 개방

2025년 **NVLink Fusion**: NVIDIA가 NVLink/C2C를 **서드파티 커스텀 CPU·가속기에 개방**. 파트너가 자체 실리콘을 NVLink 도메인에 끼울 수 있게 한다.

- **왜?** UALink·커스텀 실리콘 연합이 커지자, NVIDIA가 **"우리 fabric에 들어와라"**로 생태계 락인을 방어·확장.
- **한계:** 개방이라도 **중심은 여전히 NVLink(NVIDIA)**. 진짜 다벤더 표준(UALink)과는 통제권이 다르다.
- **투자 함의:** 커스텀 실리콘(Marvell·Broadcom)·리타이머/스위치(Astera) 플레이어가 어느 진영에 얼마나 실리는지가 관전 포인트.

:::analogy
독자 대 개방은 codec 세계의 **독점 코덱 vs 개방 표준(AV1/VVC)** 구도와 같다. 독자는 수직 통합으로 성능·통합 우위, 개방은 다벤더·비용·유연성. NVLink Fusion = 독자 진영이 "부분 개방"으로 개방 진영의 명분을 흡수하려는 수 — 표준 전쟁의 전형적 수순.
:::

## 6. 한 장 요약 — 어디서 누가 이기나

| 전장 | 승자 성향 | 이유 |
|---|---|---|
| GPU 스케일업 (지금) | **NVLink** | 대역폭·NVSwitch·생태계 성숙 |
| GPU 스케일업 (개방 도전) | **UALink** (진행형) | 다벤더·커스텀 실리콘 연합 |
| CPU 메모리 확장·풀 | **CXL** | 개방·다벤더, NVIDIA도 채택 |
| coherent 가속기 부착 | **경합** | CXL Type 2(개방) ↔ NVLink-C2C(대역폭) |
| 스케일아웃 | UEC / InfiniBand·Spectrum-X | 개방 이더넷 vs 독자 |

## 7. 참고 링크

- [NVIDIA · NVLink](https://www.nvidia.com/en-us/data-center/nvlink/) — NVLink·NVSwitch 개요
- [Wikipedia · NVLink](https://en.wikipedia.org/wiki/NVLink) — 세대·대역폭 정리
- [UALink Consortium](https://ualinkconsortium.org/) — 개방 스케일업 표준
- [Ultra Ethernet Consortium](https://ultraethernet.org/) — 개방 스케일아웃
- [CXL Consortium](https://computeexpresslink.org/) — 메모리 축 개방 표준

```check
Q: "CXL이 NVLink의 라이벌"이라는 통념이 왜 부정확한가? 각 기술의 1차 전장과, GPU 스케일업에서 NVLink의 진짜 개방 라이벌을 대라.
A: CXL의 1차 전장은 **CPU 중심 coherent 메모리 확장·풀링**(개방, PCIe 대역폭 종속), NVLink은 **GPU 스케일업 초고대역 fabric**(독자). 목적·대역폭 자릿수가 달라 대부분 **상보적**이며, 직접 겹치는 건 coherent 가속기 부착(CXL Type 2 ↔ NVLink-C2C) 한 곳뿐. GPU 스케일업에서 NVLink의 진짜 개방 라이벌은 **UALink**(+스케일아웃은 Ultra Ethernet)다. 올바른 프레임 = 개방(CXL+UALink+UEC) vs 독자(NVLink).
H: 메모리를 묶나 GPU를 묶나. 스케일업 개방 표준의 이름.
```

```check
Q: NVLink Fusion(2025)이 전략적으로 무엇을 노린 수인지, 표준 전쟁 관점에서 설명하라.
A: NVIDIA가 NVLink/C2C를 서드파티 커스텀 CPU·가속기에 **부분 개방**한 것. UALink·커스텀 실리콘 개방 연합이 커지자, "우리 fabric에 들어와라"로 **생태계 락인을 방어·확장**하려는 수. 개방의 명분을 흡수하되 **중심 통제권은 NVIDIA**에 남긴다 — 독자 진영이 개방 압력에 대응하는 전형적 수순(codec의 독점 vs 개방표준 구도와 동형).
H: 왜 지금 개방했나. 개방하되 무엇을 지키나.
```

---
**연결:** [플레이어 지도](#/player-map)의 stance 축(개방/독자/중립)이 이 기술 분석의 시각화다. **다음 사다리 → [L3 설계감](#/cxl-L3):** 링크 버짓·latency를 숫자로, 풀링 vs sharing 정량 시나리오.
