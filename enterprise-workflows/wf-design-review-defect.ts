// Whitefield durable workflow: design review -> archive report -> human-approved defect write-back.
// Runs in T3 Code's workflow runtime where T3, Effect, Schema, and Option are injected globals.
// @ts-nocheck
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";

const { workflow, agent, step, ask, title, tags } = T3;

const DesignReviewPayload = Schema.Struct({
  project: Schema.String,
  doc: Schema.String,
  reqId: Schema.optional(Schema.String),
  notes: Schema.optional(Schema.String),
  reportsDir: Schema.optional(Schema.String),
});

const DesignReviewResult = Schema.Struct({
  verdict: Schema.Literals(["pass", "conditional", "fail"]),
  summary: Schema.String,
  p0Count: Schema.Number,
  p1Count: Schema.Number,
  p2Count: Schema.Number,
  markdownReport: Schema.String,
});

export default workflow(
  "wf-design-review-defect",
  {
    version: 1,
    payload: DesignReviewPayload,
    asks: { defectWriteback: "缺陷系统回写审批" },
  },
  Effect.fn(function* (payload, run) {
    yield* title(`设计评审: ${payload.doc}`);
    yield* tags(["whitefield", "design-review"]);

    const reqHint = payload.reqId ? `\n关联需求号：${payload.reqId}` : "";
    const notesHint = payload.notes ? `\n重点关注事项：${payload.notes}` : "";

    const review = yield* agent("design-review", {
      project: payload.project,
      runtimeMode: "approval-required",
      title: `详细设计评审 · ${payload.doc}`,
      brief: `$wf-design-review\n设计文档：${payload.doc}${reqHint}${notesHint}\n请输出完整结构化 Markdown 评审报告并返回结构化摘要字段。`,
      returns: DesignReviewResult,
      timeout: "45 minutes",
    });

    const reportPath = yield* step(
      "archive-report",
      { returns: Schema.String },
      Effect.sync(() => {
        const reportsDir =
          payload.reportsDir ||
          NodePath.join(NodeOS.homedir(), ".t3", "userdata", "whitefield", "reports");
        NodeFS.mkdirSync(reportsDir, { recursive: true });
        const safeId = `wf_run_${String(run.id).replace(/[^a-zA-Z0-9_-]/g, "_")}`;
        const mdPath = NodePath.join(reportsDir, `${safeId}.md`);
        const jsonPath = NodePath.join(reportsDir, `${safeId}.json`);
        NodeFS.writeFileSync(mdPath, review.value.markdownReport, "utf8");
        NodeFS.writeFileSync(
          jsonPath,
          `${JSON.stringify(
            {
              id: safeId,
              threadId: null,
              sceneId: "design-review",
              title: `详细设计评审 · ${payload.doc}`,
              verdict: review.value.verdict,
              summary: review.value.summary,
              counts: {
                p0: review.value.p0Count,
                p1: review.value.p1Count,
                p2: review.value.p2Count,
              },
              createdAt: new Date(Date.now()).toISOString(),
              markdown: review.value.markdownReport,
              findings: [],
            },
            null,
            2,
          )}\n`,
          "utf8",
        );
        return mdPath;
      }),
    );

    const highSeverityCount = review.value.p0Count + review.value.p1Count;
    if (highSeverityCount === 0) {
      return {
        verdict: review.value.verdict,
        reportPath,
        defectsCreated: false,
      };
    }

    const decision = yield* ask("approve-defect-writeback", {
      kind: "defectWriteback",
      title: `评审发现 ${review.value.p0Count} 个 P0 和 ${review.value.p1Count} 个 P1 问题，是否回写至企业缺陷系统（wf-defect MCP）？`,
      choices: [
        { value: "writeback", description: "授权调用 wf-defect MCP 创建缺陷单" },
        { value: "report-only", description: "仅保留评审报告，不创建缺陷单" },
      ],
      data: {
        doc: payload.doc,
        verdict: review.value.verdict,
        summary: review.value.summary,
        p0Count: review.value.p0Count,
        p1Count: review.value.p1Count,
        reportPath,
      },
      timeout: "3 days",
    });

    if (Option.isNone(decision) || decision.value.choice !== "writeback") {
      return {
        verdict: review.value.verdict,
        reportPath,
        defectsCreated: false,
      };
    }

    const writeback = yield* agent("writeback-defects", {
      thread: review.thread,
      brief:
        "用户已明确审批将本次详细设计评审中的 P0 和 P1 问题回写至企业缺陷系统。请使用 wf-defect MCP 逐条创建缺陷单，并在完成后列出新建缺陷单编号清单。",
      timeout: "20 minutes",
    });

    return {
      verdict: review.value.verdict,
      reportPath,
      defectsCreated: true,
      writebackSummary: writeback.value,
    };
  }),
);
