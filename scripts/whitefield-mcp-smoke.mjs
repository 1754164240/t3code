#!/usr/bin/env node
// 白域 Streamable HTTP MCP 联通性与只读权限边界实测脚本（默认针对 DeepWiki MCP）。

import * as NodeURL from "node:url";

export const DEFAULT_DEEPWIKI_MCP_URL = "https://mcp.deepwiki.com/mcp";
export const DEFAULT_DEEPWIKI_REPO = "pingdotgg/t3code";

export const DEEPWIKI_PUBLIC_READONLY_TOOLS = new Set([
  "read_wiki_structure",
  "read_wiki_contents",
  "ask_wiki_question",
  "ask_question",
]);

export function parseMcpResponseBody(contentType, rawText) {
  const normalizedType = (contentType || "").toLowerCase();
  if (normalizedType.includes("text/event-stream") || rawText.trimStart().startsWith("event:")) {
    const messages = [];
    let currentData = [];
    for (const rawLine of rawText.split(/\r?\n/)) {
      if (rawLine.startsWith("data:")) {
        currentData.push(rawLine.slice(5).trimStart());
      } else if (rawLine.trim() === "" && currentData.length > 0) {
        const joined = currentData.join("\n").trim();
        currentData = [];
        if (joined) {
          messages.push(JSON.parse(joined));
        }
      }
    }
    if (currentData.length > 0) {
      const joined = currentData.join("\n").trim();
      if (joined) {
        messages.push(JSON.parse(joined));
      }
    }
    const rpcMessage = messages.find(
      (msg) => msg && typeof msg === "object" && ("result" in msg || "error" in msg),
    );
    if (!rpcMessage) {
      throw new Error(`SSE 响应中未找到有效 JSON-RPC 消息: ${rawText.slice(0, 200)}`);
    }
    return rpcMessage;
  }

  return JSON.parse(rawText);
}

export function evaluateReadOnlyPermissionBoundary(
  toolNames,
  allowedTools = DEEPWIKI_PUBLIC_READONLY_TOOLS,
) {
  const unexpectedTools = [];
  const allowedFound = [];
  for (const name of toolNames) {
    if (allowedTools.has(name)) {
      allowedFound.push(name);
    } else {
      unexpectedTools.push(name);
    }
  }
  return {
    passed: allowedFound.length > 0 && unexpectedTools.length === 0,
    allowedFound,
    unexpectedTools,
  };
}

export async function runMcpJsonRpc({
  url,
  method,
  params,
  id,
  sessionId,
  authHeader,
  fetchImpl = fetch,
  timeoutMs = 20_000,
}) {
  const headers = {
    "Content-Type": "application/json",
    Accept: "application/json, text/event-stream",
  };
  if (sessionId) {
    headers["Mcp-Session-Id"] = sessionId;
  }
  if (authHeader) {
    headers.Authorization = authHeader;
  }

  const body =
    id === undefined ? { jsonrpc: "2.0", method, params } : { jsonrpc: "2.0", id, method, params };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchImpl(url, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    const nextSessionId = response.headers.get("mcp-session-id") || sessionId || null;
    const rawText = await response.text();
    if (!response.ok) {
      throw new Error(`MCP HTTP ${response.status}: ${rawText.slice(0, 300)}`);
    }
    if (id === undefined || rawText.trim() === "") {
      return { sessionId: nextSessionId, message: null };
    }
    const message = parseMcpResponseBody(response.headers.get("content-type"), rawText);
    return { sessionId: nextSessionId, message };
  } finally {
    clearTimeout(timer);
  }
}

export async function runDeepWikiSmoke({
  url = DEFAULT_DEEPWIKI_MCP_URL,
  repo = DEFAULT_DEEPWIKI_REPO,
  authHeader = undefined,
  fetchImpl = fetch,
  timeoutMs = 20_000,
} = {}) {
  const initRes = await runMcpJsonRpc({
    url,
    method: "initialize",
    id: 1,
    params: {
      protocolVersion: "2025-03-26",
      capabilities: {},
      clientInfo: { name: "whitefield-mcp-smoke", version: "0.1.0" },
    },
    authHeader,
    fetchImpl,
    timeoutMs,
  });
  if (initRes.message?.error) {
    throw new Error(`initialize 失败: ${JSON.stringify(initRes.message.error)}`);
  }
  const sessionId = initRes.sessionId;
  const serverInfo = initRes.message?.result?.serverInfo ?? null;
  const protocolVersion = initRes.message?.result?.protocolVersion ?? null;

  await runMcpJsonRpc({
    url,
    method: "notifications/initialized",
    params: {},
    sessionId,
    authHeader,
    fetchImpl,
    timeoutMs,
  }).catch(() => undefined);

  const listRes = await runMcpJsonRpc({
    url,
    method: "tools/list",
    id: 2,
    params: {},
    sessionId,
    authHeader,
    fetchImpl,
    timeoutMs,
  });
  if (listRes.message?.error) {
    throw new Error(`tools/list 失败: ${JSON.stringify(listRes.message.error)}`);
  }
  const tools = Array.isArray(listRes.message?.result?.tools)
    ? listRes.message.result.tools.map((t) => t.name).filter((n) => typeof n === "string")
    : [];

  const permissionBoundary = authHeader
    ? { passed: tools.length > 0, allowedFound: tools, unexpectedTools: [] }
    : evaluateReadOnlyPermissionBoundary(tools);

  // 验证未认证状态下调用私有管理/写工具会被服务端拒绝（fail-closed）
  let privateToolRejected = true;
  let privateToolRejectionReason = "skipped-authenticated";
  if (!authHeader) {
    const privateCall = await runMcpJsonRpc({
      url,
      method: "tools/call",
      id: 3,
      params: { name: "generate_wiki", arguments: { repoName: repo } },
      sessionId,
      fetchImpl,
      timeoutMs,
    }).catch((err) => ({
      message: { error: { message: err instanceof Error ? err.message : String(err) } },
    }));
    const isError =
      Boolean(privateCall.message?.error) || Boolean(privateCall.message?.result?.isError);
    privateToolRejected = isError;
    privateToolRejectionReason = privateCall.message?.error?.message
      ? String(privateCall.message.error.message)
      : JSON.stringify(privateCall.message?.result ?? null).slice(0, 200);
  }

  const readToolName = tools.includes("read_wiki_structure") ? "read_wiki_structure" : tools[0];
  if (!readToolName) {
    throw new Error("tools/list 未返回任何可用工具");
  }

  const callRes = await runMcpJsonRpc({
    url,
    method: "tools/call",
    id: 4,
    params: {
      name: readToolName,
      arguments: { repoName: repo },
    },
    sessionId,
    authHeader,
    fetchImpl,
    timeoutMs,
  });
  if (callRes.message?.error || callRes.message?.result?.isError) {
    throw new Error(`只读工具 ${readToolName} 调用失败: ${JSON.stringify(callRes.message)}`);
  }
  const textContent = (callRes.message?.result?.content ?? [])
    .filter((item) => item && item.type === "text" && typeof item.text === "string")
    .map((item) => item.text)
    .join("\n");

  const ok = permissionBoundary.passed && privateToolRejected && textContent.trim().length > 0;

  return {
    ok,
    url,
    repo,
    protocolVersion,
    serverInfo,
    tools,
    permissionBoundary,
    privateToolRejected,
    privateToolRejectionReason,
    sampleTool: readToolName,
    sampleBytes: Buffer.byteLength(textContent, "utf8"),
    samplePreview: textContent.split(/\r?\n/).slice(0, 8).join("\n"),
  };
}

function parseCliArgs(argv) {
  const args = {
    url: process.env.WF_MCP_SMOKE_URL || DEFAULT_DEEPWIKI_MCP_URL,
    repo: process.env.WF_MCP_SMOKE_REPO || DEFAULT_DEEPWIKI_REPO,
    json: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === "--url" && argv[i + 1]) {
      args.url = argv[++i];
    } else if (token === "--repo" && argv[i + 1]) {
      args.repo = argv[++i];
    } else if (token === "--json") {
      args.json = true;
    }
  }
  return args;
}

if (import.meta.url === NodeURL.pathToFileURL(process.argv[1] || "").href) {
  const cli = parseCliArgs(process.argv.slice(2));
  runDeepWikiSmoke({
    url: cli.url,
    repo: cli.repo,
    authHeader: process.env.WF_MCP_SMOKE_AUTH || undefined,
  })
    .then((report) => {
      if (cli.json) {
        console.log(JSON.stringify(report, null, 2));
      } else {
        console.log(`[whitefield-mcp-smoke] URL: ${report.url}`);
        console.log(
          `[whitefield-mcp-smoke] Server: ${report.serverInfo?.name ?? "unknown"} ${report.serverInfo?.version ?? ""} (protocol ${report.protocolVersion ?? "unknown"})`,
        );
        console.log(
          `[whitefield-mcp-smoke] Tools (${report.tools.length}): ${report.tools.join(", ")}`,
        );
        console.log(
          `[whitefield-mcp-smoke] Read-only boundary: ${report.permissionBoundary.passed ? "PASS" : "FAIL"} (unexpected: ${report.permissionBoundary.unexpectedTools.join(",") || "none"})`,
        );
        console.log(
          `[whitefield-mcp-smoke] Private/write tool rejected without auth: ${report.privateToolRejected ? "PASS" : "FAIL"} (${report.privateToolRejectionReason})`,
        );
        console.log(
          `[whitefield-mcp-smoke] Sample call ${report.sampleTool}(${report.repo}): ${report.sampleBytes} bytes`,
        );
        console.log("--- preview ---");
        console.log(report.samplePreview);
      }
      if (!report.ok) {
        process.exit(1);
      }
    })
    .catch((err) => {
      console.error(
        `[whitefield-mcp-smoke] FAIL: ${err instanceof Error ? err.message : String(err)}`,
      );
      process.exit(1);
    });
}
