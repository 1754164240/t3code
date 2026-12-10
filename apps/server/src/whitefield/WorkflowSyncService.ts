// @effect-diagnostics nodeBuiltinImport:off - Synchronous startup workflow sync uses Node FS/Path directly.
import * as NodeCrypto from "node:crypto";
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";

const WF_WORKFLOW_PREFIX = "wf-";
const MANIFEST_FILENAME = ".wf-workflows-manifest.json";
const MANIFEST_VERSION = 1;

interface WorkflowSyncManifest {
  readonly version: number;
  readonly files: Readonly<Record<string, string>>;
  readonly syncedAt: string;
}

export interface WorkflowSyncReport {
  readonly sourceDir: string;
  readonly targetDir: string;
  readonly copied: ReadonlyArray<string>;
  readonly unchanged: ReadonlyArray<string>;
  readonly removed: ReadonlyArray<string>;
  readonly skippedUnmanaged: ReadonlyArray<string>;
}

export interface WorkflowSyncOptions {
  readonly sourceDir?: string;
  readonly targetDir: string;
  readonly env?: NodeJS.ProcessEnv;
}

function hashFileContents(filePath: string): string {
  return NodeCrypto.createHash("sha256").update(NodeFS.readFileSync(filePath)).digest("hex");
}

function resolveDefaultWorkflowsSourceDir(env: NodeJS.ProcessEnv = process.env): string | null {
  const configured = env.WF_WORKFLOWS_SOURCE_DIR?.trim();
  if (configured) {
    const resolved = NodePath.resolve(configured);
    return NodeFS.existsSync(resolved) ? resolved : null;
  }

  const candidates = [
    NodePath.resolve(import.meta.dirname, "../../../../enterprise-workflows"),
    NodePath.resolve(process.cwd(), "enterprise-workflows"),
  ];
  for (const candidate of candidates) {
    if (NodeFS.existsSync(candidate)) return candidate;
  }
  return null;
}

function readManifest(targetDir: string): WorkflowSyncManifest | null {
  const manifestPath = NodePath.join(targetDir, MANIFEST_FILENAME);
  if (!NodeFS.existsSync(manifestPath)) return null;
  try {
    const parsed = JSON.parse(
      NodeFS.readFileSync(manifestPath, "utf8"),
    ) as Partial<WorkflowSyncManifest>;
    if (
      parsed.version === MANIFEST_VERSION &&
      typeof parsed.files === "object" &&
      parsed.files !== null
    ) {
      return {
        version: parsed.version,
        files: parsed.files,
        syncedAt: typeof parsed.syncedAt === "string" ? parsed.syncedAt : "",
      };
    }
  } catch {
    return null;
  }
  return null;
}

/** Syncs managed `wf-*.ts` enterprise workflows into the server's workflowsDir without touching user files. */
export function syncEnterpriseWorkflowsSync(
  options: WorkflowSyncOptions,
): WorkflowSyncReport | null {
  const env = options.env ?? process.env;
  const sourceDir = options.sourceDir ?? resolveDefaultWorkflowsSourceDir(env);
  if (!sourceDir || !NodeFS.existsSync(sourceDir)) {
    return null;
  }

  const targetDir = options.targetDir;
  NodeFS.mkdirSync(targetDir, { recursive: true });

  const previousManifest = readManifest(targetDir);
  const previousFiles = previousManifest?.files ?? {};

  const sourceFiles = NodeFS.readdirSync(sourceDir, { withFileTypes: true })
    .filter(
      (entry) =>
        entry.isFile() && entry.name.startsWith(WF_WORKFLOW_PREFIX) && entry.name.endsWith(".ts"),
    )
    .map((entry) => ({
      name: entry.name,
      sourcePath: NodePath.join(sourceDir, entry.name),
      hash: hashFileContents(NodePath.join(sourceDir, entry.name)),
    }))
    .sort((a, b) => a.name.localeCompare(b.name));

  const sourceNames = new Set(sourceFiles.map((file) => file.name));
  const nextManagedFiles: Record<string, string> = {};
  const copied: string[] = [];
  const unchanged: string[] = [];
  const removed: string[] = [];
  const skippedUnmanaged: string[] = [];

  for (const file of sourceFiles) {
    const destPath = NodePath.join(targetDir, file.name);
    const managedBefore = Object.prototype.hasOwnProperty.call(previousFiles, file.name);

    if (NodeFS.existsSync(destPath)) {
      if (!managedBefore) {
        skippedUnmanaged.push(file.name);
        continue;
      }
      if (previousFiles[file.name] === file.hash) {
        unchanged.push(file.name);
        nextManagedFiles[file.name] = file.hash;
        continue;
      }
    }

    NodeFS.copyFileSync(file.sourcePath, destPath);
    nextManagedFiles[file.name] = file.hash;
    copied.push(file.name);
  }

  for (const oldName of Object.keys(previousFiles)) {
    if (sourceNames.has(oldName)) continue;
    const oldPath = NodePath.join(targetDir, oldName);
    if (NodeFS.existsSync(oldPath)) {
      NodeFS.rmSync(oldPath, { force: true });
      removed.push(oldName);
    }
  }

  const manifest: WorkflowSyncManifest = {
    version: MANIFEST_VERSION,
    files: nextManagedFiles,
    syncedAt: DateTime.formatIso(DateTime.nowUnsafe()),
  };
  NodeFS.writeFileSync(
    NodePath.join(targetDir, MANIFEST_FILENAME),
    `${JSON.stringify(manifest, null, 2)}\n`,
    "utf8",
  );

  return {
    sourceDir,
    targetDir,
    copied,
    unchanged,
    removed,
    skippedUnmanaged,
  };
}

export const syncEnterpriseWorkflows = (options: WorkflowSyncOptions) =>
  Effect.try({
    try: () => syncEnterpriseWorkflowsSync(options),
    catch: (error) => String(error),
  }).pipe(
    Effect.tap((report) =>
      report
        ? Effect.logInfo("Whitefield enterprise workflows synced", {
            sourceDir: report.sourceDir,
            targetDir: report.targetDir,
            copied: report.copied.length,
            unchanged: report.unchanged.length,
            removed: report.removed.length,
          })
        : Effect.logDebug("Whitefield enterprise workflows directory not found; skipping sync"),
    ),
    Effect.catch((error) =>
      Effect.logWarning("Whitefield enterprise workflows sync failed", {
        error: String(error),
      }).pipe(Effect.as(null)),
    ),
  );
