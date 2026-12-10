// @effect-diagnostics nodeBuiltinImport:off - Temp-directory tests for whitefield-skills-check.
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import { afterEach, describe, expect, it } from "vite-plus/test";

import { validateEnterpriseSkillsDir } from "../../../../scripts/whitefield-skills-check.ts";

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "wf-skills-check-"));
  tempDirs.push(dir);
  return dir;
}

const VALID_TEMPLATE = `# 示例分析报告：<分析对象>

## 1. 结论与摘要
- 结论：低风险 / 中风险 / 高风险
- 摘要：<3-5 句概括核心发现与行动>

## 2. 报告元信息
| 字段 | 内容 |
| ---- | ---- |
| 场景 Skill | \`wf-sample\` |
| 分析对象 | <对象> |
| 关联单据 | <单号或无> |
| 证据来源 | <证据来源> |
| 信息缺口与未判定项 | <缺口或无> |

## 3. 场景专属明细
- 明细内容

## 4. 问题与风险清单
| 编号 | 级别 | 维度 | 问题描述与依据 | 修改建议 |
| ---- | ---- | ---- | -------------- | -------- |
| F-1 | P0 / P1 / P2 | <维度> | <现象与依据> | <建议> |

## 5. 后续行动建议
- [ ] [优先] <具体动作>
`;

function writeSkillFixture(
  root: string,
  name: string,
  options: {
    readonly skillMd?: string;
    readonly templateMd?: string | null;
  } = {},
): void {
  const dir = NodePath.join(root, name);
  NodeFS.mkdirSync(dir, { recursive: true });
  const skillMd =
    options.skillMd ??
    `---\nname: ${name}\ndescription: 用户需要示例分析时使用。\n---\n\n# 示例\n\n输出必须遵循 [references/report-template.md](references/report-template.md)。\n`;
  NodeFS.writeFileSync(NodePath.join(dir, "SKILL.md"), skillMd, "utf8");
  if (options.templateMd !== null) {
    const refDir = NodePath.join(dir, "references");
    NodeFS.mkdirSync(refDir, { recursive: true });
    NodeFS.writeFileSync(
      NodePath.join(refDir, "report-template.md"),
      options.templateMd ?? VALID_TEMPLATE,
      "utf8",
    );
  }
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir && NodeFS.existsSync(dir)) {
      NodeFS.rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe("validateEnterpriseSkillsDir", () => {
  it("passes when skill has valid frontmatter, references/report-template.md link, and complete 5-section contract", () => {
    const root = makeTempDir();
    writeSkillFixture(root, "wf-sample");

    const result = validateEnterpriseSkillsDir(root);
    expect(result.errors).toEqual([]);
    expect(result.checkedCount).toBe(1);
  });

  it("fails when references/report-template.md is missing or not linked from SKILL.md", () => {
    const missingTemplateRoot = makeTempDir();
    writeSkillFixture(missingTemplateRoot, "wf-no-tpl", {
      skillMd: `---\nname: wf-no-tpl\ndescription: 缺少模板测试。\n---\n\n# 无模板\n`,
      templateMd: null,
    });
    const missingResult = validateEnterpriseSkillsDir(missingTemplateRoot);
    expect(missingResult.errors.some((e) => e.includes("references/report-template.md"))).toBe(
      true,
    );

    const unlinkedRoot = makeTempDir();
    writeSkillFixture(unlinkedRoot, "wf-unlinked", {
      skillMd: `---\nname: wf-unlinked\ndescription: 未链接模板测试。\n---\n\n# 未链接\n`,
    });
    const unlinkedResult = validateEnterpriseSkillsDir(unlinkedRoot);
    expect(
      unlinkedResult.errors.some(
        (e) => e.includes("wf-unlinked") && e.includes("references/report-template.md"),
      ),
    ).toBe(true);
  });

  it("fails when report-template.md misses required sections, verdict/summary lines, or 5-column findings header", () => {
    const missingMetaRoot = makeTempDir();
    writeSkillFixture(missingMetaRoot, "wf-bad-meta", {
      templateMd: VALID_TEMPLATE.replace("## 2. 报告元信息", "## 2. 概览"),
    });
    expect(
      validateEnterpriseSkillsDir(missingMetaRoot).errors.some((e) => e.includes("报告元信息")),
    ).toBe(true);

    const missingVerdictRoot = makeTempDir();
    writeSkillFixture(missingVerdictRoot, "wf-bad-verdict", {
      templateMd: VALID_TEMPLATE.replace("- 结论：低风险 / 中风险 / 高风险", "- 结果：正常"),
    });
    expect(
      validateEnterpriseSkillsDir(missingVerdictRoot).errors.some((e) => e.includes("- 结论：")),
    ).toBe(true);

    const badFindingsHeaderRoot = makeTempDir();
    writeSkillFixture(badFindingsHeaderRoot, "wf-bad-table", {
      templateMd: VALID_TEMPLATE.replace(
        "| 编号 | 级别 | 维度 | 问题描述与依据 | 修改建议 |",
        "| 编号 | 级别 | 描述 |",
      ),
    });
    expect(
      validateEnterpriseSkillsDir(badFindingsHeaderRoot).errors.some((e) =>
        e.includes("问题与风险清单"),
      ),
    ).toBe(true);
  });

  it("supports filtering a single skill via skillName option and errors on unknown skillName", () => {
    const root = makeTempDir();
    writeSkillFixture(root, "wf-good");
    writeSkillFixture(root, "wf-legacy", {
      skillMd: `---\nname: wf-legacy\ndescription: 旧版未迁移。\n---\n\n# 旧版\n`,
      templateMd: null,
    });

    const filtered = validateEnterpriseSkillsDir(root, { skillName: "wf-good" });
    expect(filtered.errors).toEqual([]);
    expect(filtered.checkedCount).toBe(1);

    const missing = validateEnterpriseSkillsDir(root, { skillName: "wf-nonexistent" });
    expect(missing.checkedCount).toBe(0);
    expect(missing.errors.some((e) => e.includes("wf-nonexistent"))).toBe(true);
  });
});
