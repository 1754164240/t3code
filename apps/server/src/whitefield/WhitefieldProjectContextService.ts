// oxlint-disable effecttsgo/node-builtin-import -- Read-only Git commit & project doc listing for Whitefield home selectors.
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";

export interface WhitefieldGitCommitItem {
  readonly hash: string;
  readonly shortHash: string;
  readonly subject: string;
  readonly date: string;
  readonly author: string;
}

export interface WhitefieldProjectContext {
  readonly cwd: string;
  readonly commits: ReadonlyArray<WhitefieldGitCommitItem>;
  readonly docs: ReadonlyArray<string>;
}

const DOC_EXTENSIONS = new Set([".md", ".markdown", ".txt", ".pdf", ".doc", ".docx"]);
const SKIP_DIRS = new Set([
  ".git",
  "node_modules",
  "target",
  "dist",
  "dist-release",
  "build",
  ".next",
  ".turbo",
  "coverage",
  ".idea",
  ".vscode",
]);

function isPreferredDocDir(dirName: string): boolean {
  const lower = dirName.toLowerCase();
  return (
    lower === "doc" ||
    lower === "docs" ||
    lower === "requirement" ||
    lower === "requirements" ||
    lower === "spec" ||
    lower === "specs" ||
    lower === "design" ||
    lower === "prd"
  );
}

export function listRecentGitCommitsSync(
  cwd: string,
  limit = 20,
): ReadonlyArray<WhitefieldGitCommitItem> {
  const boundedLimit = Math.max(1, Math.min(50, Math.floor(limit) || 20));
  try {
    const raw = NodeChildProcess.execFileSync(
      "git",
      [
        "-C",
        cwd,
        "log",
        `-n`,
        String(boundedLimit),
        "--date=short",
        "--format=%H%x1f%h%x1f%s%x1f%ad%x1f%an",
      ],
      {
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
        timeout: 4_000,
      },
    );
    const commits: Array<WhitefieldGitCommitItem> = [];
    for (const line of raw.split(/\r?\n/)) {
      if (!line.trim()) continue;
      const [hash, shortHash, subject, date, author] = line.split("\x1f");
      if (!hash || !shortHash) continue;
      commits.push({
        hash: hash.trim(),
        shortHash: shortHash.trim(),
        subject: (subject ?? "").trim(),
        date: (date ?? "").trim(),
        author: (author ?? "").trim(),
      });
    }
    return commits;
  } catch {
    return [];
  }
}

export function listProjectDocFilesSync(cwd: string, maxFiles = 40): ReadonlyArray<string> {
  const docs: Array<string> = [];
  const visit = (dir: string, depth: number, inPreferredDocTree: boolean): void => {
    if (docs.length >= maxFiles) return;
    let entries: ReadonlyArray<NodeFS.Dirent>;
    try {
      entries = NodeFS.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }

    const sorted = [...entries].sort((a, b) => {
      const aPreferred = a.isDirectory() && isPreferredDocDir(a.name) ? 0 : 1;
      const bPreferred = b.isDirectory() && isPreferredDocDir(b.name) ? 0 : 1;
      if (aPreferred !== bPreferred) return aPreferred - bPreferred;
      return a.name.localeCompare(b.name);
    });

    for (const entry of sorted) {
      if (docs.length >= maxFiles) return;
      if (entry.name.startsWith(".") && entry.name !== ".github") continue;
      if (entry.isDirectory()) {
        if (SKIP_DIRS.has(entry.name)) continue;
        const preferred = inPreferredDocTree || isPreferredDocDir(entry.name);
        const maxDepth = preferred ? 4 : 2;
        if (depth < maxDepth) {
          visit(NodePath.join(dir, entry.name), depth + 1, preferred);
        }
      } else if (entry.isFile()) {
        const ext = NodePath.extname(entry.name).toLowerCase();
        if (!DOC_EXTENSIONS.has(ext)) continue;
        const rel = NodePath.relative(cwd, NodePath.join(dir, entry.name)).replace(/\\/g, "/");
        if (rel) docs.push(rel);
      }
    }
  };

  visit(cwd, 0, false);
  return docs;
}

export function getWhitefieldProjectContextSync(
  cwd: string,
  limit = 20,
): WhitefieldProjectContext | null {
  const trimmed = cwd.trim();
  if (!trimmed || !NodePath.isAbsolute(trimmed)) return null;
  let resolved: string;
  try {
    resolved = NodeFS.realpathSync(trimmed);
    if (!NodeFS.statSync(resolved).isDirectory()) return null;
  } catch {
    return null;
  }
  return {
    cwd: resolved,
    commits: listRecentGitCommitsSync(resolved, limit),
    docs: listProjectDocFilesSync(resolved),
  };
}
