// oxlint-disable effecttsgo/node-builtin-import -- Read-only Git commit listing for Whitefield home selectors.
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
  };
}
