// -----------------------------------------------------------------------------
// cxl_coh_fsm.sv  —  CXL Type 2 bias coherence FSM (하이브리드 L4, RTL 파트)
//
// 골든 레퍼런스: ../model/bias_fsm.py  (이 RTL은 그 모델과 대조 검증)
// 스펙 출처    : CXL深 L3 §3 (bias 상태·전이·back-invalidation)
//
// ▣ Nick 구현 파트: 아래 TODO(next-state / route 디코드)를 채운다.
//   골든 모델의 device_access/host_access/flip 규칙을 RTL로 옮기면 된다.
//   검증은 tb/ 에서 python 모델을 scoreboard로 (cocotb) 또는 UVM 체커로.
// -----------------------------------------------------------------------------
`default_nettype none

module cxl_coh_fsm #(
    parameter string CXL_VERSION = "3_0"   // "2_0" | "3_0"
) (
    input  wire        clk,
    input  wire        rst_n,

    // 요청 인터페이스 (한 번에 하나, 골든 모델의 메서드에 대응)
    input  wire        req_valid,
    input  wire [1:0]  req_op,     // 0=device_access 1=host_access 2=flip_to_device 3=flip_to_host

    // 응답
    output reg         resp_valid,
    output reg         resp_ok,    // 합법 접근/전이면 1 (2.0 device-bias 중 host_access는 0)
    output reg  [1:0]  resp_route  // 0=direct 1=home_agent 2=back_invalidate 3=illegal/flip
);

    // ---- 상태 인코딩 (골든: Bias.HOST / Bias.DEVICE) ----
    typedef enum logic {
        HOST_BIAS   = 1'b0,
        DEVICE_BIAS = 1'b1
    } bias_e;

    localparam logic [1:0] OP_DEV_ACC  = 2'd0;
    localparam logic [1:0] OP_HOST_ACC = 2'd1;
    localparam logic [1:0] OP_FLIP_DEV = 2'd2;
    localparam logic [1:0] OP_FLIP_HOST= 2'd3;

    localparam logic [1:0] RT_DIRECT   = 2'd0;
    localparam logic [1:0] RT_HOME     = 2'd1;
    localparam logic [1:0] RT_BACKINV  = 2'd2;
    localparam logic [1:0] RT_ILLEGAL  = 2'd3;

    localparam bit IS_3_0 = (CXL_VERSION == "3_0");

    bias_e state, next_state;

    // ---- 상태 레지스터 (완성) ----
    always_ff @(posedge clk or negedge rst_n) begin
        if (!rst_n) state <= HOST_BIAS;      // 골든: reset -> HOST_BIAS
        else        state <= next_state;
    end

    // ---- 다음 상태 + route 디코드 ----
    // TODO(Nick): 아래 규칙을 채운다. 골든 모델(bias_fsm.py)과 1:1 대응이어야 한다.
    //
    //   op = FLIP_DEV  : next=DEVICE_BIAS,  ok=1, route=don't-care(RT_HOME)
    //   op = FLIP_HOST : next=HOST_BIAS,    ok=1, route=don't-care(RT_HOME)
    //   op = DEV_ACC   : next=state(유지)
    //                    state==DEVICE_BIAS -> ok=1, route=RT_DIRECT   (빠름)
    //                    state==HOST_BIAS   -> ok=1, route=RT_HOME     (느림)
    //   op = HOST_ACC  : next=state(유지)
    //                    state==HOST_BIAS   -> ok=1, route=RT_HOME
    //                    state==DEVICE_BIAS -> IS_3_0 ? {ok=1, RT_BACKINV}
    //                                                  : {ok=0, RT_ILLEGAL}
    //
    always_comb begin
        // 안전한 기본값
        next_state = state;
        resp_ok    = 1'b0;
        resp_route = RT_ILLEGAL;

        // TODO(Nick): req_op 에 대한 case 문으로 위 규칙 구현
        // unique case (req_op) ... endcase
    end

    // ---- 응답 valid (완성: 1-cycle 응답) ----
    always_ff @(posedge clk or negedge rst_n) begin
        if (!rst_n) resp_valid <= 1'b0;
        else        resp_valid <= req_valid;
    end

endmodule

`default_nettype wire
