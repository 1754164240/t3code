// @effect-diagnostics nodeBuiltinImport:off - Synchronous startup skill copy uses Node FS/Path directly.
import * as NodeCrypto from "node:crypto";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";

const WF_PREFIX = "wf-";
const MANIFEST_FILENAME = ".wf-manifest.json";
const MANIFEST_VERSION = 1;

export interface SkillSyncManifest {
  readonly version: number;
  readonly skillName: string;
  readonly contentHash: string;
  readonly syncedAt: string;
}

export interface SkillSyncTargetReport {
  readonly targetDir: string;
  readonly copied: ReadonlyArray<string>;
  readonly unchanged: ReadonlyArray<string>;
  readonly removed: ReadonlyArray<string>;
  readonly skippedUnmanaged: ReadonlyArray<string>;
}

export interface SkillSyncSummary {
  readonly sourceDir: string;
  readonly skillCount: number;
  readonly targets: ReadonlyArray<SkillSyncTargetReport>;
}

export interface SkillSyncOptions {
  readonly sourceDir?: string;
  readonly targetDirs?: ReadonlyArray<string>;
  readonly env?: NodeJS.ProcessEnv;
  readonly homeDir?: string;
}

function hashDirectoryContents(dir: string): string {
  const hash = NodeCrypto.createHash("sha256");

  const walk = (currentDir: string, relativeBase: string) => {
    const entries = NodeFS.readdirSync(currentDir, { withFileTypes: true })
      .filter((entry) => entry.name !== MANIFEST_FILENAME && !entry.name.startsWith("."))
      .sort((a, b) => a.name.localeCompare(b.name));

    for (const entry of entries) {
      const fullPath = NodePath.join(currentDir, entry.name);
      const relPath = relativeBase ? `${relativeBase}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        hash.update(`dir:${relPath}\n`);
        walk(fullPath, relPath);
      } else if (entry.isFile()) {
        hash.update(`file:${relPath}\n`);
        hash.update(NodeFS.readFileSync(fullPath));
        hash.update("\n");
      }
    }
  };

  walk(dir, "");
  return hash.digest("hex");
}

function copyDirectoryRecursive(src: string, dest: string): void {
  NodeFS.mkdirSync(dest, { recursive: true });
  const entries = NodeFS.readdirSync(src, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.name.startsWith(".")) continue;
    const srcPath = NodePath.join(src, entry.name);
    const destPath = NodePath.join(dest, entry.name);
    if (entry.isDirectory()) {
      copyDirectoryRecursive(srcPath, destPath);
    } else if (entry.isFile()) {
      NodeFS.copyFileSync(srcPath, destPath);
    }
  }
}

function readManifest(skillDir: string): SkillSyncManifest | null {
  const manifestPath = NodePath.join(skillDir, MANIFEST_FILENAME);
  if (!NodeFS.existsSync(manifestPath)) return null;
  try {
    const raw = JSON.parse(NodeFS.readFileSync(manifestPath, "utf8")) as Partial<SkillSyncManifest>;
    if (
      raw.version === MANIFEST_VERSION &&
      typeof raw.skillName === "string" &&
      typeof raw.contentHash === "string"
    ) {
      return {
        version: raw.version,
        skillName: raw.skillName,
        contentHash: raw.contentHash,
        syncedAt: typeof raw.syncedAt === "string" ? raw.syncedAt : "",
      };
    }
  } catch {
    return null;
  }
  return null;
}

function resolveDefaultSkillsSourceDir(env: NodeJS.ProcessEnv = process.env): string | null {
  const configured = env.WF_SKILLS_SOURCE_DIR?.trim();
  if (configured) {
    const resolved = NodePath.resolve(configured);
    return NodeFS.existsSync(resolved) ? resolved : null;
  }

  const candidates = [
    NodePath.resolve(import.meta.dirname, "../../../../enterprise-skills"),
    NodePath.resolve(process.cwd(), "enterprise-skills"),
  ];
  for (const candidate of candidates) {
    if (NodeFS.existsSync(candidate)) {
      return candidate;
    }
  }
  return null;
}

export function resolveDefaultSkillTargetDirs(
  env: NodeJS.ProcessEnv = process.env,
  homeDir: string = NodeOS.homedir(),
): ReadonlyArray<string> {
  const claudeConfigDir = env.CLAUDE_CONFIG_DIR?.trim()
    ? NodePath.resolve(env.CLAUDE_CONFIG_DIR.trim())
    : NodePath.join(homeDir, ".claude");
  const claudeSkillsDir = NodePath.join(claudeConfigDir, "skills");
  const codexSkillsDir = NodePath.join(homeDir, ".agents", "skills");

  const unique = new Set<string>([claudeSkillsDir, codexSkillsDir]);
  return [...unique];
}

/** Syncs managed `wf-*` skills into engine discovery dirs without touching user-owned skills. */
export function syncEnterpriseSkillsSync(options: SkillSyncOptions = {}): SkillSyncSummary | null {
  const env = options.env ?? process.env;
  const homeDir = options.homeDir ?? NodeOS.homedir();
  const sourceDir = options.sourceDir ?? resolveDefaultSkillsSourceDir(env);
  if (!sourceDir || !NodeFS.existsSync(sourceDir)) {
    return null;
  }

  const targetDirs = options.targetDirs ?? resolveDefaultSkillTargetDirs(env, homeDir);

  const sourceSkills = NodeFS.readdirSync(sourceDir, { withFileTypes: true })
    .filter(
      (entry) =>
        entry.isDirectory() &&
        entry.name.startsWith(WF_PREFIX) &&
        NodeFS.existsSync(NodePath.join(sourceDir, entry.name, "SKILL.md")),
    )
    .map((entry) => {
      const skillPath = NodePath.join(sourceDir, entry.name);
      return {
        name: entry.name,
        sourcePath: skillPath,
        contentHash: hashDirectoryContents(skillPath),
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));

  const sourceNames = new Set(sourceSkills.map((skill) => skill.name));
  const targets: SkillSyncTargetReport[] = [];

  for (const targetDir of targetDirs) {
    NodeFS.mkdirSync(targetDir, { recursive: true });
    const copied: string[] = [];
    const unchanged: string[] = [];
    const removed: string[] = [];
    const skippedUnmanaged: string[] = [];

    for (const skill of sourceSkills) {
      const destDir = NodePath.join(targetDir, skill.name);
      if (NodeFS.existsSync(destDir)) {
        const existingManifest = readManifest(destDir);
        if (!existingManifest) {
          skippedUnmanaged.push(skill.name);
          continue;
        }
        if (existingManifest.contentHash === skill.contentHash) {
          unchanged.push(skill.name);
          continue;
        }
        NodeFS.rmSync(destDir, { recursive: true, force: true });
      }

      copyDirectoryRecursive(skill.sourcePath, destDir);
      const manifest: SkillSyncManifest = {
        version: MANIFEST_VERSION,
        skillName: skill.name,
        contentHash: skill.contentHash,
        syncedAt: DateTime.formatIso(DateTime.nowUnsafe()),
      };
      NodeFS.writeFileSync(
        NodePath.join(destDir, MANIFEST_FILENAME),
        `${JSON.stringify(manifest, null, 2)}\n`,
        "utf8",
      );
      copied.push(skill.name);
    }

    for (const entry of NodeFS.readdirSync(targetDir, { withFileTypes: true })) {
      if (!entry.isDirectory() || !entry.name.startsWith(WF_PREFIX)) continue;
      if (sourceNames.has(entry.name)) continue;
      const candidateDir = NodePath.join(targetDir, entry.name);
      if (!readManifest(candidateDir)) continue;
      NodeFS.rmSync(candidateDir, { recursive: true, force: true });
      removed.push(entry.name);
    }

    targets.push({ targetDir, copied, unchanged, removed, skippedUnmanaged });
  }

  return {
    sourceDir,
    skillCount: sourceSkills.length,
    targets,
  };
}

export const syncEnterpriseSkills = (options: SkillSyncOptions = {}) =>
  Effect.try({
    try: () => syncEnterpriseSkillsSync(options),
    catch: (error) => String(error),
  }).pipe(
    Effect.tap((summary) =>
      summary
        ? Effect.logInfo("Whitefield enterprise skills synced", {
            sourceDir: summary.sourceDir,
            skillCount: summary.skillCount,
            targets: summary.targets.map((target) => ({
              targetDir: target.targetDir,
              copied: target.copied.length,
              unchanged: target.unchanged.length,
              removed: target.removed.length,
            })),
          })
        : Effect.logDebug("Whitefield enterprise skills directory not found; skipping sync"),
    ),
    Effect.catch((error) =>
      Effect.logWarning("Whitefield enterprise skills sync failed", {
        error: String(error),
      }).pipe(Effect.as(null)),
    ),
  );
