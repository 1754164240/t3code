// @effect-diagnostics nodeBuiltinImport:off - Temp-directory tests for ReportArchiveService.
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import { afterEach, describe, expect, it } from "vite-plus/test";

import {
  deleteWhitefieldReportSync,
  getWhitefieldReportSync,
  listWhitefieldReportsSync,
  parseStructuredReportMarkdown,
  saveWhitefieldReportSync,
} from "./ReportArchiveService.ts";

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "wf-reports-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir && NodeFS.existsSync(dir)) {
      NodeFS.rmSync(dir, { recursive: true, force: true });
    }
  }
});

const SAMPLE_DESIGN_REPORT = `# 详细设计评审报告

## 1. 评审结论
- 结论：有条件通过
- 摘要：核心流程完整，但写接口缺少幂等键与数据库在线迁移回滚方案。

## 3. 问题清单
| 编号 | 级别 | 维度 | 问题描述与依据 | 修改建议 |
| --- | --- | --- | --- | --- |
| R-1 | P0 阻断 | 接口契约 | 扣款接口未要求 Idempotency-Key | 增加幂等键并建立唯一索引 |
| R-2 | P1 重要 | 数据模型 | ALTER TABLE 未评估锁表风险 | 改为在线无锁 DDL 并补充回滚脚本 |
| R-3 | P2 建议 | 可观测性 | 缺少对账耗时指标 | 增加 histogram 指标上报 |
`;

describe("ReportArchiveService", () => {
  it("parses verdict, summary, findings table, and severity counts", () => {
    const parsed = parseStructuredReportMarkdown(SAMPLE_DESIGN_REPORT);
    expect(parsed.title).toBe("详细设计评审报告");
    expect(parsed.verdict).toBe("conditional");
    expect(parsed.summary).toContain("写接口缺少幂等键");
    expect(parsed.counts).toEqual({ p0: 1, p1: 1, p2: 1 });
    expect(parsed.findings).toHaveLength(3);
    expect(parsed.findings[0]).toMatchObject({
      id: "R-1",
      severity: "P0",
      dimension: "接口契约",
    });
  });

  it("saves, lists, filters, reads, and deletes archived reports outside project workspaces", () => {
    const baseDir = makeTempDir();
    const saved1 = saveWhitefieldReportSync(baseDir, {
      id: "rep-design-1",
      threadId: "thread-1",
      sceneId: "design-review",
      markdown: SAMPLE_DESIGN_REPORT,
    });
    const saved2 = saveWhitefieldReportSync(baseDir, {
      id: "rep-ut-1",
      threadId: "thread-2",
      sceneId: "unit-test",
      markdown: "# 单元测试生成报告\n\n- 结论：通过\n",
    });

    expect(saved1.counts).toEqual({ p0: 1, p1: 1, p2: 1 });
    expect(saved2.verdict).toBe("pass");

    const all = listWhitefieldReportsSync(baseDir);
    expect(all).toHaveLength(2);

    const onlyDesign = listWhitefieldReportsSync(baseDir, { sceneId: "design-review" });
    expect(onlyDesign.map((item) => item.id)).toEqual(["rep-design-1"]);

    const loaded = getWhitefieldReportSync(baseDir, "rep-design-1");
    expect(loaded?.markdown).toContain("Idempotency-Key");

    expect(deleteWhitefieldReportSync(baseDir, "rep-design-1")).toBe(true);
    expect(getWhitefieldReportSync(baseDir, "rep-design-1")).toBeNull();
    expect(deleteWhitefieldReportSync(baseDir, "rep-design-1")).toBe(false);
  });

  it("rejects path traversal report ids", () => {
    const baseDir = makeTempDir();
    expect(() =>
      saveWhitefieldReportSync(baseDir, {
        id: "../escape",
        sceneId: "design-review",
        markdown: "# bad",
      }),
    ).toThrow(/Invalid report id/);
  });

  it("maps risk and test verdicts accurately (低风险 -> pass, 中风险 -> conditional, 高风险/阻断 -> fail, 需补测/部分通过 -> conditional)", () => {
    const cases: ReadonlyArray<readonly [string, "pass" | "conditional" | "fail"]> = [
      ["低风险", "pass"],
      ["无风险", "pass"],
      ["通过", "pass"],
      ["中风险", "conditional"],
      ["需补测", "conditional"],
      ["部分通过", "conditional"],
      ["有条件通过", "conditional"],
      ["高风险", "fail"],
      ["阻断", "fail"],
      ["不通过", "fail"],
      ["失败", "fail"],
    ];

    for (const [label, expected] of cases) {
      const parsed = parseStructuredReportMarkdown(
        `# 测试报告\n\n## 1. 结论与摘要\n- 结论：${label}\n- 摘要：验证结论映射。\n`,
      );
      expect(parsed.verdict, `label=${label}`).toBe(expected);
    }
  });

  it("picks the strictest verdict and merges findings when multiple conclusion/findings sections appear", () => {
    const multiSectionMarkdown = `# 单元测试生成与验证报告：order.ts

## 1. 结论与摘要
- 结论：通过
- 摘要：单测已生成。

## 4. 问题与风险清单
| 编号 | 级别 | 维度 | 问题描述与依据 | 修改建议 |
| ---- | ---- | ---- | -------------- | -------- |
| F-1 | P1 | 边界处理 | order.ts:42 未校验负数金额 | 增加金额 > 0 校验 |

## 1. 结论与摘要
- 结论：不通过
- 摘要：核验阶段发现假阳性断言。

## 4. 问题与风险清单
| 编号 | 级别 | 维度 | 问题描述与依据 | 修改建议 |
| ---- | ---- | ---- | -------------- | -------- |
| F-2 | P0 | 假阳性断言 | order.test.ts:18 存在镜像断言 | 改为手算字面量预期 |
`;
    const parsed = parseStructuredReportMarkdown(multiSectionMarkdown);
    expect(parsed.verdict).toBe("fail");
    expect(parsed.counts).toEqual({ p0: 1, p1: 1, p2: 0 });
    expect(parsed.findings).toHaveLength(2);
    expect(parsed.findings.map((f) => f.id)).toEqual(["F-1", "F-2"]);
  });

  it("ignores P0/P1/P2 tokens outside ## 4. 问题与风险清单 when findings section exists", () => {
    const markdown = `# 代码变更分析报告：main..HEAD

## 1. 结论与摘要
- 结论：低风险
- 摘要：仅调整日志格式。

## 3. 变更明细
| 模块 | 说明 | 标签 | 备注 |
| ---- | ---- | ---- | ---- |
| order | P0 级历史工单兼容注释 | 非问题表 | 仅说明文字 |

## 4. 问题与风险清单
| 编号 | 级别 | 维度 | 问题描述与依据 | 修改建议 |
| ---- | ---- | ---- | -------------- | -------- |
| F-1 | P2 | 可观测性 | log.ts:12 缺少 traceId 字段 | 补齐 traceId |

## 5. 后续行动建议
- [ ] [常规] 补充日志字段
`;
    const parsed = parseStructuredReportMarkdown(markdown);
    expect(parsed.verdict).toBe("pass");
    expect(parsed.findings).toHaveLength(1);
    expect(parsed.counts).toEqual({ p0: 0, p1: 0, p2: 1 });
    expect(parsed.findings[0]?.id).toBe("F-1");
  });

  it("returns empty findings for empty-state findings section and template placeholder rows", () => {
    const emptyStateMd = `# 系统逻辑分析报告：SkillSyncService

## 1. 结论与摘要
- 结论：低风险
- 摘要：主流程清晰无明显缺陷。

## 4. 问题与风险清单
| 编号 | 级别 | 维度 | 问题描述与依据 | 修改建议 |
| ---- | ---- | ---- | -------------- | -------- |
无 P0/P1/P2 级问题。

## 5. 后续行动建议
- [ ] [常规] 无
`;
    const emptyParsed = parseStructuredReportMarkdown(emptyStateMd);
    expect(emptyParsed.findings).toEqual([]);
    expect(emptyParsed.counts).toEqual({ p0: 0, p1: 0, p2: 0 });

    const templateMd = `# 模板样例

## 1. 结论与摘要
- 结论：低风险
- 摘要：占位测试。

## 4. 问题与风险清单
| 编号 | 级别 | 维度 | 问题描述与依据 | 修改建议 |
| ---- | ---- | ---- | -------------- | -------- |
| F-1 | P0 / P1 / P2 | <固定维度枚举> | <现象 + 文件:行号> | <可执行修复或测试对策> |
`;
    const templateParsed = parseStructuredReportMarkdown(templateMd);
    expect(templateParsed.findings).toEqual([]);
    expect(templateParsed.counts).toEqual({ p0: 0, p1: 0, p2: 0 });
  });

  it("parses canonical reports from all 8 enterprise skills plus co-invoked unit-test report", () => {
    const samples: ReadonlyArray<{
      readonly name: string;
      readonly markdown: string;
      readonly expectedTitle: string;
      readonly expectedVerdict: "pass" | "conditional" | "fail";
      readonly expectedCounts: { readonly p0: number; readonly p1: number; readonly p2: number };
      readonly expectedFindingIds: ReadonlyArray<string>;
    }> = [
      {
        name: "wf-design-review",
        markdown: `# 详细设计评审报告：订单扣款详细设计

## 1. 结论与摘要
- 结论：不通过
- 摘要：缺少幂等键与无锁 DDL 评估。

## 2. 报告元信息
| 字段 | 内容 |
| ---- | ---- |
| 场景 Skill | \`wf-design-review\` |

## 3. 设计评审明细
### 3.2 分维度检查清单结论
| 评审维度 | 判定 | 关键发现 | 对应问题编号 |
| -------- | ---- | -------- | ------------ |
| 接口与契约设计 | 有风险 | 缺幂等键 | F-1 |

## 4. 问题与风险清单
| 编号 | 级别 | 维度 | 问题描述与依据 | 修改建议 |
| ---- | ---- | ---- | -------------- | -------- |
| F-1 | P0 | 接口契约 | 缺少幂等键 | 增加 Idempotency-Key |

## 5. 后续行动建议
- [ ] [优先] 补齐幂等设计（研发）
`,
        expectedTitle: "详细设计评审报告：订单扣款详细设计",
        expectedVerdict: "fail",
        expectedCounts: { p0: 1, p1: 0, p2: 0 },
        expectedFindingIds: ["F-1"],
      },
      {
        name: "wf-code-change-analysis",
        markdown: `# 代码变更分析报告：main..HEAD

## 1. 结论与摘要
- 结论：中风险
- 摘要：修改了报告解析逻辑，需回归边界场景。

## 2. 报告元信息
| 字段 | 内容 |
| ---- | ---- |
| 场景 Skill | \`wf-code-change-analysis\` |

## 3. 代码变更与影响分析
### 3.1 变更文件统计
| 模块/目录 | 变更文件 | 变更类型 | 风险等级 |
| --------- | -------- | -------- | -------- |
| whitefield | ReportArchiveService.ts | 修改 | 中 |

## 4. 问题与风险清单
| 编号 | 级别 | 维度 | 问题描述与依据 | 修改建议 |
| ---- | ---- | ---- | -------------- | -------- |
| F-1 | P1 | 逻辑缺陷 | 缺少空态回归 | 补充单测 |

## 5. 后续行动建议
- [ ] [优先] 执行回归测试（测试）
`,
        expectedTitle: "代码变更分析报告：main..HEAD",
        expectedVerdict: "conditional",
        expectedCounts: { p0: 0, p1: 1, p2: 0 },
        expectedFindingIds: ["F-1"],
      },
      {
        name: "wf-system-logic-analysis",
        markdown: `# 系统逻辑分析报告：SkillSyncService

## 1. 结论与摘要
- 结论：低风险
- 摘要：主流程清晰，通过 manifest 区分托管与用户技能。

## 2. 报告元信息
| 字段 | 内容 |
| ---- | ---- |
| 场景 Skill | \`wf-system-logic-analysis\` |

## 3. 系统逻辑详解
### 3.3 状态流转表
| 当前状态 | 触发事件/条件 | 目标状态 | 副作用/校验 | 代码位置 |
| -------- | ------------- | -------- | ----------- | -------- |
本模块无显式状态机流转。

## 4. 问题与风险清单
| 编号 | 级别 | 维度 | 问题描述与依据 | 修改建议 |
| ---- | ---- | ---- | -------------- | -------- |
无 P0/P1/P2 级问题。

## 5. 后续行动建议
- [ ] [常规] 补充边界用例（测试）
`,
        expectedTitle: "系统逻辑分析报告：SkillSyncService",
        expectedVerdict: "pass",
        expectedCounts: { p0: 0, p1: 0, p2: 0 },
        expectedFindingIds: [],
      },
      {
        name: "wf-api-call-chain",
        markdown: `# 接口调用链分析报告：POST /api/whitefield/reports

## 1. 结论与摘要
- 结论：中风险
- 摘要：双文件写入非原子，异常映射为 400。

## 2. 报告元信息
| 字段 | 内容 |
| ---- | ---- |
| 场景 Skill | \`wf-api-call-chain\` |

## 3. 端到端接口调用链
### 3.3 逐层数据操作与下游依赖清单
| 顺序 | 层级/组件 | 目标 | 操作类型 | 事务与超时/重试配置 | 代码位置 |
| ---- | --------- | ---- | -------- | ------------------- | -------- |
| 1 | Archive | reports/<id>.json | 写 | 无事务；未显式配置 | ReportArchiveService.ts:277 |

## 4. 问题与风险清单
| 编号 | 级别 | 维度 | 问题描述与依据 | 修改建议 |
| ---- | ---- | ---- | -------------- | -------- |
| F-1 | P1 | 事务一致性 | 双文件写入非原子 | 改临时文件 rename |
| F-2 | P2 | 可观测性 | 缺少错误日志 | 增加 logError |

## 5. 后续行动建议
- [ ] [优先] 修复原子写入（研发）
`,
        expectedTitle: "接口调用链分析报告：POST /api/whitefield/reports",
        expectedVerdict: "conditional",
        expectedCounts: { p0: 0, p1: 1, p2: 1 },
        expectedFindingIds: ["F-1", "F-2"],
      },
      {
        name: "wf-defect-root-cause",
        markdown: `# 缺陷根因分析报告：BUG-2026-991

## 1. 结论与摘要
- 结论：高风险
- 摘要：多副本本地盘隔离与非原子写叠加造成报告丢失。

## 2. 报告元信息
| 字段 | 内容 |
| ---- | ---- |
| 场景 Skill | \`wf-defect-root-cause\` |

## 3. 缺陷根因调查
### 3.3 直接原因 vs 根本原因
- 根因锁定状态：已证实锁定

## 4. 问题与风险清单
| 编号 | 级别 | 维度 | 问题描述与依据 | 修改建议 |
| ---- | ---- | ---- | -------------- | -------- |
| F-1 | P0 | 数据一致性 | 本地盘未共享 | 挂载共享存储 |

## 5. 后续行动建议
- [ ] [优先] 切换共享卷（运维）
`,
        expectedTitle: "缺陷根因分析报告：BUG-2026-991",
        expectedVerdict: "fail",
        expectedCounts: { p0: 1, p1: 0, p2: 0 },
        expectedFindingIds: ["F-1"],
      },
      {
        name: "wf-requirement-impl",
        markdown: `# 需求实现分析报告：REQ-2026-105

## 1. 结论与摘要
- 结论：低风险
- 摘要：无需改表，仅扩展归档过滤与前端搜索框。

## 2. 报告元信息
| 字段 | 内容 |
| ---- | ---- |
| 场景 Skill | \`wf-requirement-impl\` |

## 3. 需求实现路径与改造拆解
### 3.2 改造清单
| 改造项 | 类型 | 目标位置 | 改造要点 | 对应测试验证点 |
| ------ | ---- | -------- | -------- | -------------- |
| T-1 | 代码 | ReportArchiveService.ts:301 | 增加 query 匹配 | 标题/摘要大小写不敏感 |

## 4. 问题与风险清单
| 编号 | 级别 | 维度 | 问题描述与依据 | 修改建议 |
| ---- | ---- | ---- | -------------- | -------- |
| F-1 | P2 | 需求歧义 | 多词空格匹配口径未明确 | 与产品确认 |

## 5. 后续行动建议
- [ ] [常规] 确认空格匹配口径（产品）
`,
        expectedTitle: "需求实现分析报告：REQ-2026-105",
        expectedVerdict: "pass",
        expectedCounts: { p0: 0, p1: 0, p2: 1 },
        expectedFindingIds: ["F-1"],
      },
      {
        name: "wf-unit-test-gen",
        markdown: `# 单元测试生成报告：calcDiscountPrice

## 1. 结论与摘要
- 结论：部分通过
- 摘要：新增 10 条用例，8 条通过，2 条暴露被测函数边界缺陷。

## 2. 报告元信息
| 字段 | 内容 |
| ---- | ---- |
| 场景 Skill | \`wf-unit-test-gen\` |

## 3. 单元测试生成与执行结果
### 3.2 用例覆盖矩阵
| 用例编号 | 类别 | 拦截的故障/场景 | 输入与前置条件 | 预期行为 | 实跑结果 |
| -------- | ---- | --------------- | -------------- | -------- | -------- |
| UT-1 | 正常 | 折扣公式错误 | (1000, 15) | 850 | 通过 |

## 4. 问题与风险清单
| 编号 | 级别 | 维度 | 问题描述与依据 | 修改建议 |
| ---- | ---- | ---- | -------------- | -------- |
| F-1 | P0 | 业务缺陷 | 折扣 > 100 返回负数 | 夹紧折扣到 [0, 100] |

## 5. 后续行动建议
- [ ] [优先] 修复折扣越界 Bug（研发）
`,
        expectedTitle: "单元测试生成报告：calcDiscountPrice",
        expectedVerdict: "conditional",
        expectedCounts: { p0: 1, p1: 0, p2: 0 },
        expectedFindingIds: ["F-1"],
      },
      {
        name: "wf-test-result-verify",
        markdown: `# 测试结果验证报告：orderService

## 1. 结论与摘要
- 结论：需补测
- 摘要：实跑 12/12 通过，但缺少超时与并发异常分支覆盖。

## 2. 报告元信息
| 字段 | 内容 |
| ---- | ---- |
| 场景 Skill | \`wf-test-result-verify\` |

## 3. 测试核验明细
### 3.3 失败/跳过用例归因表
| 用例名称 | 位置 | 现象/报错摘要 | 归因类别 | 处置建议 |
| -------- | ---- | ------------- | -------- | -------- |
无失败或跳过用例。

## 4. 问题与风险清单
| 编号 | 级别 | 维度 | 问题描述与依据 | 修改建议 |
| ---- | ---- | ---- | -------------- | -------- |
| F-1 | P1 | 覆盖缺口 | 缺少支付超时异常分支 | 补齐超时 Mock 用例 |

## 5. 后续行动建议
- [ ] [优先] 补齐超时分支单测（研发）
`,
        expectedTitle: "测试结果验证报告：orderService",
        expectedVerdict: "conditional",
        expectedCounts: { p0: 0, p1: 1, p2: 0 },
        expectedFindingIds: ["F-1"],
      },
      {
        name: "co-invoked-unit-test",
        markdown: `# 单元测试生成与验证报告：apps/web/src/whitefield/portalContext.ts

## 1. 结论与摘要
- 结论：不通过
- 摘要：生成 15 条用例并核验，发现空字符串阻断别名回退及缺少实跑证据。

## 2. 报告元信息
| 字段 | 内容 |
| ---- | ---- |
| 场景 Skill | \`wf-unit-test-gen\` + \`wf-test-result-verify\` |

## 3. 单元测试生成与核验明细
### 3.1 测试文件与运行环境
| 项目 | 内容 |
| ---- | ---- |
| 被测目标文件 | \`portalContext.ts\` |

### 3.4 断言质量与假阳性审查表
| 审查项 | 状态 | 证据 | 说明 |
| ------ | ---- | ---- | ---- |
| 无镜像断言 | 通过 | portalContext.test.ts:1-43 | 全部使用独立字面量 |

## 4. 问题与风险清单
| 编号 | 级别 | 维度 | 问题描述与依据 | 修改建议 |
| ---- | ---- | ---- | -------------- | -------- |
| F-1 | P0 | 无实跑证据 | 只读环境未实跑 | 在可写 Worktree 实跑 |
| F-2 | P1 | 业务缺陷 | portalContext.ts:46 空串短路 ?? | 改用 trim() || 回退 |

## 5. 后续行动建议
- [ ] [优先] 修复 F-2 并在可写环境实跑（研发）
`,
        expectedTitle: "单元测试生成与验证报告：apps/web/src/whitefield/portalContext.ts",
        expectedVerdict: "fail",
        expectedCounts: { p0: 1, p1: 1, p2: 0 },
        expectedFindingIds: ["F-1", "F-2"],
      },
    ];

    for (const sample of samples) {
      const parsed = parseStructuredReportMarkdown(sample.markdown);
      expect(parsed.title, sample.name).toBe(sample.expectedTitle);
      expect(parsed.verdict, sample.name).toBe(sample.expectedVerdict);
      expect(parsed.summary.length, sample.name).toBeGreaterThan(0);
      expect(parsed.counts, sample.name).toEqual(sample.expectedCounts);
      expect(
        parsed.findings.map((finding) => finding.id),
        sample.name,
      ).toEqual(sample.expectedFindingIds);
    }
  });

  it("handles negated verdicts, parenthetical risk notes, and ignores verdicts inside fenced code blocks", () => {
    const cases: ReadonlyArray<readonly [string, "pass" | "conditional" | "fail"]> = [
      ["未通过", "fail"],
      ["无法通过", "fail"],
      ["不可通过", "fail"],
      ["不予通过", "fail"],
      ["通过（无阻断项）", "pass"],
      ["通过（无失败用例，无高风险项）", "pass"],
      ["低风险（无高风险项）", "pass"],
      ["有条件通过（无阻断项，需补测）", "conditional"],
      ["不通过（存在阻断项）", "fail"],
    ];

    for (const [label, expected] of cases) {
      const parsed = parseStructuredReportMarkdown(
        `# 回归验证报告\n\n## 1. 结论与摘要\n- 结论：${label}\n- 摘要：验证否定语境与括号修饰。\n`,
      );
      expect(parsed.verdict, `label=${label}`).toBe(expected);
    }

    const withFencedExample = `# 代码变更分析报告：sample

## 1. 结论与摘要
- 结论：低风险
- 摘要：仅展示示例模板，无真实风险。

## 3. 代码变更与影响分析
\`\`\`markdown
- 结论：不通过
- 验证结论：高风险
\`\`\`

~~~markdown
- 结论：阻断
~~~

## 4. 问题与风险清单
| 编号 | 级别 | 维度 | 问题描述与依据 | 修改建议 |
| ---- | ---- | ---- | -------------- | -------- |
无 P0/P1/P2 级问题。
`;
    const fencedParsed = parseStructuredReportMarkdown(withFencedExample);
    expect(fencedParsed.verdict).toBe("pass");
    expect(fencedParsed.findings).toEqual([]);
  });

  it("tracks environmentId, sha256, and source; deduplicates identical thread archives while preserving modified versions", () => {
    const baseDir = makeTempDir();
    const first = saveWhitefieldReportSync(baseDir, {
      environmentId: "env-a",
      threadId: "thread-1",
      sceneId: "design-review",
      source: "thread",
      markdown: SAMPLE_DESIGN_REPORT,
    });
    const duplicate = saveWhitefieldReportSync(baseDir, {
      environmentId: "env-a",
      threadId: "thread-1",
      sceneId: "design-review",
      source: "thread",
      markdown: SAMPLE_DESIGN_REPORT,
    });
    const modified = saveWhitefieldReportSync(baseDir, {
      environmentId: "env-a",
      threadId: "thread-1",
      sceneId: "design-review",
      source: "thread",
      markdown: `${SAMPLE_DESIGN_REPORT}\n## 5. 补充\n- 新增修订说明\n`,
    });
    const otherEnv = saveWhitefieldReportSync(baseDir, {
      environmentId: "env-b",
      threadId: "thread-1",
      sceneId: "design-review",
      source: "manual",
      markdown: SAMPLE_DESIGN_REPORT,
    });

    expect(first.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(first.source).toBe("thread");
    expect(duplicate.id).toBe(first.id);
    expect(modified.id).not.toBe(first.id);
    expect(modified.sha256).not.toBe(first.sha256);
    expect(otherEnv.id).not.toBe(first.id);

    const envAList = listWhitefieldReportsSync(baseDir, { environmentId: "env-a" });
    expect(envAList).toHaveLength(2);
    const envBList = listWhitefieldReportsSync(baseDir, { environmentId: "env-b" });
    expect(envBList).toHaveLength(1);
  });
});
