// @effect-diagnostics nodeBuiltinImport:off - Temp-directory assertions for SkillSyncService.
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import { afterEach, describe, expect, it } from "vite-plus/test";

import { resolveDefaultSkillTargetDirs, syncEnterpriseSkillsSync } from "./SkillSyncService.ts";

const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function writeSkill(root: string, name: string, body: string, extraFile?: [string, string]): void {
  const dir = NodePath.join(root, name);
  NodeFS.mkdirSync(dir, { recursive: true });
  NodeFS.writeFileSync(
    NodePath.join(dir, "SKILL.md"),
    `---\nname: ${name}\ndescription: test skill ${name}\n---\n\n${body}\n`,
    "utf8",
  );
  if (extraFile) {
    const [rel, content] = extraFile;
    const full = NodePath.join(dir, rel);
    NodeFS.mkdirSync(NodePath.dirname(full), { recursive: true });
    NodeFS.writeFileSync(full, content, "utf8");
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

describe("SkillSyncService", () => {
  it("copies wf-* skills to both Claude and Codex target dirs and skips unchanged on second run", () => {
    const sourceDir = makeTempDir("wf-src-");
    const homeDir = makeTempDir("wf-home-");
    writeSkill(sourceDir, "wf-design-review", "v1", ["references/checklist.md", "# check"]);
    writeSkill(sourceDir, "wf-unit-test-gen", "v1");

    const first = syncEnterpriseSkillsSync({ sourceDir, homeDir, env: {} });
    expect(first).not.toBeNull();
    expect(first!.skillCount).toBe(2);
    expect(first!.targets).toHaveLength(2);
    for (const target of first!.targets) {
      expect(target.copied).toEqual(["wf-design-review", "wf-unit-test-gen"]);
      expect(
        NodeFS.existsSync(
          NodePath.join(target.targetDir, "wf-design-review", "references/checklist.md"),
        ),
      ).toBe(true);
    }

    const second = syncEnterpriseSkillsSync({ sourceDir, homeDir, env: {} });
    for (const target of second!.targets) {
      expect(target.copied).toEqual([]);
      expect(target.unchanged).toEqual(["wf-design-review", "wf-unit-test-gen"]);
    }
  });

  it("updates modified skills, removes deleted managed skills, and never touches user skills", () => {
    const sourceDir = makeTempDir("wf-src-");
    const homeDir = makeTempDir("wf-home-");
    writeSkill(sourceDir, "wf-alpha", "v1");
    writeSkill(sourceDir, "wf-beta", "v1");

    const targets = resolveDefaultSkillTargetDirs({}, homeDir);
    // Pre-create a user-owned skill (non-wf) and an unmanaged wf-* skill (no manifest).
    for (const targetDir of targets) {
      writeSkill(targetDir, "my-custom-skill", "user owned");
      writeSkill(targetDir, "wf-user-custom", "user owned wf");
    }

    syncEnterpriseSkillsSync({ sourceDir, homeDir, env: {} });

    // Update wf-alpha and delete wf-beta from source.
    writeSkill(sourceDir, "wf-alpha", "v2 updated");
    NodeFS.rmSync(NodePath.join(sourceDir, "wf-beta"), { recursive: true, force: true });

    const resync = syncEnterpriseSkillsSync({ sourceDir, homeDir, env: {} });
    for (const target of resync!.targets) {
      expect(target.copied).toEqual(["wf-alpha"]);
      expect(target.removed).toEqual(["wf-beta"]);
      expect(NodeFS.existsSync(NodePath.join(target.targetDir, "wf-beta"))).toBe(false);
      expect(
        NodeFS.existsSync(NodePath.join(target.targetDir, "my-custom-skill", "SKILL.md")),
      ).toBe(true);
      expect(NodeFS.existsSync(NodePath.join(target.targetDir, "wf-user-custom", "SKILL.md"))).toBe(
        true,
      );
      expect(
        NodeFS.readFileSync(NodePath.join(target.targetDir, "wf-alpha", "SKILL.md"), "utf8"),
      ).toContain("v2 updated");
    }
  });

  it("respects CLAUDE_CONFIG_DIR and works with symlinked home paths", () => {
    const sourceDir = makeTempDir("wf-src-");
    const realHome = makeTempDir("wf-real-home-");
    const linkParent = makeTempDir("wf-link-parent-");
    const symlinkHome = NodePath.join(linkParent, "home-link");
    NodeFS.symlinkSync(realHome, symlinkHome);

    const customClaudeDir = NodePath.join(realHome, "custom-claude");
    writeSkill(sourceDir, "wf-design-review", "v1");

    const summary = syncEnterpriseSkillsSync({
      sourceDir,
      homeDir: symlinkHome,
      env: { CLAUDE_CONFIG_DIR: customClaudeDir },
    });
    expect(summary!.targets.map((t) => t.targetDir)).toEqual([
      NodePath.join(customClaudeDir, "skills"),
      NodePath.join(symlinkHome, ".agents", "skills"),
    ]);
    expect(
      NodeFS.existsSync(NodePath.join(customClaudeDir, "skills", "wf-design-review", "SKILL.md")),
    ).toBe(true);
    expect(
      NodeFS.existsSync(
        NodePath.join(realHome, ".agents", "skills", "wf-design-review", "SKILL.md"),
      ),
    ).toBe(true);
  });

  it("syncs real enterprise-skills directory including nested references to both engines idempotently", () => {
    const repoSkillsDir = NodePath.resolve(import.meta.dirname, "../../../../enterprise-skills");
    const homeDir = makeTempDir("wf-real-sync-home-");

    const expectedSkills = [
      "wf-api-call-chain",
      "wf-code-change-analysis",
      "wf-defect-root-cause",
      "wf-design-review",
      "wf-requirement-impl",
      "wf-system-logic-analysis",
      "wf-test-result-verify",
      "wf-unit-test-gen",
    ];
    const expectedExtraRefs: ReadonlyArray<readonly [string, string]> = [
      ["wf-design-review", "references/checklist.md"],
      ["wf-defect-root-cause", "references/debugging-playbook.md"],
      ["wf-unit-test-gen", "references/testing-guidelines.md"],
      ["wf-test-result-verify", "references/anti-patterns.md"],
    ];

    const first = syncEnterpriseSkillsSync({ sourceDir: repoSkillsDir, homeDir, env: {} });
    expect(first).not.toBeNull();
    expect(first!.skillCount).toBe(8);
    expect(first!.targets).toHaveLength(2);

    for (const target of first!.targets) {
      expect(target.copied).toEqual(expectedSkills);
      for (const skill of expectedSkills) {
        expect(
          NodeFS.existsSync(NodePath.join(target.targetDir, skill, "SKILL.md")),
          `${skill}/SKILL.md`,
        ).toBe(true);
        expect(
          NodeFS.existsSync(
            NodePath.join(target.targetDir, skill, "references", "report-template.md"),
          ),
          `${skill}/references/report-template.md`,
        ).toBe(true);
      }
      for (const [skill, relRef] of expectedExtraRefs) {
        expect(
          NodeFS.existsSync(NodePath.join(target.targetDir, skill, relRef)),
          `${skill}/${relRef}`,
        ).toBe(true);
      }
    }

    const second = syncEnterpriseSkillsSync({ sourceDir: repoSkillsDir, homeDir, env: {} });
    for (const target of second!.targets) {
      expect(target.copied).toEqual([]);
      expect(target.unchanged).toEqual(expectedSkills);
    }
  });
});
