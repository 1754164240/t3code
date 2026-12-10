// @effect-diagnostics nodeBuiltinImport:off - File-backed report archive under <stateDir>/whitefield/reports.
import * as NodeCrypto from "node:crypto";
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";
import * as DateTime from "effect/DateTime";

export type WhitefieldReportSceneId = "chat" | "design-review" | "code-analysis" | "unit-test";

export type WhitefieldReportVerdict = "pass" | "conditional" | "fail" | "unknown";

export type WhitefieldReportSource = "manual" | "thread" | "auto";

export interface WhitefieldReportFinding {
  readonly id: string;
  readonly severity: "P0" | "P1" | "P2";
  readonly dimension: string;
  readonly description: string;
  readonly suggestion: string;
}

export interface WhitefieldReportCounts {
  readonly p0: number;
  readonly p1: number;
  readonly p2: number;
}

export interface WhitefieldReportSummary {
  readonly id: string;
  readonly environmentId?: string | null;
  readonly threadId: string | null;
  readonly sceneId: WhitefieldReportSceneId;
  readonly title: string;
  readonly verdict: WhitefieldReportVerdict;
  readonly summary: string;
  readonly counts: WhitefieldReportCounts;
  readonly sha256?: string;
  readonly source?: WhitefieldReportSource;
  readonly createdAt: string;
}

export interface WhitefieldReportRecord extends WhitefieldReportSummary {
  readonly markdown: string;
  readonly findings: ReadonlyArray<WhitefieldReportFinding>;
}

export interface SaveWhitefieldReportInput {
  readonly id?: string;
  readonly environmentId?: string | null;
  readonly threadId?: string | null;
  readonly sceneId: WhitefieldReportSceneId;
  readonly title?: string;
  readonly source?: WhitefieldReportSource;
  readonly markdown: string;
}

const SAFE_REPORT_ID_PATTERN = /^[a-zA-Z0-9_-]{1,128}$/;
const HEADING_PATTERN = /^#\s+(.+)$/m;
const SUMMARY_LINE_PATTERN = /^-\s*摘要[：:]\s*(.+)$/m;
const VERDICT_LINE_PATTERN = /^-\s*(?:结论|验证结论)[：:]\s*(.+)$/;
const FINDINGS_SECTION_HEADING_PATTERN =
  /^##\s+(?:\d+\.\s*)?(?:问题与风险清单|问题清单)(?:\s|$|（|\()/;
const LEVEL2_HEADING_PATTERN = /^##\s+/;
const SEVERITY_TOKEN_GLOBAL_PATTERN = /\b(P[012])\b/g;
const NEGATED_RISK_PHRASE_PATTERN =
  /(?:无|未见|未发现|不存在|非|没有)\s*(?:任何)?(?:阻断项?|高风险项?|中风险项?|风险项?|失败用例|失败|不通过)/g;

const VERDICT_RANK: Readonly<Record<WhitefieldReportVerdict, number>> = {
  unknown: 0,
  pass: 1,
  conditional: 2,
  fail: 3,
};

function resolveWhitefieldReportsDir(baseDir: string): string {
  return NodePath.join(baseDir, "whitefield", "reports");
}

function assertSafeReportId(reportId: string): string {
  const trimmed = reportId.trim();
  if (!SAFE_REPORT_ID_PATTERN.test(trimmed)) {
    throw new Error(`Invalid report id: "${reportId}"`);
  }
  return trimmed;
}

function isFenceToggle(trimmedLine: string, activeFence: string | null): string | null {
  const match = /^(`{3,}|~{3,})/.exec(trimmedLine);
  if (!match?.[1]) return activeFence;
  const marker = match[1];
  if (activeFence === null) {
    return marker;
  }
  if (marker[0] === activeFence[0] && marker.length >= activeFence.length) {
    return null;
  }
  return activeFence;
}

function classifyNormalizedVerdict(text: string): WhitefieldReportVerdict {
  if (!text) return "unknown";
  if (
    text.includes("不通过") ||
    text.includes("未通过") ||
    text.includes("无法通过") ||
    text.includes("不可通过") ||
    text.includes("不予通过") ||
    text.includes("没有通过") ||
    text.includes("失败") ||
    text.includes("高风险") ||
    text.includes("阻断")
  ) {
    return "fail";
  }
  if (
    text.includes("有条件") ||
    text.includes("需补测") ||
    text.includes("部分通过") ||
    text.includes("中风险")
  ) {
    return "conditional";
  }
  if (text.includes("低风险") || text.includes("无风险") || text.includes("通过")) {
    return "pass";
  }
  if (text.includes("风险")) {
    return "conditional";
  }
  return "unknown";
}

function classifyVerdictText(raw: string): WhitefieldReportVerdict {
  const cleaned = raw.trim().replace(/^[*`\s]+|[*`\s]+$/g, "");
  if (!cleaned) return "unknown";

  const primary = cleaned.split(/[（(;；—]/)[0]?.trim() ?? "";
  if (primary) {
    const primaryVerdict = classifyNormalizedVerdict(primary);
    if (primaryVerdict !== "unknown") {
      return primaryVerdict;
    }
  }

  const sanitized = cleaned.replace(NEGATED_RISK_PHRASE_PATTERN, "");
  return classifyNormalizedVerdict(sanitized);
}

function parseVerdict(markdown: string): WhitefieldReportVerdict {
  let strictest: WhitefieldReportVerdict = "unknown";
  let activeFence: string | null = null;

  for (const rawLine of markdown.split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    const nextFence = isFenceToggle(trimmed, activeFence);
    if (nextFence !== activeFence) {
      activeFence = nextFence;
      continue;
    }
    if (activeFence !== null) continue;

    const match = VERDICT_LINE_PATTERN.exec(trimmed);
    if (!match?.[1]) continue;
    const candidate = classifyVerdictText(match[1]);
    if (VERDICT_RANK[candidate] > VERDICT_RANK[strictest]) {
      strictest = candidate;
    }
  }
  return strictest;
}

function extractFindingsSections(markdown: string): ReadonlyArray<string> {
  const lines = markdown.split(/\r?\n/);
  const sections: string[] = [];
  let collecting: string[] | null = null;
  let activeFence: string | null = null;

  for (const line of lines) {
    const trimmed = line.trim();
    const nextFence = isFenceToggle(trimmed, activeFence);
    if (nextFence !== activeFence) {
      activeFence = nextFence;
      if (collecting) collecting.push(line);
      continue;
    }
    if (activeFence === null && LEVEL2_HEADING_PATTERN.test(trimmed)) {
      if (collecting) {
        sections.push(collecting.join("\n"));
        collecting = null;
      }
      if (FINDINGS_SECTION_HEADING_PATTERN.test(trimmed)) {
        collecting = [];
      }
      continue;
    }
    if (collecting) {
      collecting.push(line);
    }
  }
  if (collecting) {
    sections.push(collecting.join("\n"));
  }
  return sections;
}

function isPlaceholderCell(cell: string): boolean {
  const trimmed = cell.trim();
  return /^<[^>]+>$/.test(trimmed);
}

function parseFindingsFromChunk(chunk: string, findings: WhitefieldReportFinding[]): void {
  const lines = chunk.split(/\r?\n/);
  let activeFence: string | null = null;

  for (const line of lines) {
    const trimmed = line.trim();
    const nextFence = isFenceToggle(trimmed, activeFence);
    if (nextFence !== activeFence) {
      activeFence = nextFence;
      continue;
    }
    if (activeFence !== null) continue;
    if (!trimmed.startsWith("|") || !trimmed.endsWith("|")) continue;
    const cells = trimmed
      .slice(1, -1)
      .split("|")
      .map((cell) => cell.trim());
    if (cells.length < 4) continue;
    if (cells.every((cell) => /^:?-{2,}:?$/.test(cell))) continue;

    const severityCell = cells.find((cell) => /\bP[012]\b/.test(cell));
    if (!severityCell) continue;
    const severityMatches = [...severityCell.matchAll(SEVERITY_TOKEN_GLOBAL_PATTERN)].map(
      (match) => match[1],
    );
    const uniqueSeverities = new Set(severityMatches);
    // Skip template placeholder cells listing multiple severities like "P0 / P1 / P2".
    if (uniqueSeverities.size !== 1) continue;
    const severity = severityMatches[0] as "P0" | "P1" | "P2";

    const severityIndex = cells.indexOf(severityCell);
    const id = (severityIndex > 0 ? cells[0] : "") || `F-${findings.length + 1}`;
    const dimension = cells[severityIndex + 1] ?? "通用";
    const description = cells[severityIndex + 2] ?? "";
    const suggestion = cells[severityIndex + 3] ?? "";

    if (
      isPlaceholderCell(dimension) &&
      isPlaceholderCell(description) &&
      isPlaceholderCell(suggestion)
    ) {
      continue;
    }

    findings.push({ id, severity, dimension, description, suggestion });
  }
}

function parseFindings(markdown: string): ReadonlyArray<WhitefieldReportFinding> {
  const findings: WhitefieldReportFinding[] = [];
  const sections = extractFindingsSections(markdown);
  const chunks = sections.length > 0 ? sections : [markdown];

  for (const chunk of chunks) {
    parseFindingsFromChunk(chunk, findings);
  }

  return findings;
}

function extractSummary(markdown: string): string {
  const explicit = SUMMARY_LINE_PATTERN.exec(markdown)?.[1]?.trim();
  if (explicit) return explicit.slice(0, 300);

  for (const rawLine of markdown.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#") || line.startsWith("|") || line.startsWith("```")) continue;
    return line.replace(/^[-*]\s*/, "").slice(0, 300);
  }
  return "";
}

export function parseStructuredReportMarkdown(markdown: string): {
  readonly title: string;
  readonly verdict: WhitefieldReportVerdict;
  readonly summary: string;
  readonly findings: ReadonlyArray<WhitefieldReportFinding>;
  readonly counts: WhitefieldReportCounts;
} {
  const title = HEADING_PATTERN.exec(markdown)?.[1]?.trim() || "白域分析报告";
  const verdict = parseVerdict(markdown);
  const findings = parseFindings(markdown);
  let p0 = 0;
  let p1 = 0;
  let p2 = 0;
  for (const finding of findings) {
    if (finding.severity === "P0") p0 += 1;
    else if (finding.severity === "P1") p1 += 1;
    else p2 += 1;
  }

  return {
    title,
    verdict,
    summary: extractSummary(markdown),
    findings,
    counts: { p0, p1, p2 },
  };
}

function computeMarkdownSha256(markdown: string): string {
  return NodeCrypto.createHash("sha256").update(markdown, "utf8").digest("hex");
}

function writeFileAtomicSync(targetPath: string, content: string): void {
  const tempPath = `${targetPath}.${process.pid}.${NodeCrypto.randomUUID().slice(0, 8)}.tmp`;
  try {
    NodeFS.writeFileSync(tempPath, content, "utf8");
    NodeFS.renameSync(tempPath, targetPath);
  } catch (error) {
    NodeFS.rmSync(tempPath, { force: true });
    throw error;
  }
}

function findDuplicateReportSync(
  reportsDir: string,
  environmentId: string | null,
  threadId: string | null,
  sha256: string,
): WhitefieldReportRecord | null {
  if (!threadId || !NodeFS.existsSync(reportsDir)) return null;
  for (const entry of NodeFS.readdirSync(reportsDir, { withFileTypes: true })) {
    if (!entry.isFile() || !entry.name.endsWith(".json")) continue;
    try {
      const existing = JSON.parse(
        NodeFS.readFileSync(NodePath.join(reportsDir, entry.name), "utf8"),
      ) as WhitefieldReportRecord;
      if (
        (existing.environmentId ?? null) === environmentId &&
        (existing.threadId ?? null) === threadId &&
        existing.sha256 === sha256
      ) {
        return existing;
      }
    } catch {
      // Ignore corrupted entries during deduplication scan.
    }
  }
  return null;
}

export function saveWhitefieldReportSync(
  baseDir: string,
  input: SaveWhitefieldReportInput,
): WhitefieldReportRecord {
  const reportsDir = resolveWhitefieldReportsDir(baseDir);
  const explicitId = input.id ? assertSafeReportId(input.id) : null;
  const environmentId = input.environmentId?.trim() || null;
  const threadId = input.threadId?.trim() || null;
  const sha256 = computeMarkdownSha256(input.markdown);

  if (!explicitId) {
    const duplicate = findDuplicateReportSync(reportsDir, environmentId, threadId, sha256);
    if (duplicate) {
      return duplicate;
    }
  }

  NodeFS.mkdirSync(reportsDir, { recursive: true });
  const id = explicitId ?? `wf_${NodeCrypto.randomUUID().replace(/-/g, "")}`;
  const parsed = parseStructuredReportMarkdown(input.markdown);
  const record: WhitefieldReportRecord = {
    id,
    environmentId,
    threadId,
    sceneId: input.sceneId,
    title: input.title?.trim() || parsed.title,
    verdict: parsed.verdict,
    summary: parsed.summary,
    counts: parsed.counts,
    sha256,
    source: input.source ?? "manual",
    createdAt: DateTime.formatIso(DateTime.nowUnsafe()),
    markdown: input.markdown,
    findings: parsed.findings,
  };

  writeFileAtomicSync(NodePath.join(reportsDir, `${id}.md`), input.markdown);
  writeFileAtomicSync(
    NodePath.join(reportsDir, `${id}.json`),
    `${JSON.stringify(record, null, 2)}\n`,
  );

  return record;
}

export function getWhitefieldReportSync(
  baseDir: string,
  reportId: string,
): WhitefieldReportRecord | null {
  const safeId = assertSafeReportId(reportId);
  const filePath = NodePath.join(resolveWhitefieldReportsDir(baseDir), `${safeId}.json`);
  if (!NodeFS.existsSync(filePath)) return null;
  try {
    return JSON.parse(NodeFS.readFileSync(filePath, "utf8")) as WhitefieldReportRecord;
  } catch {
    return null;
  }
}

export function listWhitefieldReportsSync(
  baseDir: string,
  filter?: {
    readonly environmentId?: string;
    readonly sceneId?: WhitefieldReportSceneId;
    readonly threadId?: string;
  },
): ReadonlyArray<WhitefieldReportSummary> {
  const reportsDir = resolveWhitefieldReportsDir(baseDir);
  if (!NodeFS.existsSync(reportsDir)) return [];

  const summaries: WhitefieldReportSummary[] = [];
  for (const entry of NodeFS.readdirSync(reportsDir, { withFileTypes: true })) {
    if (!entry.isFile() || !entry.name.endsWith(".json")) continue;
    try {
      const record = JSON.parse(
        NodeFS.readFileSync(NodePath.join(reportsDir, entry.name), "utf8"),
      ) as WhitefieldReportRecord;
      if (filter?.environmentId && (record.environmentId ?? null) !== filter.environmentId) {
        continue;
      }
      if (filter?.sceneId && record.sceneId !== filter.sceneId) continue;
      if (filter?.threadId && record.threadId !== filter.threadId) continue;
      const { markdown: _markdown, findings: _findings, ...summary } = record;
      summaries.push(summary);
    } catch {
      // Skip corrupted archive entries without failing the whole listing.
    }
  }

  return summaries.sort((a, b) =>
    String(b.createdAt ?? "").localeCompare(String(a.createdAt ?? "")),
  );
}

export function deleteWhitefieldReportSync(baseDir: string, reportId: string): boolean {
  const safeId = assertSafeReportId(reportId);
  const reportsDir = resolveWhitefieldReportsDir(baseDir);
  const jsonPath = NodePath.join(reportsDir, `${safeId}.json`);
  const mdPath = NodePath.join(reportsDir, `${safeId}.md`);
  if (!NodeFS.existsSync(jsonPath) && !NodeFS.existsSync(mdPath)) {
    return false;
  }
  NodeFS.rmSync(jsonPath, { force: true });
  NodeFS.rmSync(mdPath, { force: true });
  return true;
}
