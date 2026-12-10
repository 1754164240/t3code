/* oxlint-disable t3code/no-untranslated-copy -- 白域 internal Chinese reports UI */
import {
  BugIcon,
  DownloadIcon,
  FileTextIcon,
  MessageSquareIcon,
  PlusIcon,
  Trash2Icon,
} from "lucide-react";
import { useEffect, useState } from "react";

import { Badge } from "../components/ui/badge";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { Textarea } from "../components/ui/textarea";
import {
  buildDefectWritebackPrompt,
  deleteWhitefieldReport,
  formatReportVerdictLabel,
  getReportMarkdownExportUrl,
  getWhitefieldReport,
  listWhitefieldReports,
  saveWhitefieldReport,
  type WhitefieldReportRecord,
  type WhitefieldReportSummary,
} from "./reportsApi";
import { getWhitefieldScene, WHITEFIELD_SCENES, type WhitefieldSceneId } from "./scenes";

const REPORTS_COPY = {
  heading: "结构化报告归档",
  archiveButton: "归档新报告",
  closeForm: "收起",
  empty:
    "暂无已归档报告。评审或单测 Workflow 完成后会自动归档，也可点击右上角手动导入 Markdown 报告。",
  titleLabel: "报告标题（可选，默认读取 Markdown 一级标题）",
  titlePlaceholder: "例如：订单对账详细设计评审报告",
  sceneLabel: "所属场景",
  markdownLabel: "报告 Markdown 正文",
  markdownPlaceholder:
    "粘贴 Agent 输出的结构化 Markdown 报告（支持自动解析结论与 P0/P1/P2 问题表）",
  saveButton: "保存归档",
  saving: "保存中…",
  exportMd: "导出 Markdown",
  openThread: "返回关联会话",
  writebackDefects: "审批回写缺陷",
  deleteReport: "删除",
  closeDetail: "收起详情",
  findingsHeading: "解析出的问题清单",
  colId: "编号",
  colSeverity: "级别",
  colDimension: "维度",
  colDescription: "问题描述",
  colSuggestion: "修改建议",
  emptyError: "请粘贴报告 Markdown 正文。",
  saveError: "归档保存失败，请确认当前会话已登录。",
} as const;

export function WhitefieldReportsSection({
  environmentId,
  onOpenThread,
  onStartDefectWriteback,
}: {
  readonly environmentId?: string | null;
  readonly onOpenThread?: (environmentId: string, threadId: string) => void;
  readonly onStartDefectWriteback: (prompt: string) => void;
}) {
  const [reports, setReports] = useState<ReadonlyArray<WhitefieldReportSummary>>([]);
  const [activeReport, setActiveReport] = useState<WhitefieldReportRecord | null>(null);
  const [showImportForm, setShowImportForm] = useState(false);
  const [importScene, setImportScene] = useState<WhitefieldSceneId>("design-review");
  const [importTitle, setImportTitle] = useState("");
  const [importMarkdown, setImportMarkdown] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- reloads environment-scoped archived reports on mount or environment switch
  useEffect(() => {
    let active = true;
    void listWhitefieldReports().then((items) => {
      if (!active) return;
      // Show reports scoped to the active environment plus legacy global/unscoped manual archives.
      const visible = environmentId
        ? items.filter((item) => !item.environmentId || item.environmentId === environmentId)
        : items;
      setReports(visible);
    });
    return () => {
      active = false;
    };
  }, [environmentId]);

  const handleOpenReport = async (reportId: string) => {
    if (activeReport?.id === reportId) {
      setActiveReport(null);
      return;
    }
    const loaded = await getWhitefieldReport(reportId);
    setActiveReport(loaded);
  };

  const handleSaveImport = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!importMarkdown.trim()) {
      setError(REPORTS_COPY.emptyError);
      return;
    }
    setSaving(true);
    setError(null);
    const saved = await saveWhitefieldReport({
      ...(environmentId ? { environmentId } : {}),
      sceneId: importScene,
      source: "manual",
      ...(importTitle.trim() ? { title: importTitle.trim() } : {}),
      markdown: importMarkdown,
    });
    setSaving(false);
    if (!saved) {
      setError(REPORTS_COPY.saveError);
      return;
    }
    setImportTitle("");
    setImportMarkdown("");
    setShowImportForm(false);
    setActiveReport(saved);
    const refreshed = await listWhitefieldReports();
    const visible = environmentId
      ? refreshed.filter((item) => !item.environmentId || item.environmentId === environmentId)
      : refreshed;
    setReports(visible);
  };

  const handleDeleteReport = async (reportId: string) => {
    const ok = await deleteWhitefieldReport(reportId);
    if (!ok) return;
    setReports((prev) => prev.filter((item) => item.id !== reportId));
    if (activeReport?.id === reportId) {
      setActiveReport(null);
    }
  };

  return (
    <section className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <FileTextIcon className="size-4 text-whitefield" aria-hidden />
          <h2 className="text-sm font-medium text-muted-foreground">{REPORTS_COPY.heading}</h2>
        </div>
        <Button
          size="xs"
          variant="outline"
          onClick={() => {
            setShowImportForm((prev) => !prev);
            setError(null);
          }}
        >
          <PlusIcon className="size-3.5" aria-hidden />
          {showImportForm ? REPORTS_COPY.closeForm : REPORTS_COPY.archiveButton}
        </Button>
      </div>

      {showImportForm ? (
        <form
          className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4"
          onSubmit={(event) => void handleSaveImport(event)}
        >
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-1">
              <label className="text-xs font-medium text-muted-foreground" htmlFor="wf-rep-scene">
                {REPORTS_COPY.sceneLabel}
              </label>
              <select
                id="wf-rep-scene"
                value={importScene}
                onChange={(event) => setImportScene(event.target.value as WhitefieldSceneId)}
                className="h-9 rounded-md border border-input bg-background px-3 text-sm text-foreground outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
              >
                {WHITEFIELD_SCENES.map((scene) => (
                  <option key={scene.id} value={scene.id}>
                    {scene.title}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex flex-col gap-1">
              <label className="text-xs font-medium text-muted-foreground" htmlFor="wf-rep-title">
                {REPORTS_COPY.titleLabel}
              </label>
              <Input
                id="wf-rep-title"
                placeholder={REPORTS_COPY.titlePlaceholder}
                value={importTitle}
                onChange={(event) => setImportTitle(event.target.value)}
              />
            </div>
          </div>
          <div className="flex flex-col gap-1">
            <label className="text-xs font-medium text-muted-foreground" htmlFor="wf-rep-md">
              {REPORTS_COPY.markdownLabel}
            </label>
            <Textarea
              id="wf-rep-md"
              rows={5}
              placeholder={REPORTS_COPY.markdownPlaceholder}
              value={importMarkdown}
              onChange={(event) => setImportMarkdown(event.target.value)}
            />
          </div>
          {error ? <p className="text-xs text-destructive">{error}</p> : null}
          <div className="flex justify-end">
            <Button size="sm" type="submit" disabled={saving}>
              {saving ? REPORTS_COPY.saving : REPORTS_COPY.saveButton}
            </Button>
          </div>
        </form>
      ) : null}

      {reports.length === 0 ? (
        <p className="rounded-lg border border-dashed border-border px-4 py-5 text-center text-xs text-muted-foreground">
          {REPORTS_COPY.empty}
        </p>
      ) : (
        <div className="divide-y divide-border rounded-xl border border-border bg-card">
          {reports.map((report) => {
            const scene = getWhitefieldScene(report.sceneId);
            return (
              <div key={report.id} className="flex flex-col gap-2 px-4 py-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => void handleOpenReport(report.id)}
                    className="flex min-w-0 flex-1 items-center gap-2 text-left hover:underline"
                  >
                    <span className="truncate text-sm font-medium">{report.title}</span>
                    <Badge variant="outline">{scene.title}</Badge>
                    <Badge variant="secondary">{formatReportVerdictLabel(report.verdict)}</Badge>
                  </button>
                  <div className="flex items-center gap-1.5">
                    {report.counts.p0 > 0 ? (
                      <Badge variant="destructive">{`P0 ${report.counts.p0}`}</Badge>
                    ) : null}
                    {report.counts.p1 > 0 ? (
                      <Badge variant="outline">{`P1 ${report.counts.p1}`}</Badge>
                    ) : null}
                    <Button
                      size="xs"
                      variant="ghost"
                      render={<a href={getReportMarkdownExportUrl(report.id)} download />}
                    >
                      <DownloadIcon className="size-3.5" aria-hidden />
                      {REPORTS_COPY.exportMd}
                    </Button>
                    <Button
                      size="xs"
                      variant="ghost"
                      onClick={() => void handleDeleteReport(report.id)}
                    >
                      <Trash2Icon className="size-3.5" aria-hidden />
                      {REPORTS_COPY.deleteReport}
                    </Button>
                  </div>
                </div>
                {report.summary ? (
                  <p className="text-xs text-muted-foreground">{report.summary}</p>
                ) : null}
              </div>
            );
          })}
        </div>
      )}

      {activeReport ? (
        <div className="flex flex-col gap-3 rounded-xl border border-whitefield/60 bg-card p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <h3 className="text-sm font-semibold">{activeReport.title}</h3>
              <Badge variant="secondary">{formatReportVerdictLabel(activeReport.verdict)}</Badge>
            </div>
            <div className="flex items-center gap-1.5">
              {activeReport.threadId &&
              onOpenThread &&
              (activeReport.environmentId ?? environmentId) ? (
                <Button
                  size="xs"
                  variant="outline"
                  onClick={() =>
                    onOpenThread(
                      (activeReport.environmentId ?? environmentId)!,
                      activeReport.threadId!,
                    )
                  }
                >
                  <MessageSquareIcon className="size-3.5" aria-hidden />
                  {REPORTS_COPY.openThread}
                </Button>
              ) : null}
              {activeReport.counts.p0 + activeReport.counts.p1 > 0 ? (
                <Button
                  size="xs"
                  variant="outline"
                  onClick={() => onStartDefectWriteback(buildDefectWritebackPrompt(activeReport))}
                >
                  <BugIcon className="size-3.5" aria-hidden />
                  {REPORTS_COPY.writebackDefects}
                </Button>
              ) : null}
              <Button
                size="xs"
                variant="outline"
                render={<a href={getReportMarkdownExportUrl(activeReport.id)} download />}
              >
                <DownloadIcon className="size-3.5" aria-hidden />
                {REPORTS_COPY.exportMd}
              </Button>
              <Button size="xs" variant="ghost" onClick={() => setActiveReport(null)}>
                {REPORTS_COPY.closeDetail}
              </Button>
            </div>
          </div>

          {activeReport.findings.length > 0 ? (
            <div className="flex flex-col gap-1.5">
              <p className="text-xs font-medium text-muted-foreground">
                {REPORTS_COPY.findingsHeading}
              </p>
              <div className="overflow-x-auto rounded-lg border border-border">
                <table className="w-full text-left text-xs">
                  <thead className="bg-muted/50 text-muted-foreground">
                    <tr>
                      <th className="px-2.5 py-1.5">{REPORTS_COPY.colId}</th>
                      <th className="px-2.5 py-1.5">{REPORTS_COPY.colSeverity}</th>
                      <th className="px-2.5 py-1.5">{REPORTS_COPY.colDimension}</th>
                      <th className="px-2.5 py-1.5">{REPORTS_COPY.colDescription}</th>
                      <th className="px-2.5 py-1.5">{REPORTS_COPY.colSuggestion}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {activeReport.findings.map((finding) => (
                      <tr key={`${finding.id}-${finding.description}`}>
                        <td className="px-2.5 py-1.5 font-mono">{finding.id}</td>
                        <td className="px-2.5 py-1.5 font-semibold">{finding.severity}</td>
                        <td className="px-2.5 py-1.5">{finding.dimension}</td>
                        <td className="px-2.5 py-1.5">{finding.description}</td>
                        <td className="px-2.5 py-1.5">{finding.suggestion}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : null}

          <pre className="max-h-72 overflow-auto rounded-lg bg-muted/40 p-3 text-xs whitespace-pre-wrap">
            {activeReport.markdown}
          </pre>
        </div>
      ) : null}
    </section>
  );
}
