// @effect-diagnostics nodeBuiltinImport:off - Temp-directory tests for WorkflowSyncService.
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import { afterEach, describe, expect, it } from "vite-plus/test";

import { syncEnterpriseWorkflowsSync } from "./WorkflowSyncService.ts";

const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), prefix));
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

describe("WorkflowSyncService", () => {
  it("copies wf-*.ts workflows, skips unchanged, updates changed, removes deleted, and preserves user workflows", () => {
    const sourceDir = makeTempDir("wf-wf-src-");
    const targetDir = makeTempDir("wf-wf-dst-");

    NodeFS.writeFileSync(NodePath.join(sourceDir, "wf-unit-test-loop.ts"), "// v1\n", "utf8");
    NodeFS.writeFileSync(NodePath.join(sourceDir, "wf-design-review.ts"), "// v1\n", "utf8");
    NodeFS.writeFileSync(NodePath.join(sourceDir, "README.md"), "# docs\n", "utf8");

    // Pre-existing user workflow and unmanaged wf-* file must never be overwritten.
    NodeFS.writeFileSync(NodePath.join(targetDir, "my-release.ts"), "// user\n", "utf8");
    NodeFS.writeFileSync(NodePath.join(targetDir, "wf-user-owned.ts"), "// user wf\n", "utf8");

    const first = syncEnterpriseWorkflowsSync({ sourceDir, targetDir, env: {} });
    expect(first?.copied).toEqual(["wf-design-review.ts", "wf-unit-test-loop.ts"]);
    expect(NodeFS.existsSync(NodePath.join(targetDir, "README.md"))).toBe(false);

    const second = syncEnterpriseWorkflowsSync({ sourceDir, targetDir, env: {} });
    expect(second?.copied).toEqual([]);
    expect(second?.unchanged).toEqual(["wf-design-review.ts", "wf-unit-test-loop.ts"]);

    // Modify one, remove one.
    NodeFS.writeFileSync(NodePath.join(sourceDir, "wf-unit-test-loop.ts"), "// v2\n", "utf8");
    NodeFS.rmSync(NodePath.join(sourceDir, "wf-design-review.ts"), { force: true });

    const third = syncEnterpriseWorkflowsSync({ sourceDir, targetDir, env: {} });
    expect(third?.copied).toEqual(["wf-unit-test-loop.ts"]);
    expect(third?.removed).toEqual(["wf-design-review.ts"]);
    expect(NodeFS.existsSync(NodePath.join(targetDir, "wf-design-review.ts"))).toBe(false);
    expect(NodeFS.readFileSync(NodePath.join(targetDir, "wf-unit-test-loop.ts"), "utf8")).toBe(
      "// v2\n",
    );
    expect(NodeFS.existsSync(NodePath.join(targetDir, "my-release.ts"))).toBe(true);
    expect(NodeFS.existsSync(NodePath.join(targetDir, "wf-user-owned.ts"))).toBe(true);
  });
});
