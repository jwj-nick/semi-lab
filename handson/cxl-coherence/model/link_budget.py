#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
CXL/PCIe 링크 버짓 & latency 누적 — 골든 계산기 (하이브리드 L4, L3 §1~2)

역할: L3에서 손으로 세운 버짓을 코드로 고정. RTL 성능 주장(유효 BW, hop 지연)을
      이 모델로 sanity-check 한다.

경계: 값은 APPROX (인코딩·FEC·flit 오버헤드는 세대/구현마다 다름).
      목적 = '어느 항이 지배적인가'를 재현 가능하게 만드는 것.
"""
from __future__ import annotations
import sys

try:
    sys.stdout.reconfigure(encoding="utf-8")
except Exception:
    pass


def effective_bw_gbps(gt_per_s: float, lanes: int, enc_eff: float,
                      proto_overhead: float) -> float:
    """편방향 유효 대역폭 (GB/s). enc_eff=인코딩 효율, proto_overhead=flit/FEC/CRC 손실."""
    raw_gbit = gt_per_s * lanes            # Gb/s (PAM-4는 gt_per_s에 이미 반영)
    usable_gbit = raw_gbit * enc_eff * (1.0 - proto_overhead)
    return usable_gbit / 8.0               # GB/s


# (이름, 레인당 GT/s, 인코딩 효율, flit+FEC 오버헤드) — APPROX
GENERATIONS = [
    ("PCIe 5.0 / CXL 2.0  x16", 32.0, 128 / 130, 0.02),   # 128b/130b NRZ
    ("PCIe 6.0 / CXL 3.0  x16", 64.0, 0.985,     0.06),   # PAM-4 + FLIT + FEC
]


def latency_ns(hops) -> int:
    """hop 리스트의 지연 누적 (ns, APPROX)."""
    return sum(hops)


# hop 구성 (L3 §2 그림) — APPROX
PATHS = {
    "로컬 DDR": [90],
    "CXL.mem 직접": [40, 40, 30, 90],          # PHY, link, ctrl, media
    "CXL.mem +스위치": [40, 40, 30, 90, 60],   # + 스위치 hop
}


def main() -> int:
    print("== 링크 버짓 (편방향 유효 BW, x16) ==")
    for name, gt, eff, ov in GENERATIONS:
        bw = effective_bw_gbps(gt, 16, eff, ov)
        print(f"  {name:26s} ~ {bw:6.1f} GB/s")
    print("  (참고: NVLink5 GPU aggregate ~1800 GB/s — 10x+ 차이, vs-nvlink)")

    print("\n== latency 누적 (APPROX) ==")
    base = latency_ns(PATHS["로컬 DDR"])
    for name, hops in PATHS.items():
        tot = latency_ns(hops)
        delta = "" if name == "로컬 DDR" else f"  (+{tot - base} ns vs 로컬)"
        print(f"  {name:16s} ~ {tot:4d} ns   {'+'.join(map(str,hops))}{delta}")

    print("\n결론: 대역폭은 PCIe 세대가, 지연은 앞단 계층(PHY+link+ctrl)이 지배.")
    print("      => CXL은 '느리지만 큰' 티어. (L3 §2)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
