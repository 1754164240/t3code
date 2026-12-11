import { describe, expect, it } from "vite-plus/test";

import {
  getDefaultSceneValues,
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

  it("renders selected skill for code-analysis and includes verify skill for unit-test", () => {
    const defaults = getDefaultSceneValues("code-analysis");
    expect(defaults.skill).toBe("wf-code-change-analysis");

    const analysisPrompt = renderScenePrompt("code-analysis", {
      skill: "wf-defect-root-cause",
      target: "BUG-2026-042",
      notes: "trace=abc123",
    });
    expect(analysisPrompt.startsWith("$wf-defect-root-cause\n")).toBe(true);
    expect(analysisPrompt).toContain("BUG-2026-042");

    const unitTestPrompt = renderScenePrompt("unit-test", {
      target: "src/order.ts",
      framework: "vitest",
    });
    expect(unitTestPrompt).toContain("$wf-unit-test-gen");
    expect(unitTestPrompt).toContain("$wf-test-result-verify");
    expect(unitTestPrompt).toContain("src/order.ts");
  });

  it("exposes all 5 enterprise code-analysis subtypes and uses worktree isolation for unit-test", () => {
    const codeScene = WHITEFIELD_SCENES.find((scene) => scene.id === "code-analysis");
    const skillField = codeScene?.form.find((field) => field.id === "skill");
    const skillIds = skillField?.options?.map((opt) => opt.value) ?? [];

    expect(skillIds).toEqual([
      "wf-code-change-analysis",
      "wf-system-logic-analysis",
      "wf-api-call-chain",
      "wf-defect-root-cause",
      "wf-requirement-impl",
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
    expect(renderScenePrompt("chat", {})).toBe("");
  });
});
