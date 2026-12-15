// oxlint-disable effecttsgo/node-builtin-import -- Temp git repo tests for WhitefieldProjectContextService.
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import { afterEach, describe, expect, it } from "vite-plus/test";
import { getWhitefieldProjectContextSync } from "./WhitefieldProjectContextService.ts";

const tempDirs: Array<string> = [];

function createTempRepo(): string {
  const dir = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "wf-proj-ctx-"));
  tempDirs.push(dir);
  NodeChildProcess.execFileSync("git", ["init", "-q"], { cwd: dir });
  NodeChildProcess.execFileSync("git", ["config", "user.name", "Test User"], { cwd: dir });
  NodeChildProcess.execFileSync("git", ["config", "user.email", "test@example.com"], { cwd: dir });
  NodeFS.mkdirSync(NodePath.join(dir, "docs"), { recursive: true });
  NodeFS.mkdirSync(NodePath.join(dir, "src"), { recursive: true });
  NodeFS.writeFileSync(NodePath.join(dir, "docs", "order-req.md"), "# 订单需求\n", "utf8");
  NodeFS.writeFileSync(NodePath.join(dir, "README.md"), "# Demo\n", "utf8");
  NodeFS.writeFileSync(NodePath.join(dir, "src", "index.ts"), "export const x = 1;\n", "utf8");
  NodeChildProcess.execFileSync("git", ["add", "-A"], { cwd: dir });
  NodeChildProcess.execFileSync("git", ["commit", "-q", "-m", "feat: init order requirement"], {
    cwd: dir,
  });
  return dir;
}

afterEach(() => {
  for (const dir of tempDirs.splice(0, tempDirs.length)) {
    NodeFS.rmSync(dir, { recursive: true, force: true });
  }
});

describe("WhitefieldProjectContextService", () => {
  it("lists recent git commits and project markdown documents while ignoring non-doc sources", () => {
    const repoDir = createTempRepo();
    const ctx = getWhitefieldProjectContextSync(repoDir, 10);
    expect(ctx).not.toBeNull();
    expect(ctx?.commits).toHaveLength(1);
    expect(ctx?.commits[0]?.subject).toBe("feat: init order requirement");
    expect(ctx?.docs).toContain("docs/order-req.md");
    expect(ctx?.docs).toContain("README.md");
    expect(ctx?.docs).not.toContain("src/index.ts");
  });

  it("returns null for relative or missing paths", () => {
    expect(getWhitefieldProjectContextSync("relative/path")).toBeNull();
    expect(getWhitefieldProjectContextSync("/nonexistent/whitefield/path/12345")).toBeNull();
  });
});
