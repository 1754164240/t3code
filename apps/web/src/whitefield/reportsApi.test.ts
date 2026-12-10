import { describe, expect, it } from "vite-plus/test";

import {
  buildDefectWritebackPrompt,
  formatReportVerdictLabel,
  getReportMarkdownExportUrl,
  type WhitefieldReportRecord,
} from "./reportsApi";

describe("whitefield reportsApi helpers", () => {
  it("builds markdown export URL and localized verdict labels", () => {
    expect(getReportMarkdownExportUrl("wf_123")).toBe(
      "/api/whitefield/reports/wf_123?format=markdown",
    );
    expect(formatReportVerdictLabel("pass")).toBe("通过");
    expect(formatReportVerdictLabel("conditional")).toBe("有条件通过");
    expect(formatReportVerdictLabel("fail")).toBe("不通过");
  });

  it("builds a human-gated defect write-back prompt containing only P0/P1 findings", () => {
    const report: WhitefieldReportRecord = {
      id: "rep-1",
      threadId: null,
      sceneId: "design-review",
      title: "订单对账详细设计评审报告",
      verdict: "conditional",
      summary: "缺少幂等键",
      counts: { p0: 1, p1: 1, p2: 1 },
      createdAt: "2026-12-08T04:00:00Z",
      markdown: "# 报告",
      findings: [
        {
          id: "R-1",
          severity: "P0",
          dimension: "接口契约",
          description: "缺少幂等键",
          suggestion: "增加 Idempotency-Key",
        },
        {
          id: "R-2",
          severity: "P2",
          dimension: "日志",
          description: "日志级别偏细",
          suggestion: "调整为 debug",
        },
      ],
    };

    const prompt = buildDefectWritebackPrompt(report);
    expect(prompt).toContain("[P0] R-1");
    expect(prompt).not.toContain("[P2] R-2");
    expect(prompt).toContain("wf-defect MCP");
    expect(prompt).toContain("等待我明确回复确认后再执行写入");
  });
});
