import type { WhitefieldSceneId } from "./scenes";

export type WhitefieldReportVerdict = "pass" | "conditional" | "fail" | "unknown";

export interface WhitefieldReportFinding {
  readonly id: string;
  readonly severity: "P0" | "P1" | "P2";
  readonly dimension: string;
  readonly description: string;
  readonly suggestion: string;
}

export type WhitefieldReportSource = "manual" | "thread" | "auto";

export interface WhitefieldReportSummary {
  readonly id: string;
  readonly environmentId?: string | null;
  readonly threadId: string | null;
  readonly sceneId: WhitefieldSceneId;
  readonly title: string;
  readonly verdict: WhitefieldReportVerdict;
  readonly summary: string;
  readonly counts: {
    readonly p0: number;
    readonly p1: number;
    readonly p2: number;
  };
  readonly sha256?: string;
  readonly source?: WhitefieldReportSource;
  readonly createdAt: string;
}

export interface WhitefieldReportRecord extends WhitefieldReportSummary {
  readonly markdown: string;
  readonly findings: ReadonlyArray<WhitefieldReportFinding>;
}

const REPORTS_ENDPOINT = "/api/whitefield/reports";

export function getReportMarkdownExportUrl(reportId: string): string {
  return `${REPORTS_ENDPOINT}/${encodeURIComponent(reportId)}?format=markdown`;
}

export function formatReportVerdictLabel(verdict: WhitefieldReportVerdict): string {
  switch (verdict) {
    case "pass":
      return "通过";
    case "conditional":
      return "有条件通过";
    case "fail":
      return "不通过";
    default:
      return "待判定";
  }
}

export function buildDefectWritebackPrompt(report: WhitefieldReportRecord): string {
  const highFindings = report.findings.filter(
    (finding) => finding.severity === "P0" || finding.severity === "P1",
  );
  const lines = [
    `请根据已归档评审报告「${report.title}」（ID: ${report.id}）整理高优先级问题清单，在获得我确认后调用 wf-defect MCP 创建缺陷单：`,
    "",
  ];
  if (highFindings.length > 0) {
    for (const item of highFindings) {
      lines.push(
        `- [${item.severity}] ${item.id} (${item.dimension})：${item.description}；建议：${item.suggestion}`,
      );
    }
  } else {
    lines.push(report.summary || "请从报告正文提取 P0/P1 问题并列出拟创建的缺陷单字段供我审批。");
  }
  lines.push("", "注意：请先展示每条拟建缺陷的标题、级别与描述，等待我明确回复确认后再执行写入。");
  return lines.join("\n");
}

export async function listWhitefieldReports(
  filter?:
    | WhitefieldSceneId
    | {
        readonly environmentId?: string | null;
        readonly sceneId?: WhitefieldSceneId;
        readonly threadId?: string | null;
      },
): Promise<ReadonlyArray<WhitefieldReportSummary>> {
  const params = new URLSearchParams();
  if (typeof filter === "string") {
    params.set("sceneId", filter);
  } else if (filter) {
    if (filter.environmentId) params.set("environmentId", filter.environmentId);
    if (filter.sceneId) params.set("sceneId", filter.sceneId);
    if (filter.threadId) params.set("threadId", filter.threadId);
  }
  const query = params.toString() ? `?${params.toString()}` : "";
  const response = await fetch(`${REPORTS_ENDPOINT}${query}`, {
    method: "GET",
    credentials: "include",
  });
  if (!response.ok) return [];
  const data = (await response.json()) as { reports?: ReadonlyArray<WhitefieldReportSummary> };
  return data.reports ?? [];
}

export async function getWhitefieldReport(
  reportId: string,
): Promise<WhitefieldReportRecord | null> {
  const response = await fetch(`${REPORTS_ENDPOINT}/${encodeURIComponent(reportId)}`, {
    method: "GET",
    credentials: "include",
  });
  if (!response.ok) return null;
  const data = (await response.json()) as { report?: WhitefieldReportRecord };
  return data.report ?? null;
}

export async function saveWhitefieldReport(input: {
  readonly environmentId?: string | null;
  readonly threadId?: string | null;
  readonly sceneId: WhitefieldSceneId;
  readonly title?: string;
  readonly source?: WhitefieldReportSource;
  readonly markdown: string;
}): Promise<WhitefieldReportRecord | null> {
  const response = await fetch(REPORTS_ENDPOINT, {
    method: "POST",
    credentials: "include",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(input),
  });
  if (!response.ok) return null;
  const data = (await response.json()) as { report?: WhitefieldReportRecord };
  return data.report ?? null;
}

export async function deleteWhitefieldReport(reportId: string): Promise<boolean> {
  const response = await fetch(`${REPORTS_ENDPOINT}/${encodeURIComponent(reportId)}`, {
    method: "DELETE",
    credentials: "include",
  });
  return response.ok;
}
