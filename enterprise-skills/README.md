# 白域统一企业 Skills（一份源码，多引擎复用）

本目录是白域（Whitefield）平台企业级 Skills 的唯一源码目录，面向**测试人员与研发协同场景**设计，由服务端 `SkillSyncService` 在启动阶段自动同步到各 Agent 引擎的用户级发现目录（Claude Code `~/.claude/skills/` 与 Codex `~/.agents/skills/`）。

---

## 一、8 个企业 Skills 索引

| Skill 名称                 | 归属场景 / Workflow                      | 关联企业 MCP                             | 结论枚举（`- 结论：`）           | 核心参考文档                                                        |
| -------------------------- | ---------------------------------------- | ---------------------------------------- | -------------------------------- | ------------------------------------------------------------------- |
| `wf-design-review`         | 详细设计评审 / `wf-design-review-defect` | `wf-req`、`wf-kb`、（审批后）`wf-defect` | `通过` / `有条件通过` / `不通过` | `references/checklist.md`、`references/report-template.md`          |
| `wf-code-change-analysis`  | AI 代码分析 / AI 对话                    | `wf-req`、`wf-defect`（可选）            | `低风险` / `中风险` / `高风险`   | `references/report-template.md`                                     |
| `wf-system-logic-analysis` | AI 代码分析 / AI 对话                    | `wf-kb`（可选）                          | `低风险` / `中风险` / `高风险`   | `references/report-template.md`                                     |
| `wf-api-call-chain`        | AI 代码分析 / AI 对话                    | —                                        | `低风险` / `中风险` / `高风险`   | `references/report-template.md`                                     |
| `wf-defect-root-cause`     | AI 代码分析 / AI 对话                    | `wf-defect`、`wf-log`                    | `低风险` / `中风险` / `高风险`   | `references/debugging-playbook.md`、`references/report-template.md` |
| `wf-requirement-impl`      | AI 代码分析 / AI 对话                    | `wf-req`、`wf-kb`                        | `低风险` / `中风险` / `高风险`   | `references/report-template.md`                                     |
| `wf-unit-test-gen`         | AI 单元测试 / `wf-unit-test-loop`        | `wf-testass`（可选）                     | `通过` / `部分通过` / `不通过`   | `references/testing-guidelines.md`、`references/report-template.md` |
| `wf-test-result-verify`    | AI 单元测试 / `wf-unit-test-loop`        | `wf-testass`（可选）                     | `通过` / `需补测` / `不通过`     | `references/anti-patterns.md`、`references/report-template.md`      |

> **同轮联用约定**：当「AI 单元测试」工作台单轮同时调用 `$wf-unit-test-gen` 与 `$wf-test-result-verify` 时，合并输出**单份**五段式 `# 单元测试生成与验证报告：<对象>`，由核验结果决定唯一顶层结论，`## 3` 顺次包含 `3.1`~`3.5`，`## 4` 合并展示业务缺陷与假阳性/缺口问题。

---

## 二、统一五段式固定报告契约

所有 8 个 Skill 产出的 Markdown 报告严格遵循以下顶层结构，确保可被服务端 `ReportArchiveService.ts` 无损解析（标题、结论、摘要、P0/P1/P2 计数与问题表）并展示在白域归档面板：

1. `# <固定报告类型>：<分析/评审对象>`
2. `## 1. 结论与摘要`：固定含 `- 结论：<枚举值>` 与 `- 摘要：<3-5 句>`
3. `## 2. 报告元信息`：固定 5 行表格（`场景 Skill`、`分析对象`、`关联单据`、`证据来源`、`信息缺口与未判定项`）
4. `## 3. <Skill 专属核心分析>`：由各 Skill 的 `references/report-template.md` 固化子节与表头
5. `## 4. 问题与风险清单`：固定五列表（`编号 | 级别 | 维度 | 问题描述与依据 | 修改建议`）；无问题时保留表头并紧跟一行 `无 P0/P1/P2 级问题。`
6. `## 5. 后续行动建议`：按 `[优先]` / `[常规]` 复选框列出可执行动作与建议角色

**令牌隔离规则**：仅 `## 4. 问题与风险清单` 的「级别」列允许使用 `P0` / `P1` / `P2`；其他章节表格统一使用 `高 / 中 / 低` 或 `核心 / 重要 / 一般`，避免误入归档严重度统计。

---

## 三、编写规范与校验命令

1. **目录命名**：必须匹配 `^wf-[a-z0-9-]+$`，目录内必须包含 `SKILL.md` 与 `references/report-template.md`。
2. **通用 Frontmatter**：仅允许 `name` 和 `description` 两个字段：
   - `name` 与目录名完全一致；
   - `description` ≤ 1024 字符（建议 ≤ 300 字符），采用第三人称，仅描述触发条件与测试人员口语症状，不剧透执行流程。
3. **相对引用**：所有模板与领域参考均放于 `references/` 子目录，并在 `SKILL.md` 中通过 `[references/xxx.md](references/xxx.md)` 相对链接引用。
4. **本地校验**：
   ```bash
   # 全量校验全部 8 个企业 Skills 及固定报告模板契约
   node scripts/whitefield-skills-check.ts

   # 仅校验单个指定 Skill
   node scripts/whitefield-skills-check.ts --skill wf-design-review
   ```

---

## 四、第三方开源致谢

本目录中的工程纪律、排查方法论、单测反模式与核验门禁借鉴并汉化改写了开源项目 **Superpowers**（MIT License, Copyright (c) 2025 Jesse Vincent）的部分核心方法论，包括：

- `systematic-debugging` / `root-cause-tracing` / `defense-in-depth` → 融合至 `wf-defect-root-cause`；
- `verification-before-completion` → 融合至 `wf-test-result-verify` 及全局证据铁律；
- `test-driven-development` / `writing-good-tests` → 融合至 `wf-unit-test-gen` 与 `wf-test-result-verify`；
- `requesting-code-review` (`code-reviewer`) / `writing-plans` / `writing-skills` → 融合至 `wf-design-review`、`wf-code-change-analysis`、`wf-requirement-impl` 与全体 Skill 模板写作规范。
