import { describe, expect, it } from "vite-plus/test";

import { resolveThreadScene } from "./threadSceneStore";

describe("threadSceneStore", () => {
  it("isolates thread scene lookup by environmentId while keeping legacy bare threadId fallback", () => {
    const map = {
      "env-1:thread-a": "design-review" as const,
      "env-2:thread-a": "unit-test" as const,
      "legacy-thread": "code-analysis" as const,
    };

    expect(resolveThreadScene(map, "thread-a", "env-1")).toBe("design-review");
    expect(resolveThreadScene(map, "thread-a", "env-2")).toBe("unit-test");
    expect(resolveThreadScene(map, "thread-a", "env-3")).toBe("chat");
    expect(resolveThreadScene(map, "legacy-thread", "env-1")).toBe("code-analysis");
  });
});
