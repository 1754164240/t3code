#!/usr/bin/env node
/**
 * Local stdio Mock MCP Server for 白域 (Whitefield) development & offline demos.
 * Implements JSON-RPC 2.0 MCP initialize / tools/list / tools/call over stdin/stdout.
 *
 * Usage:
 *   node scripts/whitefield-mcp-mock.mjs --domain kb|req|defect|testass|log|all
 */
import * as NodeReadline from "node:readline";

const domainArgIndex = process.argv.indexOf("--domain");
const domain = domainArgIndex >= 0 ? (process.argv[domainArgIndex + 1] ?? "all") : "all";

const TOOL_CATALOG = {
  kb: [
    {
      name: "kb_search",
      description: "检索企业知识库中的架构规范、设计基线和历史复盘文档。",
      inputSchema: {
        type: "object",
        properties: { query: { type: "string", description: "检索关键词" } },
        required: ["query"],
      },
      handler: ({ query }) => ({
        items: [
          {
            id: "KB-101",
            title: "企业微服务接口幂等与兼容设计规范",
            summary: `与「${query}」相关：写接口必须支持 Idempotency-Key；灰度期间禁止删除已有响应字段。`,
          },
        ],
      }),
    },
  ],
  req: [
    {
      name: "req_get",
      description: "按需求编号获取企业需求正文、背景与验收标准。",
      inputSchema: {
        type: "object",
        properties: { id: { type: "string", description: "需求编号，例如 REQ-2026-001" } },
        required: ["id"],
      },
      handler: ({ id }) => ({
        id,
        title: `示例需求 ${id}：订单异步对账与异常重试`,
        acceptanceCriteria: [
          "支持按日定时对账并输出差异清单",
          "对账接口具备幂等性，重复触发不产生重复工单",
          "单次对账耗时不超过 5 分钟，失败时自动告警",
        ],
      }),
    },
  ],
  defect: [
    {
      name: "defect_get",
      description: "按缺陷编号获取缺陷描述、复现步骤与环境信息。",
      inputSchema: {
        type: "object",
        properties: { id: { type: "string", description: "缺陷编号，例如 BUG-2026-042" } },
        required: ["id"],
      },
      handler: ({ id }) => ({
        id,
        severity: "P1",
        title: `示例缺陷 ${id}：并发提交时偶发重复扣款`,
        reproSteps: "同一用户 100ms 内连续点击两次支付确认按钮，数据库出现两条流水记录。",
      }),
    },
  ],
  testass: [
    {
      name: "test_assets_list",
      description: "查询指定模块的历史测试用例与边界测试资产。",
      inputSchema: {
        type: "object",
        properties: { module: { type: "string", description: "模块名或文件路径" } },
        required: ["module"],
      },
      handler: ({ module }) => ({
        module,
        cases: [
          { id: "TC-001", title: "空输入与非法参数返回 400" },
          { id: "TC-002", title: "并发重复请求保证幂等只生效一次" },
        ],
      }),
    },
  ],
  log: [
    {
      name: "log_query",
      description: "按 TraceId 或关键词检索服务日志与异常堆栈。",
      inputSchema: {
        type: "object",
        properties: { query: { type: "string", description: "TraceId 或错误关键词" } },
        required: ["query"],
      },
      handler: ({ query }) => ({
        query,
        entries: [
          {
            timestamp: "2026-12-08T02:15:30.120Z",
            level: "ERROR",
            service: "order-service",
            message: `NullPointerException while processing ${query}`,
          },
        ],
      }),
    },
  ],
};

const activeTools =
  domain === "all" ? Object.values(TOOL_CATALOG).flat() : (TOOL_CATALOG[domain] ?? []);
const toolsByName = new Map(activeTools.map((tool) => [tool.name, tool]));

function send(message) {
  process.stdout.write(`${JSON.stringify(message)}\n`);
}

const rl = NodeReadline.createInterface({ input: process.stdin, crlfDelay: Infinity });
rl.on("line", (line) => {
  const trimmed = line.trim();
  if (!trimmed) return;
  let req;
  try {
    req = JSON.parse(trimmed);
  } catch {
    return;
  }
  const { id, method, params } = req;
  if (method === "notifications/initialized") return;

  if (method === "initialize") {
    send({
      jsonrpc: "2.0",
      id,
      result: {
        protocolVersion: "2024-11-05",
        capabilities: { tools: {} },
        serverInfo: { name: `whitefield-mcp-mock-${domain}`, version: "0.1.0" },
      },
    });
    return;
  }

  if (method === "tools/list") {
    send({
      jsonrpc: "2.0",
      id,
      result: {
        tools: activeTools.map(({ name, description, inputSchema }) => ({
          name,
          description,
          inputSchema,
        })),
      },
    });
    return;
  }

  if (method === "tools/call") {
    const tool = toolsByName.get(params?.name);
    if (!tool) {
      send({
        jsonrpc: "2.0",
        id,
        error: { code: -32601, message: `Unknown tool: ${params?.name}` },
      });
      return;
    }
    const payload = tool.handler(params?.arguments ?? {});
    send({
      jsonrpc: "2.0",
      id,
      result: {
        content: [{ type: "text", text: JSON.stringify(payload, null, 2) }],
      },
    });
    return;
  }

  if (id !== undefined) {
    send({
      jsonrpc: "2.0",
      id,
      error: { code: -32601, message: `Unsupported method: ${method}` },
    });
  }
});
