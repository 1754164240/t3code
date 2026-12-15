import { describe, expect, it } from "vite-plus/test";

import {
  getDefaultSceneValues,
  getSceneDocContentKey,
  renderScenePrompt,
  validateSceneValues,
  WHITEFIELD_SCENES,
} from "./scenes";

describe("whitefield scenes", () => {
  it("defines the 4 top-level platform scenes", () => {
    expect(WHITEFIELD_SCENES.map((scene) => scene.id)).toEqual([
      "chat",
      "design-review",
      "code-analysis",
      "unit-test",
    ]);
  });

  it("validates required fields and renders design-review prompt", () => {
    expect(validateSceneValues("design-review", { doc: "" })).toContain("设计文档");
    expect(validateSceneValues("design-review", { doc: "docs/lld.md" })).toBeNull();

    const prompt = renderScenePrompt("design-review", {
      doc: "docs/lld.md",
      reqId: "REQ-2026-001",
      notes: "重点关注幂等性",
    });
    expect(prompt).toContain("$wf-design-review");
    expect(prompt).toContain("docs/lld.md");
    expect(prompt).toContain("REQ-2026-001");
    expect(prompt).toContain("重点关注幂等性");
  });

  it("supports requirement doc and commit selection in code-analysis without forcing target", () => {
    const defaults = getDefaultSceneValues("code-analysis");
    expect(defaults.skill).toBe("wf-code-change-analysis");

    expect(validateSceneValues("code-analysis", { skill: "wf-requirement-impl" })).toContain(
      "需求文档",
    );
    expect(
      validateSceneValues("code-analysis", {
        skill: "wf-requirement-impl",
        requirementDoc: "docs/order-req.md",
      }),
    ).toBeNull();

    const prompt = renderScenePrompt("code-analysis", {
      skill: "wf-requirement-impl",
      requirementDoc: "docs/order-req.md",
      [getSceneDocContentKey("requirementDoc")]: "# 需求正文\n1. 支持幂等重试",
      commit: "5da0e766",
    });
    expect(prompt.startsWith("$wf-requirement-impl\n")).toBe(true);
    expect(prompt).toContain("需求文档");
    expect(prompt).toContain("docs/order-req.md");
    expect(prompt).toContain("5da0e766");
    expect(prompt).toContain("# 需求正文");
  });

  it("supports selecting commit and requirement doc in unit-test without forcing manual target", () => {
    expect(validateSceneValues("unit-test", {})).toContain("目标提交");
    expect(
      validateSceneValues("unit-test", {
        commit: "41a32b8c",
        requirementDoc: "docs/ai-client-req.md",
      }),
    ).toBeNull();

    const unitTestPrompt = renderScenePrompt("unit-test", {
      commit: "41a32b8c",
      requirementDoc: "docs/ai-client-req.md",
      framework: "JUnit 5",
    });
    expect(unitTestPrompt).toContain("$wf-unit-test-gen");
    expect(unitTestPrompt).toContain("$wf-test-result-verify");
    expect(unitTestPrompt).toContain("41a32b8c");
    expect(unitTestPrompt).toContain("docs/ai-client-req.md");
    expect(unitTestPrompt).toContain("聚焦所选提交的代码改动");
  });

  it("exposes all 5 enterprise code-analysis subtypes and uses worktree isolation for unit-test", () => {
    const codeScene = WHITEFIELD_SCENES.find((scene) => scene.id === "code-analysis");
    const skillField = codeScene?.form.find((field) => field.id === "skill");
    const skillIds = skillField?.options?.map((opt) => opt.value) ?? [];

    expect(skillIds).toEqual([
      "wf-code-change-analysis",
      "wf-requirement-impl",
      "wf-system-logic-analysis",
      "wf-api-call-chain",
      "wf-defect-root-cause",
    ]);

    for (const skillId of skillIds) {
      const rendered = renderScenePrompt("code-analysis", {
        skill: skillId,
        target: "execute/src/main/java/io/perceptor/ai/AiClientConfigService.java",
      });
      expect(rendered.startsWith(`$${skillId}\n`)).toBe(true);
    }

    const unitTestScene = WHITEFIELD_SCENES.find((scene) => scene.id === "unit-test");
    expect(unitTestScene?.defaultEnvMode).toBe("worktree");
    expect(
      codeScene?.form.find((field) => field.id === "requirementDoc")?.allowProjectDocs,
    ).toBeFalsy();
    expect(
      unitTestScene?.form.find((field) => field.id === "requirementDoc")?.allowProjectDocs,
    ).toBeFalsy();
    expect(renderScenePrompt("chat", {})).toBe("");
  });
});
