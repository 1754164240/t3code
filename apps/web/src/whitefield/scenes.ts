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
  readonly kind: "text" | "textarea" | "select";
  readonly required?: boolean;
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
        label: "设计文档路径或链接",
        placeholder: "例如 docs/design/order-reconcile.md 或知识库链接（也可在下一屏直接上传附件）",
        kind: "text",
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
    subtitle: "支持代码变更分析、系统逻辑梳理、接口调用链追踪与缺陷根因定位",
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
          { value: "wf-system-logic-analysis", label: "系统逻辑分析 ($wf-system-logic-analysis)" },
          { value: "wf-api-call-chain", label: "接口调用链分析 ($wf-api-call-chain)" },
          { value: "wf-defect-root-cause", label: "缺陷根因分析 ($wf-defect-root-cause)" },
          { value: "wf-requirement-impl", label: "需求实现分析 ($wf-requirement-impl)" },
        ],
      },
      {
        id: "target",
        label: "分析目标（分支 / 模块 / 接口 / 缺陷号）",
        placeholder: "例如 main..HEAD、src/order/reconcile.ts、POST /api/orders 或 BUG-2026-042",
        kind: "text",
        required: true,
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
    subtitle: "在独立 Worktree 中按企业规范生成单元测试并执行结果验证",
    badge: "$wf-unit-test-gen",
    defaultSkill: "wf-unit-test-gen",
    defaultEnvMode: "worktree",
    form: [
      {
        id: "target",
        label: "目标文件、类或函数",
        placeholder: "例如 apps/server/src/order/reconcile.ts",
        kind: "text",
        required: true,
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

  const activeSkill =
    scene.id === "code-analysis" ? values.skill?.trim() || scene.defaultSkill : scene.defaultSkill;

  const lines: string[] = [];
  if (activeSkill) {
    lines.push(`$${activeSkill}`);
  }
  if (scene.id === "unit-test") {
    lines.push("生成完成后请结合 $wf-test-result-verify 核验测试执行结果与断言质量。");
  }

  for (const field of scene.form) {
    if (field.id === "skill") continue;
    const val = values[field.id]?.trim();
    if (!val) continue;
    lines.push(`${field.label}：${val}`);
  }

  return lines.join("\n");
}
