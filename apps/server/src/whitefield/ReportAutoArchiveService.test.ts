// oxlint-disable effecttsgo/node-builtin-import -- Temp-directory tests for ReportAutoArchiveService.
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import { afterEach, describe, expect, it } from "vite-plus/test";
import { listWhitefieldReportsSync } from "./ReportArchiveService.ts";
import {
  tryAutoArchiveRunReport,
  validateAutoArchiveCandidate,
} from "./ReportAutoArchiveService.ts";

const tempDirs: Array<string> = [];

function createTempBaseDir(): string {
  const dir = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "wf-auto-archive-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of tempDirs.splice(0, tempDirs.length)) {
    NodeFS.rmSync(dir, { recursive: true, force: true });
  }
});

const SAMPLE_DESIGN_REPORT = `# 详细设计评审报告：订单对账服务

## 1. 结论与摘要
- 结论：有条件通过
- 摘要：主流程设计完整，需补充幂等键约束与失败补偿说明。

## 2. 报告元信息
| 项目 | 内容 |
| --- | --- |
| 场景 Skill | \`wf-design-review\` |
| 分析对象 | docs/order-reconcile.md |
| 关联单据 | REQ-2026-001 |
| 证据来源 | 代码与设计文档 |

## 3. 详细设计评审明细
- 接口契约与字段校验完整。

## 4. 问题与风险清单
| 编号 | 级别 | 维度 | 问题描述与证据 | 整改建议 |
| --- | --- | --- | --- | --- |
| F-1 | P1 | 幂等性 | 缺少重试幂等键定义 | 为对账任务增加唯一幂等索引 |

## 5. 后续行动建议
1. 补充唯一索引设计后复审。
`;

const SAMPLE_UNIT_TEST_REPORT = `# 单元测试生成与验证报告：AiClientConfigService

## 1. 结论与摘要
- 结论：通过
- 摘要：新增 3 条核心单测全部通过，未改动业务源码。

## 2. 报告元信息
| 项目 | 内容 |
| --- | --- |
| 场景 Skill | \`wf-unit-test-gen\` + \`wf-test-result-verify\` |
| 分析对象 | AiClientConfigService |
| 关联单据 | N/A |
| 证据来源 | Maven Surefire 实跑输出 |

## 3. 单元测试生成与核验明细
- 3/3 通过。

## 4. 问题与风险清单
| 编号 | 级别 | 维度 | 问题描述与证据 | 整改建议 |
| --- | --- | --- | --- | --- |
| 无 | - | - | 无问题 | - |

## 5. 后续行动建议
1. 可直接提交合并。
`;

describe("ReportAutoArchiveService", () => {
  it("auto-archives validated completed reports with inferred sceneId and deduplicates identical runs", () => {
    const baseDir = createTempBaseDir();

    const first = tryAutoArchiveRunReport({
      baseDir,
      environmentId: "env-local",
      threadId: "thread-101",
      status: "completed",
      streaming: false,
      markdown: SAMPLE_DESIGN_REPORT,
    });
    expect(first.archived).toBe(true);
    if (!first.archived) return;
    expect(first.report.sceneId).toBe("design-review");
    expect(first.report.source).toBe("auto");
    expect(first.report.verdict).toBe("conditional");
    expect(first.report.counts).toEqual({ p0: 0, p1: 1, p2: 0 });

    const duplicate = tryAutoArchiveRunReport({
      baseDir,
      environmentId: "env-local",
      threadId: "thread-101",
      status: "completed",
      streaming: false,
      markdown: SAMPLE_DESIGN_REPORT,
    });
    expect(duplicate.archived).toBe(true);
    if (duplicate.archived) {
      expect(duplicate.report.id).toBe(first.report.id);
    }

    const revised = tryAutoArchiveRunReport({
      baseDir,
      environmentId: "env-local",
      threadId: "thread-101",
      status: "completed",
      streaming: false,
      markdown: SAMPLE_DESIGN_REPORT.replace("有条件通过", "通过"),
    });
    expect(revised.archived).toBe(true);
    if (revised.archived) {
      expect(revised.report.id).not.toBe(first.report.id);
    }

    expect(listWhitefieldReportsSync(baseDir, { environmentId: "env-local" })).toHaveLength(2);
  });

  it("infers unit-test scene for combined generation and verification reports", () => {
    const baseDir = createTempBaseDir();
    const res = tryAutoArchiveRunReport({
      baseDir,
      environmentId: "env-local",
      threadId: "thread-202",
      status: "completed",
      markdown: SAMPLE_UNIT_TEST_REPORT,
    });
    expect(res.archived).toBe(true);
    if (res.archived) {
      expect(res.report.sceneId).toBe("unit-test");
      expect(res.report.verdict).toBe("pass");
    }
  });

  it("never archives failed, cancelled, interrupted, rolled_back, running, or streaming turns", () => {
    const baseDir = createTempBaseDir();
    for (const status of ["failed", "cancelled", "interrupted", "rolled_back", "running"]) {
      const res = tryAutoArchiveRunReport({
        baseDir,
        environmentId: "env-local",
        threadId: `thread-${status}`,
        status,
        markdown: SAMPLE_UNIT_TEST_REPORT,
      });
      expect(res).toEqual({ archived: false, reason: "run_not_completed" });
    }

    const streamingRes = tryAutoArchiveRunReport({
      baseDir,
      environmentId: "env-local",
      threadId: "thread-streaming",
      status: "completed",
      streaming: true,
      markdown: SAMPLE_UNIT_TEST_REPORT,
    });
    expect(streamingRes).toEqual({ archived: false, reason: "message_streaming" });
    expect(listWhitefieldReportsSync(baseDir)).toHaveLength(0);
  });

  it("rejects ordinary chat replies and reports missing recognized verdict", () => {
    expect(
      validateAutoArchiveCandidate({
        status: "completed",
        markdown: "你好，这是普通对话回复，不是五段式专项报告。",
      }),
    ).toEqual({ eligible: false, reason: "missing_report_structure" });

    expect(
      validateAutoArchiveCandidate({
        status: "completed",
        markdown: SAMPLE_DESIGN_REPORT.replace("- 结论：有条件通过", "- 结论：待定"),
      }),
    ).toEqual({ eligible: false, reason: "missing_verdict" });
  });

  it("strips brief conversational preamble before the level-1 report heading", () => {
    const stateDir = createTempBaseDir();
    const withPreamble = `所有变更已精读完毕，以下为最终报告。\n\n---\n\n${SAMPLE_DESIGN_REPORT}`;
    const res = tryAutoArchiveRunReport({
      baseDir: stateDir,
      environmentId: "env-local",
      threadId: "thread-303",
      status: "completed",
      streaming: false,
      markdown: withPreamble,
    });
    expect(res.archived).toBe(true);
    if (res.archived) {
      expect(res.report.markdown.startsWith("# 详细设计评审报告：订单对账服务")).toBe(true);
      expect(listWhitefieldReportsSync(stateDir, { environmentId: "env-local" })).toHaveLength(1);
    }
  });
});
