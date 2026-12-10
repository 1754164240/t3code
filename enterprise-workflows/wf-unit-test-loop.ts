// Whitefield durable workflow: unit-test generation -> verification -> bounded retry -> human acceptance.
// Runs in T3 Code's workflow runtime where T3, Effect, Schema, and Option are injected globals.
// @ts-nocheck
const { workflow, agent, ask, stop, title, tags } = T3;

const UnitTestLoopPayload = Schema.Struct({
  project: Schema.String,
  target: Schema.String,
  framework: Schema.optional(Schema.String),
  baseRef: Schema.optional(Schema.String),
  maxRetries: Schema.optional(Schema.Number),
});

const VerifyResult = Schema.Struct({
  passed: Schema.Boolean,
  summary: Schema.String,
  failures: Schema.Array(Schema.String),
});

export default workflow(
  "wf-unit-test-loop",
  {
    version: 1,
    payload: UnitTestLoopPayload,
    asks: { acceptance: "单元测试验收" },
  },
  Effect.fn(function* (payload) {
    const maxRetries = Math.min(Math.max(payload.maxRetries ?? 2, 0), 5);
    yield* title(`单测闭环: ${payload.target}`);
    yield* tags(["whitefield", "unit-test"]);

    const frameworkHint = payload.framework ? `\n测试框架：${payload.framework}` : "";
    const genStep = yield* agent("generate-tests-0", {
      project: payload.project,
      workspace: {
        type: "worktree",
        ...(payload.baseRef ? { baseRef: payload.baseRef } : {}),
      },
      runtimeMode: "auto-accept-edits",
      title: `AI 单元测试 · ${payload.target}`,
      brief: `$wf-unit-test-gen\n目标文件：${payload.target}${frameworkHint}\n请编写单元测试并执行验证，确保全部新增用例运行通过。`,
      timeout: "45 minutes",
    });

    let verify = yield* agent("verify-tests-0", {
      thread: genStep.thread,
      returns: VerifyResult,
      brief: `$wf-test-result-verify\n请核验目标文件 ${payload.target} 的单元测试执行结果、断言质量和覆盖情况，按要求返回结构化验证结果。`,
      timeout: "30 minutes",
    });

    let attempt = 0;
    while (!verify.value.passed && attempt < maxRetries) {
      attempt += 1;
      const failureText = verify.value.failures.join("\n- ");
      yield* agent(`fix-tests-${attempt}`, {
        thread: genStep.thread,
        brief: `$wf-unit-test-gen\n上一轮验证未通过：${verify.value.summary}\n问题列表：\n- ${failureText}\n请修复测试或补齐遗漏断言并重新执行测试。`,
        timeout: "45 minutes",
      });

      verify = yield* agent(`verify-tests-${attempt}`, {
        thread: genStep.thread,
        returns: VerifyResult,
        brief: `$wf-test-result-verify\n请再次核验 ${payload.target} 的单元测试执行结果与断言质量。`,
        timeout: "30 minutes",
      });
    }

    const answer = yield* ask("accept-unit-tests", {
      kind: "acceptance",
      title: verify.value.passed
        ? `单元测试验证通过（${payload.target}），是否确认验收？`
        : `单元测试经过 ${attempt} 次重试仍未全部通过（${payload.target}），请决策：`,
      choices: [
        { value: "accept", description: "确认验收并保留当前 Worktree 变更" },
        { value: "reject", description: "放弃本次单测结果", requireReason: true },
      ],
      data: {
        target: payload.target,
        attempts: attempt + 1,
        passed: verify.value.passed,
        summary: verify.value.summary,
        failures: verify.value.failures,
      },
      timeout: "3 days",
    });

    if (Option.isNone(answer) || answer.value.choice !== "accept") {
      return yield* stop("unit-test run not accepted");
    }

    return {
      accepted: true,
      passed: verify.value.passed,
      attempts: attempt + 1,
      summary: verify.value.summary,
    };
  }),
);
