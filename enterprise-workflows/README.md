# 白域持久化 Workflows（二期闭环）

本目录存放白域内置的 T3 Durable Workflows，服务端启动时由 `WorkflowSyncService` 自动同步至 `<t3-home>/workflows/`。

## 内置流程

1. **`wf-unit-test-loop.ts`（AI 单元测试生成与验证闭环）**
   - 在独立 Worktree 中调用 `$wf-unit-test-gen` 生成并执行单测；
   - 调用 `$wf-test-result-verify` 核验测试执行结果与断言质量；
   - 若未通过，将失败信息自动回灌继续修复（最多重试 `maxRetries` 次，默认 2 次）；
   - 验证通过后暂停等待人工确认验收。

   ```bash
   t3 workflow start wf-unit-test-loop --input '{"project":"/path/to/repo","target":"src/order.ts"}'
   ```

2. **`wf-design-review-defect.ts`（详细设计评审与人工审批回写缺陷）**
   - 调用 `$wf-design-review` 输出结构化评审报告；
   - 将报告归档至 `<stateDir>/whitefield/reports/`（不污染业务代码仓）；
   - 若存在 P0/P1 问题，暂停等待人工审批，确认后才通过 `wf-defect` MCP 回写缺陷系统。

   ```bash
   t3 workflow start wf-design-review-defect --input '{"project":"/path/to/repo","doc":"docs/lld.md","reqId":"REQ-2026-001"}'
   ```
