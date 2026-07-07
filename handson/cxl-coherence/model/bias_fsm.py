#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
CXL Type 2 bias coherence FSM — Python 골든 모델 (하이브리드 L4)

역할: L3에서 세운 bias 상태기계를 '실행 가능한 스펙'으로 고정한다.
      RTL(rtl/cxl_coh_fsm.sv)은 이 모델을 골든 레퍼런스로 삼아 대조 검증한다.

모델링 대상 (L3 §3):
  - 상태: HOST_BIAS / DEVICE_BIAS
  - 전이: flip_to_device / flip_to_host
  - 접근 합법성 + 대략적 지연 클래스:
      device_access : HOST_BIAS  -> 홈에이전트 경유 (안전·느림)
                      DEVICE_BIAS-> 직접 (빠름)
      host_access   : HOST_BIAS  -> 정상 (홈에이전트 추적)
                      DEVICE_BIAS-> CXL 2.0: 불법(먼저 flip 필요)
                                    CXL 3.0: back-invalidation 경로로 허용

주의: 지연 값은 '클래스'(상대 감각)일 뿐 실측이 아니다. 정확도 경계는 L3 상단 참조.
"""
from __future__ import annotations
import sys
from dataclasses import dataclass, field
from enum import Enum

try:  # Windows 콘솔 cp949 방어 (ingest.py와 동일 가드)
    sys.stdout.reconfigure(encoding="utf-8")
except Exception:
    pass


class Bias(Enum):
    HOST = "HOST_BIAS"
    DEVICE = "DEVICE_BIAS"


# 상대 지연 클래스 (ns, APPROX — 자릿수 감각용)
LAT = {
    "DIRECT": 90,      # 로컬 미디어 직접 (device bias)
    "HOST_TRACKED": 170,  # 홈에이전트 경유 1-hop
    "COHERENT": 210,   # 코히런트 왕복 (bias 확인 포함)
    "BACK_INVAL": 260,  # back-invalidation 동반 (3.0)
    "ILLEGAL": None,   # 불법 (2.0에서 device bias 중 host access)
}


@dataclass
class Result:
    ok: bool
    latency_ns: int | None
    path: str
    note: str = ""


@dataclass
class CxlBiasFSM:
    """CXL Type 2 HDM 한 영역의 bias 소유권 상태기계 (골든 모델)."""
    version: str = "3.0"          # "2.0" | "3.0"
    state: Bias = Bias.HOST
    trace: list = field(default_factory=list)

    def _log(self, action: str, res: Result) -> Result:
        self.trace.append((action, self.state.value, res.ok, res.path, res.latency_ns))
        return res

    # --- 전이 ---
    def flip_to_device(self) -> Result:
        prev = self.state
        self.state = Bias.DEVICE
        # flip은 공짜가 아니다: 동기화 비용 (L3 §3 flip thrash 경고)
        return self._log("flip_to_device",
                         Result(True, LAT["COHERENT"], "flip",
                                note="HOST->DEVICE" if prev is Bias.HOST else "no-op"))

    def flip_to_host(self) -> Result:
        prev = self.state
        self.state = Bias.HOST
        return self._log("flip_to_host",
                         Result(True, LAT["COHERENT"], "flip",
                                note="DEVICE->HOST" if prev is Bias.DEVICE else "no-op"))

    # --- 접근 ---
    def device_access(self) -> Result:
        """가속기가 자기 HDM에 접근."""
        if self.state is Bias.DEVICE:
            return self._log("device_access",
                             Result(True, LAT["DIRECT"], "direct",
                                    note="호스트 개입 없음"))
        return self._log("device_access",
                         Result(True, LAT["HOST_TRACKED"], "home_agent",
                                note="호스트 홈에이전트 경유"))

    def host_access(self) -> Result:
        """호스트가 CXL.mem으로 디바이스 HDM에 접근."""
        if self.state is Bias.HOST:
            return self._log("host_access",
                             Result(True, LAT["HOST_TRACKED"], "home_agent",
                                    note="정상 .mem 접근"))
        # DEVICE_BIAS 중 host access
        if self.version >= "3.0":
            return self._log("host_access",
                             Result(True, LAT["BACK_INVAL"], "back_invalidate",
                                    note="3.0: 메모리가 호스트 접근 위해 back-inval"))
        return self._log("host_access",
                         Result(False, None, "ILLEGAL",
                                note="2.0: device bias 중 host access 불가 (flip 필요)"))


# --------------------------------------------------------------------------
# 자체 테스트 (RTL scoreboard가 이 기대값을 그대로 대조한다)
# --------------------------------------------------------------------------
def _selftest() -> int:
    fails = 0

    def check(cond, msg):
        nonlocal fails
        tag = "[ok]" if cond else "[!!]"
        if not cond:
            fails += 1
        print(f"  {tag} {msg}")

    print("== CXL 3.0 ==")
    f = CxlBiasFSM(version="3.0")
    check(f.state is Bias.HOST, "reset state = HOST_BIAS")
    r = f.device_access()
    check(r.path == "home_agent", "device_access @HOST -> home_agent (slow)")
    f.flip_to_device()
    check(f.state is Bias.DEVICE, "flip -> DEVICE_BIAS")
    r = f.device_access()
    check(r.path == "direct" and r.latency_ns == LAT["DIRECT"],
          "device_access @DEVICE -> direct (fast)")
    r = f.host_access()
    check(r.ok and r.path == "back_invalidate",
          "host_access @DEVICE (3.0) -> back-invalidation, legal")

    print("== CXL 2.0 ==")
    g = CxlBiasFSM(version="2.0")
    g.flip_to_device()
    r = g.host_access()
    check((not r.ok) and r.path == "ILLEGAL",
          "host_access @DEVICE (2.0) -> ILLEGAL (needs flip)")
    g.flip_to_host()
    r = g.host_access()
    check(r.ok, "after flip_to_host -> host_access legal")

    print(f"\ntrace ({len(g.trace)} steps on 2.0 fsm):")
    for step in g.trace:
        print("   ", step)

    print("\nPASS" if fails == 0 else f"\nFAIL: {fails}")
    return fails


if __name__ == "__main__":
    sys.exit(1 if _selftest() else 0)
