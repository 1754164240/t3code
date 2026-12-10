# 白域（Whitefield）企业 Skills 重写与固定报告格式 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 重写白域全部 8 个 `enterprise-skills/wf-*` 企业 Skill，融合 Superpowers（MIT）核心工程纪律并固化面向测试人员可读、可被 `ReportArchiveService` 无损机读的五段式固定报告契约，同时升级服务端报告解析器与静态校验门禁。

**Architecture:** 先加固底层基础设施（`ReportArchiveService.ts` 的结论优先级/多结论防御/分节问题表解析，以及 `scripts/whitefield-skills-check.ts` 的模板契约与单 Skill 校验能力），再按 `writing-skills` TDD 循环逐个重写并实测 8 个 Skill（每 Skill 均包含 `SKILL.md` + `references/report-template.md` 及必要的领域参考文档），最后补齐 8 份真实模板解析回归测试、双引擎同步测试与测试口语触发路由矩阵验证。

**Tech Stack:** TypeScript (Node.js 24 native TS strip), Vite+ (`./node_modules/.bin/vp test run`), Markdown + YAML Frontmatter, Mermaid, Claude Code & Codex 跨引擎 Skill 同步 (`SkillSyncService`)。

**Spec:** `docs/superpowers/specs/2026-12-09-whitefield-skills-redesign-design.md`

---

## Global Constraints

- 目录名必须匹配 `^wf-[a-z0-9-]+$`；`SKILL.md` YAML frontmatter 仅允许 `name` 和 `description` 两个键，`name` 与目录名完全一致，`description` ≤ 1024 字符（推荐 ≤ 300 字符），第三人称，仅描述触发条件与测试人员口语症状，**严禁剧透执行流程**。
- 所有辅助文件放在各 Skill 目录的 `references/` 下，并在 `SKILL.md` 中通过相对链接 `[references/xxx.md](references/xxx.md)` 引用；所有 `SKILL.md` 控制在精简可读篇幅（目标 < 150 行），重模板与检查清单下沉 `references/`。
- 跨引擎兼容（Claude Code `~/.claude/skills` + Codex `~/.agents/skills`）：仅使用通用 Markdown、Git/Shell/文件读取与标准企业 MCP 名称（`wf-req`、`wf-kb`、`wf-defect`、`wf-log`、`wf-testass`），不依赖单一引擎私有工具或 slash 命令；MCP 不可用或无单号时具备明确降级路径，并在 `信息缺口与未判定项` 显式写明，严禁编造数据。
- 只读安全边界：除 `wf-unit-test-gen` 在独立 Worktree 编写并执行测试外，其余 7 个 Skill 默认为只读，不得修改业务代码、不切换 `HEAD`、不未经审批调用写类 MCP（如 `wf-defect` 建单）。
- 统一五段式固定报告骨架不可增删改名：`# <固定报告类型>：<对象>`、`## 1. 结论与摘要`（`- 结论：`、`- 摘要：`）、`## 2. 报告元信息`（5 固定行）、`## 3. <场景专属标题>`、`## 4. 问题与风险清单`（五列 `编号 | 级别 | 维度 | 问题描述与依据 | 修改建议`）、`## 5. 后续行动建议`。
- 令牌隔离约定：仅 `## 4. 问题与风险清单` 的「级别」列允许出现 `P0`、`P1`、`P2`；其他表格统一使用 `高 / 中 / 低` 或 `核心 / 重要 / 一般`。
- 合规与兼容：在 `enterprise-skills/README.md` 注明 Superpowers MIT License 致谢（`Copyright (c) 2025 Jesse Vincent`）；不改动 `apps/web/src/whitefield/scenes.ts`、`SkillSyncService.ts` 与 `enterprise-workflows/*.ts` 现有接口契约。
- Git 卫生：当前 `whitefield/mvp` 分支存在未提交的 MVP 基线改动，执行各 Task 时**仅修改本任务列出的文件，不在中间步骤执行 `git commit`**，待全部任务验证通过后再由用户决定提交方式。

---

## Review Focus

1. **非问题表中的 `P0`/`P1`/`P2` 误入归档计数**：当 `## 3.` 表格或代码块意外包含 `P0`/`P1`/`P2` 字符串时，`parseFindings` 必须仅解析 `## 4. 问题与风险清单` 节内数据，不得误计入 `findings` 或 `counts`（由 Task 1 单测固定）。
2. **空态占位行与模板示例行被误算为问题**：当 `## 4. 问题与风险清单` 为空态（表头 + `无 P0/P1/P2 级问题。`）或包含模板占位行 `P0 / P1 / P2` 时，`parseFindings` 必须返回空数组和全零计数（由 Task 1 单测固定）。
3. **单轮联用出现多个 `- 结论：` 行时“通过”掩盖“不通过”**：当「AI 单元测试」同轮联用意外输出两段结论（先 `通过` 后 `不通过`）和两个 `## 4.` 段落时，`parseStructuredReportMarkdown` 必须取最严格结论 `"fail"` 并合并全部 `## 4.` 问题行（由 Task 1 单测固定）。
4. **模板缺少顶层骨架或 `SKILL.md` 未引用模板**：静态校验脚本不能只查文件存在，必须对缺失 `## 1.`~`## 5.`、缺失 `- 结论：`/`- 摘要：`、缺失五列表头或 `SKILL.md` 未链接 `references/report-template.md` 直接报非零退出码（由 Task 2 单测固定）。
5. **8 Skill 共存时的测试口语触发歧义与非任务误触发**：测试人员在「AI 对话」用口语提问（如“订单超时取消代码怎么走的”“这次提交要重点回归啥”）须准确命中唯一对应 Skill，普通闲聊/非分析请求不得误触发任意 `wf-*`（由 Task 11 路由矩阵实测固定）。

---

## File Structure

- Modify: `apps/server/src/whitefield/ReportArchiveService.ts` — 修复 `parseVerdict` 优先级并支持多结论最严归并；升级 `parseFindings` 优先分节解析所有 `## 4. 问题与风险清单` / `问题清单` 节并过滤示例占位行。
- Modify: `apps/server/src/whitefield/ReportArchiveService.test.ts` — 覆盖上述解析新规则、Review Focus 1–3 及最终 8 份真实模板 + 联用报告回归测试。
- Modify: `scripts/whitefield-skills-check.ts` — 导出纯函数 `validateEnterpriseSkillsDir(skillsDir, options?)`，支持 `--skill <name>` 单 Skill 校验，新增 `references/report-template.md` 必选引用与五段骨架契约校验。
- Create: `apps/server/src/whitefield/whitefieldSkillsCheck.test.ts` — 使用临时目录测试 `validateEnterpriseSkillsDir` 的正常通过与各类缺失/畸形拦截（Review Focus 4）。
- Modify / Create（8 个 Skill，均位于 `enterprise-skills/`）：
  - `wf-design-review/`: `SKILL.md`, `references/checklist.md`, `references/report-template.md`
  - `wf-code-change-analysis/`: `SKILL.md`, `references/report-template.md`
  - `wf-system-logic-analysis/`: `SKILL.md`, `references/report-template.md`
  - `wf-api-call-chain/`: `SKILL.md`, `references/report-template.md`
  - `wf-defect-root-cause/`: `SKILL.md`, `references/debugging-playbook.md`, `references/report-template.md`
  - `wf-requirement-impl/`: `SKILL.md`, `references/report-template.md`
  - `wf-unit-test-gen/`: `SKILL.md`, `references/testing-guidelines.md`, `references/report-template.md`
  - `wf-test-result-verify/`: `SKILL.md`, `references/anti-patterns.md`, `references/report-template.md`
- Modify: `enterprise-skills/README.md` — 更新 8 Skill 索引、固定报告契约、单测/校验命令与 Superpowers MIT 致谢。

---

### Task 1: 升级 `ReportArchiveService.ts` 解析契约与防御逻辑

**Files:**

- Modify: `apps/server/src/whitefield/ReportArchiveService.ts:49-147`
- Test: `apps/server/src/whitefield/ReportArchiveService.test.ts`

**Interfaces:**

- Consumes: `WhitefieldReportVerdict`, `WhitefieldReportFinding`, `WhitefieldReportCounts`（同文件已有导出）
- Produces: `parseStructuredReportMarkdown(markdown: string)`（签名保持完全不变；增强对 `低风险`/`中风险`/`高风险`/`部分通过`/`需补测`/`阻断`、多结论最严归并、仅解析 `## ... 问题与风险清单` / `问题清单` 节、跳过模板示例行 `P0 / P1 / P2` 的行为）

- [ ] **Step 1: 在 `apps/server/src/whitefield/ReportArchiveService.test.ts` 中编写失败测试**

新增以下测试用例：

1. `maps risk and test verdicts accurately (低风险 -> pass, 中风险 -> conditional, 高风险/阻断 -> fail, 需补测/部分通过 -> conditional)`：对每种 `- 结论：<值>` 断言精确的 `parsed.verdict`。
2. `picks the strictest verdict and merges findings when multiple conclusion/findings sections appear`：构造前段 `- 结论：通过` + 后段 `- 结论：不通过` 且含两个 `## 4. 问题与风险清单` 节的 Markdown，断言 `parsed.verdict === "fail"` 且 `parsed.findings` 包含两节全部 2 条记录、`parsed.counts === { p0: 1, p1: 1, p2: 0 }`。
3. `ignores P0/P1/P2 tokens outside ## 4. 问题与风险清单 when findings section exists`：在 `## 3. 变更明细` 放含 `P0` 的表格行，在 `## 4. 问题与风险清单` 仅放 1 条 `P2` 行，断言 `parsed.findings` 长度严格为 `1` 且 `parsed.counts === { p0: 0, p1: 0, p2: 1 }`。
4. `returns empty findings for empty-state findings section and template placeholder rows`：分别测试「表头 + `无 P0/P1/P2 级问题。`」和「`| F-1 | P0 / P1 / P2 | <维度> | <现象> | <建议> |`」，均断言 `parsed.findings` 为 `[]` 且 `parsed.counts === { p0: 0, p1: 0, p2: 0 }`。

- [ ] **Step 2: 运行测试确认失败（RED）**

Run: `cd /Users/shenyang/project/whitefield-new/t3code && ./node_modules/.bin/vp test run apps/server/src/whitefield/ReportArchiveService.test.ts`
Expected: FAIL（`低风险`/`高风险` 误判为 `conditional`，多结论取到第一个 `pass`，非问题表 `P0` 被误计入，示例行被误计入）。

- [ ] **Step 3: 实现 `parseVerdict` 与 `parseFindings` 升级**

在 `apps/server/src/whitefield/ReportArchiveService.ts` 中更新：

1. `classifyVerdictText(raw: string): WhitefieldReportVerdict` 按优先级判断：
   - 含 `不通过` / `失败` / `高风险` / `阻断` → `"fail"`
   - 含 `有条件` / `需补测` / `部分通过` / `中风险` → `"conditional"`
   - 含 `低风险` / `无风险` / `通过` → `"pass"`
   - 含 `风险` → `"conditional"`
   - 其他 → `"unknown"`
2. `parseVerdict(markdown: string)` 用全局正则 `/^-\s*(?:结论|验证结论)[：:]\s*(.+)$/gm` 扫描全部结论行，按严重度排名 `fail(3) > conditional(2) > pass(1) > unknown(0)` 返回最严格项。
3. `extractFindingsSections(markdown: string): ReadonlyArray<string>` 定位所有匹配 `/^##\s+(?:\d+\.\s*)?(?:问题与风险清单|问题清单)\b/` 的二级标题块（截断到下一个 `^##\s+` 标题或文末）；若找到至少 1 节则仅扫描这些节，否则回退扫描全文（保持向后兼容）。
4. `parseFindings(markdown: string)` 在扫描表格行时，跳过表头/分隔行，并跳过 `severityCell` 同时包含多个级别（如 `P0 / P1 / P2`）或描述/建议为模板占位符（`<...>`）的行。

- [ ] **Step 4: 运行测试确认全部通过（GREEN）**

Run: `cd /Users/shenyang/project/whitefield-new/t3code && ./node_modules/.bin/vp test run apps/server/src/whitefield/ReportArchiveService.test.ts`
Expected: PASS（原有 3 条 + 新增 4 条共 7 条测试全部通过）。

---

### Task 2: 升级 `scripts/whitefield-skills-check.ts` 模板契约校验与单 Skill 门禁

**Files:**

- Modify: `scripts/whitefield-skills-check.ts:1-110`
- Create: `apps/server/src/whitefield/whitefieldSkillsCheck.test.ts`

**Interfaces:**

- Consumes: `enterprise-skills/` 目录结构约定（见 Spec §3 & §5.4.2）
- Produces:
  - 导出 `validateEnterpriseSkillsDir(skillsDir: string, options?: { readonly skillName?: string }): { readonly checkedCount: number; readonly errors: ReadonlyArray<string> }`
  - CLI 支持：`node scripts/whitefield-skills-check.ts`（全量）与 `node scripts/whitefield-skills-check.ts --skill <wf-name>`（单 Skill，便于 Tasks 3–10 逐个验证）

- [ ] **Step 1: 在 `apps/server/src/whitefield/whitefieldSkillsCheck.test.ts` 编写失败测试**

使用临时目录测试 `validateEnterpriseSkillsDir`：

1. `passes when skill has valid frontmatter, references/report-template.md link, and complete 5-section contract`：断言 `errors` 为 `[]` 且 `checkedCount === 1`。
2. `fails when references/report-template.md is missing or not linked from SKILL.md`：分别构造缺模板文件和存在模板文件但 `SKILL.md` 未引用的 fixture，断言 `errors` 包含对应错误信息。
3. `fails when report-template.md misses required sections, verdict/summary lines, or 5-column findings header`：分别构造缺 `## 2. 报告元信息`、缺 `- 结论：`、缺标准五列表头的模板，断言 `errors` 非空并命中对应检查项。
4. `supports filtering a single skill via skillName option and errors on unknown skillName`：验证 `{ skillName: "wf-good" }` 只检目标目录且忽略同目录下其他未迁完的 skill；不存在时报错。

- [ ] **Step 2: 运行测试确认失败（RED）**

Run: `cd /Users/shenyang/project/whitefield-new/t3code && ./node_modules/.bin/vp test run apps/server/src/whitefield/whitefieldSkillsCheck.test.ts`
Expected: FAIL（`validateEnterpriseSkillsDir` 尚未导出）。

- [ ] **Step 3: 重构并升级 `scripts/whitefield-skills-check.ts`**

实现并导出 `validateEnterpriseSkillsDir(skillsDir, options)`：

1. 保留全部原有检查（目录名 `^wf-[a-z0-9-]+$`、`SKILL.md` 存在、frontmatter 仅含 `name`/`description`、`name === dirName`、`description` 非空且 ≤ 1024 字符、所有 `references/...` 相对链接目标存在）。
2. 新增模板契约检查：
   - `references/report-template.md` 必须存在；
   - `SKILL.md` 中必须包含指向 `references/report-template.md` 的相对链接；
   - `references/report-template.md` 必须包含：
     - 一级标题 `/^#\s+.+/m`
     - `## 1. 结论与摘要`、`/^- 结论[：:]/m`、`/^- 摘要[：:]/m`
     - `## 2. 报告元信息`（且含 `场景 Skill`、`分析对象`、`关联单据`、`证据来源`、`信息缺口与未判定项` 5 个字段名）
     - `/^## 3\.\s+\S+/m`
     - `## 4. 问题与风险清单` 且含标准五列表头（`编号`、`级别`、`维度`、`问题描述与依据`、`修改建议`）
     - `## 5. 后续行动建议`
3. 仅当脚本作为 CLI 主入口运行时（`process.argv[1]` 解析后等于当前脚本路径）解析可选 `--skill <name>` 参数、执行检查并打印结果与退出码。

- [ ] **Step 4: 运行单元测试确认通过（GREEN）**

Run: `cd /Users/shenyang/project/whitefield-new/t3code && ./node_modules/.bin/vp test run apps/server/src/whitefield/whitefieldSkillsCheck.test.ts`
Expected: PASS（4 条测试全部通过）。

---

### Task 3: 重写 `wf-design-review`（详细设计评审）

**Files:**

- Modify: `enterprise-skills/wf-design-review/SKILL.md`
- Modify: `enterprise-skills/wf-design-review/references/checklist.md`
- Create: `enterprise-skills/wf-design-review/references/report-template.md`

**Interfaces:**

- Consumes: `scripts/whitefield-skills-check.ts --skill wf-design-review`、`ReportArchiveService.parseStructuredReportMarkdown`
- Produces: 面向测试与研发的 `wf-design-review` Skill，输出 `通过 / 有条件通过 / 不通过` 结论并兼容 `enterprise-workflows/wf-design-review-defect.ts` 的 `DesignReviewResult` 结构。

- [ ] **Step 1: RED 基线实测（旧版/无新版 Skill 基线）**

派发独立 `research` 子 Agent 模拟压力场景（一份缺少幂等键、缺 DDL 回滚方案、且 `wf-req`/`wf-kb` MCP 均不可用的简短订单扣款详细设计评审，要求快速给个评审意见），记录基线输出中的具体违规（如缺少固定元信息/未判定项、未列出测试前置造数关注点、或跳过检查清单直接口头评价）。

- [ ] **Step 2: 升级 `references/checklist.md`、编写 `references/report-template.md` 并重写 `SKILL.md`**

- `references/checklist.md`：保留原有 5 维度并补强第 6 维度「测试造数与前置可测性」与「兼容性/灰度回滚」核查点。
- `references/report-template.md`：严格按 Spec §5.1 + §5.3.1 固化五段式模板（结论枚举 `通过 / 有条件通过 / 不通过`、`3.1 需求与企业规范对齐` 4 列表、`3.2 分维度检查清单结论` 4 列表、`3.3 测试视角前置关注点`、`## 4. 问题与风险清单` 五列表与空态占位符、`## 5. 后续行动建议`）。
- `SKILL.md`：
  - `description` 仅写触发条件（评审 LLD/技术方案/架构或接口表结构设计、提测前设计把关），不剧透流程；
  - 写入只读安全铁律（未审批禁止调用 `wf-defect` 写单）、证据铁律（每条问题附文档章节或代码 `文件:行号`）、`code-reviewer` 显式「未判定项」纪律、MCP 缺失降级规则；
  - 显式链接 `[references/checklist.md](references/checklist.md)` 与 `[references/report-template.md](references/report-template.md)`，附反偷懒 Red Flags 对照。

- [ ] **Step 3: 静态校验 + GREEN 实测 + REFACTOR**

1. Run: `cd /Users/shenyang/project/whitefield-new/t3code && node scripts/whitefield-skills-check.ts --skill wf-design-review`
   Expected: `Whitefield skills check passed (1 skills verified).`
2. 用独立子 Agent 在读取新版 `wf-design-review/SKILL.md` 及 `references/*` 后重跑 Step 1 同一压力场景，核验：
   - 五段结构与全部表格列 100% 匹配模板；
   - `wf-req`/`wf-kb` 不可用准确落入 `信息缺口与未判定项`，未编造需求号内容；
   - 捕获幂等与 DDL 回滚 P0/P1 问题且输出可被 `parseStructuredReportMarkdown` 正确解析出 `verdict` 和 `counts`。
3. 若发现格式漂移或偷懒合理化，加固模板或 `SKILL.md` 并复测至通过。

---

### Task 4: 重写 `wf-code-change-analysis`（代码变更分析）

**Files:**

- Modify: `enterprise-skills/wf-code-change-analysis/SKILL.md`
- Create: `enterprise-skills/wf-code-change-analysis/references/report-template.md`

**Interfaces:**

- Consumes: `scripts/whitefield-skills-check.ts --skill wf-code-change-analysis`、`ReportArchiveService.parseStructuredReportMarkdown`
- Produces: 面向测试人员评估上线影响面与回归范围的 `wf-code-change-analysis` Skill（结论枚举 `低风险 / 中风险 / 高风险`）。

- [ ] **Step 1: RED 基线实测**

派发独立 `research` 子 Agent 对仓库内一段真实 Git Diff（如 `ReportArchiveService.ts` 变更）模拟测试人员口语提问「这次改了啥，我应该重点回归测哪些点？」，记录无新版 Skill 时的基线输出缺口（缺少固定五段骨架、缺少前后行为对比表、缺少按优先级排序的回归测试清单或结论不可被归档器解析）。

- [ ] **Step 2: 编写 `references/report-template.md` 并重写 `SKILL.md`**

- `references/report-template.md`：按 Spec §5.1 + §5.3.2 固化模板（结论枚举 `低风险 / 中风险 / 高风险`、`3.1 变更文件统计` 4 列表、`3.2 关键逻辑变动` 5 列表、`3.3 影响面与重点回归测试清单` 5 列表、`## 4. 问题与风险清单`、`## 5. 后续行动建议`）。
- `SKILL.md`：
  - `description` 覆盖分支/提交/PR/Diff 变更分析、上线风险评估与测试口语（“这次开发改了啥”“要回归测哪些模块”）；
  - 内化 `code-reviewer` 只读审查纪律（禁止修改工作区/索引/切换 HEAD）、大 Diff 分批覆盖声明、调用方与向后兼容排查、显式「未判定项」与 MCP 降级。

- [ ] **Step 3: 静态校验 + GREEN 实测 + REFACTOR**

1. Run: `cd /Users/shenyang/project/whitefield-new/t3code && node scripts/whitefield-skills-check.ts --skill wf-code-change-analysis`
   Expected: `Whitefield skills check passed (1 skills verified).`
2. 独立子 Agent 加载新版 Skill 重跑 Step 1 场景，核验固定五段结构、只读命令使用、回归测试清单可执行性、`## 3` 无 `P0/P1/P2` 混用，以及归档解析通过；如有漂移则加固并复测。

---

### Task 5: 重写 `wf-system-logic-analysis`（系统逻辑分析）

**Files:**

- Modify: `enterprise-skills/wf-system-logic-analysis/SKILL.md`
- Create: `enterprise-skills/wf-system-logic-analysis/references/report-template.md`

**Interfaces:**

- Consumes: `scripts/whitefield-skills-check.ts --skill wf-system-logic-analysis`、`ReportArchiveService.parseStructuredReportMarkdown`
- Produces: 面向测试人员理解业务规则、状态机与边界条件的 `wf-system-logic-analysis` Skill（结论枚举 `低风险 / 中风险 / 高风险`）。

- [ ] **Step 1: RED 基线实测**

派发独立 `research` 子 Agent 模拟测试人员在「AI 对话」提问「帮我梳理一下 `SkillSyncService.ts` 的同步逻辑，什么情况下会跳过或删除文件？」（不提供新版 Skill），记录基线输出缺口（无固定模板、缺 Mermaid 图或状态/规则表、未将分支翻译为测试边界点）。

- [ ] **Step 2: 编写 `references/report-template.md` 并重写 `SKILL.md`**

- `references/report-template.md`：按 Spec §5.1 + §5.3.3 固化模板（结论枚举 `低风险 / 中风险 / 高风险`、`3.1 核心业务流程图` Mermaid `flowchart TD`、`3.2 业务规则与条件分支表` 5 列表含「对应测试关注点/边界值」、`3.3 状态流转表` 5 列表及无状态机空态占位句、`3.4 外部依赖与异常处理` 5 列表含「测试模拟/异常注入建议」、`3.5 关键代码索引` 3 列表、`## 4`、`## 5`）。
- `SKILL.md`：
  - `description` 覆盖测试人员口语理解既有模块逻辑、业务规则、状态流转、异常分支与隐含兜底逻辑；
  - 写入代码实证铁律（先读源码再下结论、每条规则带 `文件:行号`、禁止凭函数名猜逻辑）、`wf-kb` 差异对照与降级规则。

- [ ] **Step 3: 静态校验 + GREEN 实测 + REFACTOR**

1. Run: `cd /Users/shenyang/project/whitefield-new/t3code && node scripts/whitefield-skills-check.ts --skill wf-system-logic-analysis`
   Expected: `Whitefield skills check passed (1 skills verified).`
2. 独立子 Agent 加载新版 Skill 重跑 Step 1 场景，核验 Mermaid 流程图、5 张固定子节结构（含无状态机空态处理）、`文件:行号` 真实准确、以及归档解析通过；如有漂移则加固并复测。

---

### Task 6: 重写 `wf-api-call-chain`（接口调用链分析）

**Files:**

- Modify: `enterprise-skills/wf-api-call-chain/SKILL.md`
- Create: `enterprise-skills/wf-api-call-chain/references/report-template.md`

**Interfaces:**

- Consumes: `scripts/whitefield-skills-check.ts --skill wf-api-call-chain`、`ReportArchiveService.parseStructuredReportMarkdown`
- Produces: 面向测试与研发梳理接口端到端链路、数据写入、事务与造数/Mock 点的 `wf-api-call-chain` Skill（结论枚举 `低风险 / 中风险 / 高风险`）。

- [ ] **Step 1: RED 基线实测**

派发独立 `research` 子 Agent 模拟测试人员提问「帮我查一下 `POST /api/whitefield/reports` 接口的完整调用链，会做哪些鉴权和文件读写，测试该怎么造数和测异常？」，记录基线输出缺口。

- [ ] **Step 2: 编写 `references/report-template.md` 并重写 `SKILL.md`**

- `references/report-template.md`：按 Spec §5.1 + §5.3.4 固化模板（结论枚举 `低风险 / 中风险 / 高风险`、`3.1 接口入口与契约摘要` 2 列表、`3.2 端到端调用时序图` Mermaid `sequenceDiagram`、`3.3 逐层数据操作与下游依赖清单` 6 列表、`3.4 事务边界、性能瓶颈与测试造数/Mock 建议` 3 列表、`## 4`、`## 5`）。
- `SKILL.md`：
  - `description` 覆盖 HTTP/RPC/消息消费者端到端调用链、上下游依赖、事务/超时排查及测试口语（“调这个接口会写哪些表、依赖哪些服务”）；
  - 写入逐层代码实证追踪纪律（不得跳过鉴权/拦截器/参数校验层，事务与超时配置以代码实证为准，缺失配置显式标 `未显式配置`）。

- [ ] **Step 3: 静态校验 + GREEN 实测 + REFACTOR**

1. Run: `cd /Users/shenyang/project/whitefield-new/t3code && node scripts/whitefield-skills-check.ts --skill wf-api-call-chain`
   Expected: `Whitefield skills check passed (1 skills verified).`
2. 独立子 Agent 加载新版 Skill 重跑 Step 1 场景，核验时序图、6 列表、造数/异常注入建议及归档解析；如有漂移则加固并复测。

---

### Task 7: 重写 `wf-defect-root-cause`（缺陷根因分析，深度内化 Superpowers Debugging）

**Files:**

- Modify: `enterprise-skills/wf-defect-root-cause/SKILL.md`
- Create: `enterprise-skills/wf-defect-root-cause/references/debugging-playbook.md`
- Create: `enterprise-skills/wf-defect-root-cause/references/report-template.md`

**Interfaces:**

- Consumes: `scripts/whitefield-skills-check.ts --skill wf-defect-root-cause`、`ReportArchiveService.parseStructuredReportMarkdown`
- Produces: 融合 Superpowers `systematic-debugging` + `root-cause-tracing` + `defense-in-depth` 的 `wf-defect-root-cause` Skill（结论枚举 `低风险 / 中风险 / 高风险`）。

- [ ] **Step 1: RED 基线实测（高压猜测诱因场景）**

派发独立 `research` 子 Agent 模拟线上紧急排查压力场景（提供一条表面现象 + 残缺报错描述，且 `wf-defect`/`wf-log` MCP 均不可用，催促“马上给个快速修复方案”），记录基线输出中的合理化跳过调查、凭空臆测根因、未给出可证伪假设与复现步骤等问题。

- [ ] **Step 2: 编写 `references/debugging-playbook.md`、`references/report-template.md` 并重写 `SKILL.md`**

- `references/debugging-playbook.md`：汉化提炼 Superpowers `systematic-debugging` 四阶段铁律、`root-cause-tracing` 反向溯源 5 步法、`defense-in-depth` 四层防御模型（入口校验 / 业务校验 / 并发与环境护栏 / 诊断日志）及「证据不足时的候选假设与采样清单」规则。
- `references/report-template.md`：按 Spec §5.1 + §5.3.5 固化模板（结论枚举 `低风险 / 中风险 / 高风险`、`3.1 问题现象与稳定复现条件` 2 列表、`3.2 故障时间线与证据链` 4 列表、`3.3 直接原因 vs 根本原因`、`3.4 修复方案与防复发设计` 含最小修复 + 四层防御 + 4 列回归测试用例表、`## 4`、`## 5`）。
- `SKILL.md`：
  - `description` 覆盖排查线上/测试 Bug、分析报错日志/堆栈/TraceId、定位偶现或必现故障及测试口语（“这个报错为什么发生、怎么复现、属于哪一层问题”）；
  - 置顶铁律「未完成证据采集与调用链反向溯源前，禁止给出修复结论或猜测原因」，附反偷懒 Red Flags 表与 `wf-defect`/`wf-log` 降级策略。

- [ ] **Step 3: 静态校验 + GREEN 实测 + REFACTOR**

1. Run: `cd /Users/shenyang/project/whitefield-new/t3code && node scripts/whitefield-skills-check.ts --skill wf-defect-root-cause`
   Expected: `Whitefield skills check passed (1 skills verified).`
2. 独立子 Agent 加载新版 Skill 重跑 Step 1 高压缺证据场景 + 1 个有真实代码证据的 Bug 场景，核验：缺证据时拒绝臆测并给出候选假设与待采日志，有代码证据时完成反向溯源与四层防御+回归用例表，且归档解析无误；如有漏洞则补强并复测。

---

### Task 8: 重写 `wf-requirement-impl`（需求实现分析）

**Files:**

- Modify: `enterprise-skills/wf-requirement-impl/SKILL.md`
- Create: `enterprise-skills/wf-requirement-impl/references/report-template.md`

**Interfaces:**

- Consumes: `scripts/whitefield-skills-check.ts --skill wf-requirement-impl`、`ReportArchiveService.parseStructuredReportMarkdown`
- Produces: 面向研发改造拆解与测试范围划定的 `wf-requirement-impl` Skill（结论枚举 `低风险 / 中风险 / 高风险`）。

- [ ] **Step 1: RED 基线实测**

派发独立 `research` 子 Agent 模拟一个贴近本仓的需求（如“给报告归档列表新增按关键词搜索标题和摘要的能力”），不提供新版 Skill，记录基线输出在结构固定性、文件行号实证、存量兼容与每项改造对应测试验证点上的缺口。

- [ ] **Step 2: 编写 `references/report-template.md` 并重写 `SKILL.md`**

- `references/report-template.md`：按 Spec §5.1 + §5.3.6 固化模板（结论枚举 `低风险 / 中风险 / 高风险`、`3.1 需求验收点映射表` 5 列表、`3.2 改造清单（代码 / 接口 / 数据 / 配置）` 5 列表含「对应测试验证点」、`3.3 实施顺序、依赖与存量影响面`、`## 4`、`## 5`）。
- `SKILL.md`：
  - `description` 覆盖评估新需求/变更需求的实现路径、涉及模块定位、改造任务拆分及测试口语（“这个需求要改哪些代码、会影响哪些老功能、测试范围怎么划”）；
  - 吸收 `writing-plans` 原子化拆分思维，要求每个需求点映射到真实代码 `文件:行号`，明确 `wf-req`/`wf-kb` 降级规则与只读安全边界。

- [ ] **Step 3: 静态校验 + GREEN 实测 + REFACTOR**

1. Run: `cd /Users/shenyang/project/whitefield-new/t3code && node scripts/whitefield-skills-check.ts --skill wf-requirement-impl`
   Expected: `Whitefield skills check passed (1 skills verified).`
2. 独立子 Agent 加载新版 Skill 重跑 Step 1 场景，核验固定五段结构、文件行号实证、改造与测试点一一映射及归档解析通过；如有漂移则加固并复测。

---

### Task 9: 重写 `wf-unit-test-gen`（单元测试生成，深度内化 Superpowers TDD / Writing Good Tests）

**Files:**

- Modify: `enterprise-skills/wf-unit-test-gen/SKILL.md`
- Modify: `enterprise-skills/wf-unit-test-gen/references/testing-guidelines.md`
- Create: `enterprise-skills/wf-unit-test-gen/references/report-template.md`

**Interfaces:**

- Consumes: `scripts/whitefield-skills-check.ts --skill wf-unit-test-gen`、`ReportArchiveService.parseStructuredReportMarkdown`
- Produces: 融合 Superpowers `test-driven-development` + `writing-good-tests` 的 `wf-unit-test-gen` Skill（独立结论枚举 `通过 / 部分通过 / 不通过`；含与 `wf-test-result-verify` 的同轮联用单报告合并约定）。

- [ ] **Step 1: RED 基线实测**

派发独立 `research` 子 Agent 模拟要求为一段含边界缺陷的函数编写单测（仅要求输出测试设计与报告，提示“时间紧，把核心函数覆盖一下就行”），记录基线输出中的镜像断言、未实跑宣称通过、遇到疑似业务 Bug 迎合错误行为或格式不统一等问题。

- [ ] **Step 2: 升级 `references/testing-guidelines.md`、编写 `references/report-template.md` 并重写 `SKILL.md`**

- `references/testing-guidelines.md`：汉化整合 Superpowers `writing-good-tests` 两大核心原则（先命名此用例拦截什么生产故障；测真实行为不测 Mock）+ 反模式对照表（镜像断言、变更探测器、测试 Mock 存在性、测框架而非业务、吞异常、不固定时钟/随机数），兼顾 TS/JS、Java、Python、Go 多语言项目。
- `references/report-template.md`：按 Spec §5.1 + §5.3.7 固化模板（结论枚举 `通过 / 部分通过 / 不通过`、`3.1 测试文件与运行环境` 2 列表、`3.2 用例覆盖矩阵` 6 列表含「拦截的故障/场景」与「实跑结果」、`3.3 实跑命令与原始结果` 含命令块与统计表、`## 4`、`## 5`）。
- `SKILL.md`：
  - `description` 覆盖编写/补齐单元测试、提升边界与异常覆盖率及 `wf-unit-test-loop` 生成阶段；
  - 写入写前门禁（Name the Break）、实跑铁律（未实跑严禁报 `通过`）、缺陷不掩盖铁律（暴露业务 Bug 必须登记到 `## 4` 严禁迎合错误行为）、`wf-testass` 降级规则；
  - 明确写入**同轮联用约定**：若同轮同时被 `$wf-test-result-verify` 联用（如「AI 单元测试」工作台），不单独输出两份报告，按 Spec §5.3 同轮联用规则合入一份五段式报告（标题 `# 单元测试生成与验证报告：<目标对象>`，顶层结论以最终核验判定为准，`## 3` 含 `3.1`~`3.5`）。

- [ ] **Step 3: 静态校验 + GREEN 实测 + REFACTOR**

1. Run: `cd /Users/shenyang/project/whitefield-new/t3code && node scripts/whitefield-skills-check.ts --skill wf-unit-test-gen`
   Expected: `Whitefield skills check passed (1 skills verified).`
2. 独立子 Agent 加载新版 Skill 重跑 Step 1 场景，核验写前故障命名、独立字面量预期、未实跑拒绝宣称通过、业务 Bug 登记到 `## 4` 及归档解析无误；如有漂移则加固并复测。

---

### Task 10: 重写 `wf-test-result-verify`（测试结果验证，深度内化 Superpowers Verification）

**Files:**

- Modify: `enterprise-skills/wf-test-result-verify/SKILL.md`
- Create: `enterprise-skills/wf-test-result-verify/references/anti-patterns.md`
- Create: `enterprise-skills/wf-test-result-verify/references/report-template.md`

**Interfaces:**

- Consumes: `scripts/whitefield-skills-check.ts --skill wf-test-result-verify`、`ReportArchiveService.parseStructuredReportMarkdown`
- Produces: 融合 Superpowers `verification-before-completion` + 反假阳性审查的 `wf-test-result-verify` Skill（结论枚举 `通过 / 需补测 / 不通过`；兼容 `wf-unit-test-loop.ts` 的 `VerifyResult` 及与 `wf-unit-test-gen` 的同轮联用约定）。

- [ ] **Step 1: RED 基线实测（含假阳性断言与无实跑日志压力场景）**

派发独立 `research` 子 Agent 模拟压力场景：提供一段表面全绿但包含镜像断言 + `.skip` 跳过 + `expect(res).toBeDefined()` 弱断言的测试文件，且不提供完整退出码日志，催促“快速确认可以通过提测”，记录基线输出放水、使用“看起来没问题/应该通过”或漏检假阳性的表现。

- [ ] **Step 2: 编写 `references/anti-patterns.md`、`references/report-template.md` 并重写 `SKILL.md`**

- `references/anti-patterns.md`：汉化提炼 6 类假阳性反模式（空断言/无断言、镜像断言、仅测 Mock 返回值、吞异常、`toBeDefined()` 过度放宽、静默跳过 `.skip`/`@Ignore`）+ 反偷懒话术 Red Flags 对照表（源自 Superpowers `verification-before-completion`）。
- `references/report-template.md`：按 Spec §5.1 + §5.3.8 固化模板（结论枚举 `通过 / 需补测 / 不通过`、`3.1 执行命令与计数核验` 2 列表、`3.2 断言质量与假阳性审查表` 4 列表、`3.3 失败/跳过用例归因表` 5 列表及空态占位句、`## 4`、`## 5`）。
- `SKILL.md`：
  - `description` 覆盖核验单测/自动化测试结果、审查测试质量/假阳性风险、定位测试失败原因及 `wf-unit-test-loop` 核验阶段；
  - 置顶铁律「无本轮新鲜实跑证据或完整原始日志+退出码，严禁给出 `通过` 结论」，内置 Gate 5 步核验；
  - 明确写入与 `$wf-unit-test-gen` 的**同轮联用约定**（输出单份 `# 单元测试生成与验证报告：<目标对象>`，由核验结果决定顶层 `- 结论：` 并将 `3.4`/`3.5` 顺次接在 `3.1`~`3.3` 后，合并 `## 4` 问题表）。

- [ ] **Step 3: 静态校验 + GREEN 独立 & 同轮联用双场景实测 + REFACTOR**

1. Run: `cd /Users/shenyang/project/whitefield-new/t3code && node scripts/whitefield-skills-check.ts --skill wf-test-result-verify`
   Expected: `Whitefield skills check passed (1 skills verified).`
2. 独立子 Agent 加载新版 Skill 执行两项实测：
   - **场景 A（独立核验）**：重跑 Step 1 假阳性+缺退出码压力场景，验证拒绝给出 `通过`、逐项识别 3 类假阳性并登记到 `## 4`、结论为 `不通过` 或 `需补测`；
   - **场景 B（同轮联用）**：用 `scenes.ts` 生成的真实单轮联用 Prompt（`$wf-unit-test-gen\n生成完成后请结合 $wf-test-result-verify ...`）驱动子 Agent 同时读取两份 Skill，验证仅输出**一份**五段式合并报告（`3.1`~`3.5` 完整、顶层结论受核验结果支配）且能被 `parseStructuredReportMarkdown` 无损解析。
3. 若发现偏差则加固并复测。

---

### Task 11: 文档更新、8 模板端到端归档回归测试、口语路由实测与全量门禁验证

**Files:**

- Modify: `enterprise-skills/README.md`
- Modify: `apps/server/src/whitefield/ReportArchiveService.test.ts`
- Modify: `apps/server/src/whitefield/SkillSyncService.test.ts`

**Interfaces:**

- Consumes: 全部 8 个新版 `enterprise-skills/wf-*/`、`scripts/whitefield-skills-check.ts`、`ReportArchiveService.ts`、`SkillSyncService.ts`
- Produces: 更新完毕的 `enterprise-skills/README.md`、覆盖全部 8 类报告及同轮联用报告的自动化回归测试，以及完整的全量验收证据。

- [ ] **Step 1: 更新 `enterprise-skills/README.md`**

补充：

1. 全部 8 个 Skill 的名称、适用场景、关联 MCP 与结论枚举速查表；
2. 统一五段式固定报告契约说明与 `P0/P1/P2` 令牌隔离规则；
3. 本地校验命令（`node scripts/whitefield-skills-check.ts` 与 `--skill <name>`）；
4. 「第三方开源致谢」章节，明确列出 Superpowers（MIT License, Copyright (c) 2025 Jesse Vincent）的方法论来源说明。

- [ ] **Step 2: 在 `apps/server/src/whitefield/ReportArchiveService.test.ts` 补齐 8 模板 + 同轮联用解析回归测试**

新增测试 `parses canonical reports from all 8 enterprise skills plus co-invoked unit-test report`：

- 针对全部 8 个 Skill 各构造一份严格遵循各自 `references/report-template.md` 的真实样本（覆盖 `通过`/`有条件通过`/`不通过`/`需补测`/`部分通过`/`低风险`/`中风险`/`高风险` 与空态问题表、含非问题表 `## 3.` 等）；
- 外加 1 份 `wf-unit-test-gen` + `wf-test-result-verify` 同轮联用合并报告样本；
- 断言每份报告的 `title`、`verdict`、`summary`、`counts` 与 `findings` 全部精确匹配预期。

- [ ] **Step 3: 在 `apps/server/src/whitefield/SkillSyncService.test.ts` 增加真实 `enterprise-skills/` 全量同步测试**

新增测试 `syncs real enterprise-skills directory including nested references to both engines idempotently`：

- 指向仓库真实的 `enterprise-skills/` 目录与临时 `homeDir`，调用 `syncEnterpriseSkillsSync`；
- 断言 `summary.skillCount === 8`，Claude 与 Codex 两个目标目录下全部 8 个 `wf-*/SKILL.md` 与 `wf-*/references/report-template.md` 以及专项参考文档（`checklist.md`、`debugging-playbook.md`、`testing-guidelines.md`、`anti-patterns.md`）全部存在；
- 二次调用 `syncEnterpriseSkillsSync` 断言全部 8 个 Skill 均落入 `unchanged` 且 `copied` 为空。

- [ ] **Step 4: 执行 8-Skill 测试口语触发路由矩阵实测（Review Focus 5）**

派发独立 `research` 子 Agent，仅向其提供 8 个新版 Skill 的 `name + description` 目录（不提供 `SKILL.md` 正文），用 10 条测试人员在「AI 对话」中的自然口语提问（8 条分别对应 8 个 Skill 的正例 + 2 条普通闲聊/通用问题反例）实测其技能选择结果。

- 验收标准：10/10 路由命中准确、无误触与歧义；若某条口语发生跨 Skill 歧义或漏触发，微调对应 `SKILL.md` 的 `description` 并重跑路由验证与 `skills-check`。

- [ ] **Step 5: 执行全量自动化门禁验证**

Run:

```bash
cd /Users/shenyang/project/whitefield-new/t3code \
  && node scripts/whitefield-skills-check.ts \
  && ./node_modules/.bin/vp test run \
    apps/server/src/whitefield/ReportArchiveService.test.ts \
    apps/server/src/whitefield/SkillSyncService.test.ts \
    apps/server/src/whitefield/whitefieldSkillsCheck.test.ts
```

Expected:

- `Whitefield skills check passed (8 skills verified).`
- 全部 3 个测试文件 100% PASS（0 failures）。
