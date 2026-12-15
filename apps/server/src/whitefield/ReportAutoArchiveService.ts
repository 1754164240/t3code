import {
  saveWhitefieldReportSync,
  type WhitefieldReportRecord,
  type WhitefieldReportSceneId,
} from "./ReportArchiveService.ts";

export type AutoArchiveRejectionReason =
  | "run_not_completed"
  | "message_streaming"
  | "empty_markdown"
  | "missing_report_structure"
  | "missing_verdict";

export type AutoArchiveValidationResult =
  | {
      readonly eligible: true;
      readonly sceneId: WhitefieldReportSceneId;
    }
  | {
      readonly eligible: false;
      readonly reason: AutoArchiveRejectionReason;
    };

export interface AutoArchiveCandidateInput {
  readonly status: string;
  readonly streaming?: boolean;
  readonly markdown: string;
  readonly sceneHint?: WhitefieldReportSceneId;
}

export interface TryAutoArchiveRunReportInput extends AutoArchiveCandidateInput {
  readonly baseDir: string;
  readonly environmentId?: string | null;
  readonly threadId: string;
}

export type TryAutoArchiveRunReportResult =
  | {
      readonly archived: true;
      readonly report: WhitefieldReportRecord;
    }
  | {
      readonly archived: false;
      readonly reason: AutoArchiveRejectionReason;
    };

const TITLE_HEADING_PATTERN = /^#\s+\S+/m;
const SUMMARY_SECTION_PATTERN = /^##\s+(?:1\.\s*结论与摘要|核心结论)\s*$/m;
const META_SECTION_PATTERN = /^##\s+2\.\s*报告元信息\s*$/m;
const FINDINGS_SECTION_PATTERN = /^##\s+(?:4\.\s*问题与风险清单|问题与风险清单|问题清单)\s*$/m;
const ACTIONS_SECTION_PATTERN = /^##\s+5\.\s*后续行动建议\s*$/m;
const VERDICT_LINE_PATTERN = /^-\s*(?:结论|验证结论)[：:]\s*(.+)$/m;

function inferWhitefieldSceneId(
  markdown: string,
  sceneHint?: WhitefieldReportSceneId,
): WhitefieldReportSceneId {
  const metaSkillMatch = /\|\s*场景\s*Skill\s*\|\s*([^|\r\n]+)\|/i.exec(markdown);
  const skillText = (metaSkillMatch?.[1] ?? "").toLowerCase();
  const titleMatch = /^#\s+(.+)$/m.exec(markdown);
  const titleText = titleMatch?.[1] ?? "";

  if (skillText.includes("wf-design-review") || titleText.includes("详细设计评审")) {
    return "design-review";
  }
  if (
    skillText.includes("wf-unit-test-gen") ||
    skillText.includes("wf-test-result-verify") ||
    titleText.includes("单元测试") ||
    titleText.includes("测试结果验证")
  ) {
    return "unit-test";
  }
  if (
    skillText.includes("wf-code-change-analysis") ||
    skillText.includes("wf-system-logic-analysis") ||
    skillText.includes("wf-api-call-chain") ||
    skillText.includes("wf-defect-root-cause") ||
    skillText.includes("wf-requirement-impl") ||
    titleText.includes("代码变更分析") ||
    titleText.includes("系统逻辑分析") ||
    titleText.includes("接口调用链") ||
    titleText.includes("缺陷根因") ||
    titleText.includes("需求实现")
  ) {
    return "code-analysis";
  }
  return sceneHint ?? "code-analysis";
}

function hasRecognizedVerdictText(raw: string): boolean {
  const normalized = raw.trim().replace(/^[*`\s]+|[*`\s]+$/g, "");
  if (!normalized) return false;
  return (
    normalized.includes("通过") ||
    normalized.includes("失败") ||
    normalized.includes("阻断") ||
    normalized.includes("风险") ||
    normalized.includes("有条件") ||
    normalized.includes("需补测")
  );
}

/**
 * 仅允许「已完成 + 非流式 + 符合白域五段式固定报告骨架 + 含明确结论」的输出自动归档。
 * 任何失败、取消、中断、回滚、运行中或普通对话输出均严格拒绝，避免生成虚假成功报告。
 */
export function validateAutoArchiveCandidate(
  input: AutoArchiveCandidateInput,
): AutoArchiveValidationResult {
  if (input.status !== "completed") {
    return { eligible: false, reason: "run_not_completed" };
  }
  if (input.streaming === true) {
    return { eligible: false, reason: "message_streaming" };
  }
  const markdown = input.markdown.trim();
  if (!markdown) {
    return { eligible: false, reason: "empty_markdown" };
  }

  const hasTitle = TITLE_HEADING_PATTERN.test(markdown);
  const hasSummarySection = SUMMARY_SECTION_PATTERN.test(markdown);
  const hasStructuredTail =
    (META_SECTION_PATTERN.test(markdown) &&
      FINDINGS_SECTION_PATTERN.test(markdown) &&
      ACTIONS_SECTION_PATTERN.test(markdown)) ||
    (FINDINGS_SECTION_PATTERN.test(markdown) && ACTIONS_SECTION_PATTERN.test(markdown));

  if (!hasTitle || !hasSummarySection || !hasStructuredTail) {
    return { eligible: false, reason: "missing_report_structure" };
  }

  const verdictMatch = VERDICT_LINE_PATTERN.exec(markdown);
  if (!verdictMatch?.[1] || !hasRecognizedVerdictText(verdictMatch[1])) {
    return { eligible: false, reason: "missing_verdict" };
  }

  return {
    eligible: true,
    sceneId: inferWhitefieldSceneId(markdown, input.sceneHint),
  };
}

function extractReportBody(markdown: string): string {
  const trimmed = markdown.trim();
  const headingMatch = /^#\s+\S+/m.exec(trimmed);
  if (!headingMatch || headingMatch.index === 0) {
    return trimmed;
  }
  const leading = trimmed.slice(0, headingMatch.index).trim();
  // 若一级标题前仅为简短开场白或分割线，剥离前导寒暄，保留干净的五段式报告正文。
  if (leading.length <= 400 && !/^##\s+/m.test(leading)) {
    return trimmed.slice(headingMatch.index).trim();
  }
  return trimmed;
}

export function tryAutoArchiveRunReport(
  input: TryAutoArchiveRunReportInput,
): TryAutoArchiveRunReportResult {
  const validation = validateAutoArchiveCandidate(input);
  if (!validation.eligible) {
    return { archived: false, reason: validation.reason };
  }

  const report = saveWhitefieldReportSync(input.baseDir, {
    environmentId: input.environmentId ?? null,
    threadId: input.threadId,
    sceneId: validation.sceneId,
    source: "auto",
    markdown: extractReportBody(input.markdown),
  });

  return { archived: true, report };
}
