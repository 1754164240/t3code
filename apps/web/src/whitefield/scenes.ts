/* oxlint-disable t3code/no-untranslated-copy -- 白域 internal Chinese scene copy */
import type { DraftThreadEnvMode } from "../composerDraftStore";

export type WhitefieldSceneId = "chat" | "design-review" | "code-analysis" | "unit-test";

export interface SceneFieldOption {
  readonly value: string;
  readonly label: string;
}

export interface SceneFormField {
  readonly id: string;
  readonly label: string;
  readonly placeholder: string;
  readonly kind: "text" | "textarea" | "select" | "commit" | "doc";
  readonly required?: boolean;
  readonly allowProjectDocs?: boolean;
  readonly options?: ReadonlyArray<SceneFieldOption>;
  readonly defaultValue?: string;
}

export interface WhitefieldScenePreset {
  readonly id: WhitefieldSceneId;
  readonly title: string;
  readonly subtitle: string;
  readonly badge: string;
  readonly defaultSkill: string | null;
  readonly defaultEnvMode: DraftThreadEnvMode;
  readonly form: ReadonlyArray<SceneFormField>;
}

/** 本地上传的需求/设计文档内容键前缀，用于把文本内容安全内联到提示词中。 */
export const SCENE_DOC_CONTENT_KEY_PREFIX = "__docContent:";

export function getSceneDocContentKey(fieldId: string): string {
  return `${SCENE_DOC_CONTENT_KEY_PREFIX}${fieldId}`;
}

export const WHITEFIELD_SCENES: ReadonlyArray<WhitefieldScenePreset> = [
  {
    id: "chat",
    title: "AI 对话",
    subtitle: "自由对话、代码问答、方案讨论与多引擎协作（Claude Code / Codex）",
    badge: "通用会话",
    defaultSkill: null,
    defaultEnvMode: "local",
    form: [],
  },
  {
    id: "design-review",
    title: "详细设计评审",
    subtitle: "对照企业需求与知识库规范，自动审查详细设计完整性、接口契约与风险",
    badge: "$wf-design-review",
    defaultSkill: "wf-design-review",
    defaultEnvMode: "local",
    form: [
      {
        id: "doc",
        label: "设计文档（仓内路径 / 链接 / 本地文档）",
        placeholder: "例如 docs/design/order-reconcile.md 或选择上方仓内文档 / 上传本地文档",
        kind: "doc",
        allowProjectDocs: true,
        required: true,
      },
      {
        id: "reqId",
        label: "关联需求号（可选）",
        placeholder: "例如 REQ-2026-001，将通过 wf-req MCP 自动拉取需求正文",
        kind: "text",
      },
      {
        id: "notes",
        label: "重点关注事项（可选）",
        placeholder: "例如：重点核查并发幂等、灰度兼容与数据迁移回滚方案",
        kind: "textarea",
      },
    ],
  },
  {
    id: "code-analysis",
    title: "AI 代码分析",
    subtitle: "支持代码变更分析、系统逻辑梳理、接口调用链追踪、缺陷根因定位与需求文档对照分析",
    badge: "多 Skill 分析",
    defaultSkill: "wf-code-change-analysis",
    defaultEnvMode: "local",
    form: [
      {
        id: "skill",
        label: "分析类型",
        placeholder: "选择企业分析 Skill",
        kind: "select",
        required: true,
        defaultValue: "wf-code-change-analysis",
        options: [
          { value: "wf-code-change-analysis", label: "代码变更分析 ($wf-code-change-analysis)" },
          { value: "wf-requirement-impl", label: "需求实现对照分析 ($wf-requirement-impl)" },
          { value: "wf-system-logic-analysis", label: "系统逻辑分析 ($wf-system-logic-analysis)" },
          { value: "wf-api-call-chain", label: "接口调用链分析 ($wf-api-call-chain)" },
          { value: "wf-defect-root-cause", label: "缺陷根因分析 ($wf-defect-root-cause)" },
        ],
      },
      {
        id: "requirementDoc",
        label: "需求文档（可选，支持按需求文档分析实现与偏差）",
        placeholder: "选择本地文档，或输入本地文件路径 / 需求链接",
        kind: "doc",
      },
      {
        id: "commit",
        label: "关联提交（可选，支持选择最近 Git 提交或输入范围）",
        placeholder: "例如 main..HEAD、HEAD~1 或从上方下拉选择提交",
        kind: "commit",
      },
      {
        id: "target",
        label: "分析目标（模块 / 接口 / 缺陷号；已选提交或需求文档时可留空）",
        placeholder: "例如 src/order/reconcile.ts、POST /api/orders 或 BUG-2026-042",
        kind: "text",
      },
      {
        id: "notes",
        label: "补充说明（可选）",
        placeholder: "可填写 TraceId、报错堆栈或重点排查范围",
        kind: "textarea",
      },
    ],
  },
  {
    id: "unit-test",
    title: "AI 单元测试",
    subtitle: "在独立 Worktree 中支持按提交与需求文档生成单元测试并执行结果验证",
    badge: "$wf-unit-test-gen",
    defaultSkill: "wf-unit-test-gen",
    defaultEnvMode: "worktree",
    form: [
      {
        id: "commit",
        label: "目标提交（可选，按所选提交改动生成/补齐单测）",
        placeholder: "从上方下拉选择最近提交，或输入提交哈希 / 范围（如 HEAD~1..HEAD）",
        kind: "commit",
      },
      {
        id: "requirementDoc",
        label: "需求文档（可选，按需求验收标准推导边界与断言）",
        placeholder: "选择本地文档，或输入本地文件路径 / 需求链接",
        kind: "doc",
      },
      {
        id: "target",
        label: "目标文件、类或函数（已选提交或需求文档时可留空）",
        placeholder: "例如 apps/server/src/order/reconcile.ts",
        kind: "text",
      },
      {
        id: "framework",
        label: "测试框架（可选）",
        placeholder: "留空自动探测项目现有框架（Vitest / Jest / JUnit / Pytest 等）",
        kind: "text",
      },
      {
        id: "notes",
        label: "重点覆盖场景（可选）",
        placeholder: "例如：重点补齐空值边界、并发重试和外部超时分支",
        kind: "textarea",
      },
    ],
  },
];

export function getWhitefieldScene(sceneId: WhitefieldSceneId): WhitefieldScenePreset {
  const found = WHITEFIELD_SCENES.find((scene) => scene.id === sceneId);
  if (!found) {
    return WHITEFIELD_SCENES[0]!;
  }
  return found;
}

export function getDefaultSceneValues(sceneId: WhitefieldSceneId): Record<string, string> {
  const scene = getWhitefieldScene(sceneId);
  const values: Record<string, string> = {};
  for (const field of scene.form) {
    values[field.id] = field.defaultValue ?? "";
  }
  return values;
}

export function validateSceneValues(
  sceneId: WhitefieldSceneId,
  values: Readonly<Record<string, string>>,
): string | null {
  const scene = getWhitefieldScene(sceneId);
  for (const field of scene.form) {
    if (field.required && !values[field.id]?.trim()) {
      return `请填写「${field.label}」`;
    }
  }

  if (scene.id === "code-analysis") {
    const hasTarget = Boolean(values.target?.trim());
    const hasCommit = Boolean(values.commit?.trim());
    const hasDoc = Boolean(
      values.requirementDoc?.trim() || values[getSceneDocContentKey("requirementDoc")]?.trim(),
    );
    if (!hasTarget && !hasCommit && !hasDoc) {
      return "请至少填写「分析目标」、选择「关联提交」或提供「需求文档」中的一项";
    }
  }

  if (scene.id === "unit-test") {
    const hasTarget = Boolean(values.target?.trim());
    const hasCommit = Boolean(values.commit?.trim());
    const hasDoc = Boolean(
      values.requirementDoc?.trim() || values[getSceneDocContentKey("requirementDoc")]?.trim(),
    );
    if (!hasTarget && !hasCommit && !hasDoc) {
      return "请至少填写「目标文件、类或函数」、选择「目标提交」或提供「需求文档」中的一项";
    }
  }

  return null;
}

export function renderScenePrompt(
  sceneId: WhitefieldSceneId,
  values: Readonly<Record<string, string>>,
): string {
  const scene = getWhitefieldScene(sceneId);
  if (scene.id === "chat") {
    return "";
  }

  const hasReqDoc = Boolean(
    values.requirementDoc?.trim() || values[getSceneDocContentKey("requirementDoc")]?.trim(),
  );
  const hasCommit = Boolean(values.commit?.trim());
  const activeSkill =
    scene.id === "code-analysis" ? values.skill?.trim() || scene.defaultSkill : scene.defaultSkill;

  const lines: string[] = [];
  if (activeSkill) {
    lines.push(`$${activeSkill}`);
  }
  if (scene.id === "code-analysis" && hasReqDoc) {
    lines.push("请结合下方需求文档对照当前代码实现，核查功能点覆盖、偏差与回归测试范围。");
  }
  if (scene.id === "unit-test") {
    if (hasCommit && hasReqDoc) {
      lines.push(
        "请聚焦所选提交的代码改动，并结合需求文档推导独立预期值与边界用例（禁止修改业务源码）。",
      );
    } else if (hasCommit) {
      lines.push("请聚焦所选提交的代码改动生成与补齐单元测试（禁止修改业务源码）。");
    } else if (hasReqDoc) {
      lines.push("请结合需求文档验收标准推导边界与异常分支单元测试（禁止修改业务源码）。");
    }
    lines.push("生成完成后请结合 $wf-test-result-verify 核验测试执行结果与断言质量。");
  }

  for (const field of scene.form) {
    if (field.id === "skill") continue;
    const val = values[field.id]?.trim();
    if (!val) continue;
    lines.push(`${field.label}：${val}`);
  }

  for (const field of scene.form) {
    if (field.kind !== "doc") continue;
    const docContent = values[getSceneDocContentKey(field.id)]?.trim();
    if (!docContent) continue;
    const docName = values[field.id]?.trim() || field.label;
    lines.push("", `以下是附带的「${docName}」正文内容：`, "```markdown", docContent, "```");
  }

  return lines.join("\n");
}
