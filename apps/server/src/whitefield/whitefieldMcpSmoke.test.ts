import { describe, expect, it } from "vite-plus/test";
import {
  evaluateReadOnlyPermissionBoundary,
  parseMcpResponseBody,
  runDeepWikiSmoke,
  // @ts-expect-error -- standalone .mjs CLI script without .d.mts declaration
} from "../../../../scripts/whitefield-mcp-smoke.mjs";

describe("whitefield-mcp-smoke", () => {
  it("parses both JSON and SSE Streamable HTTP responses", () => {
    const jsonMsg = parseMcpResponseBody(
      "application/json",
      JSON.stringify({ jsonrpc: "2.0", id: 1, result: { ok: true } }),
    );
    expect(jsonMsg.result).toEqual({ ok: true });

    const sseMsg = parseMcpResponseBody(
      "text/event-stream",
      'event: message\ndata: {"jsonrpc":"2.0","id":2,"result":{"tools":[{"name":"read_wiki_structure"}]}}\n\n',
    );
    expect(sseMsg.result.tools[0].name).toBe("read_wiki_structure");
  });

  it("enforces read-only allowlist when unauthenticated", () => {
    const pass = evaluateReadOnlyPermissionBoundary([
      "read_wiki_structure",
      "read_wiki_contents",
      "ask_wiki_question",
    ]);
    expect(pass.passed).toBe(true);
    expect(pass.unexpectedTools).toEqual([]);

    const fail = evaluateReadOnlyPermissionBoundary([
      "read_wiki_structure",
      "devin_session_create",
      "generate_wiki",
    ]);
    expect(fail.passed).toBe(false);
    expect(fail.unexpectedTools).toEqual(["devin_session_create", "generate_wiki"]);
  });

  it("verifies full handshake, permission boundary, and read-only call against mocked MCP transport", async () => {
    const mockFetch = async (_url: string, init?: { body?: string }) => {
      const req = JSON.parse(init?.body ?? "{}") as {
        id?: number;
        method?: string;
        params?: { name?: string };
      };
      let payload: unknown = null;
      if (req.method === "initialize") {
        payload = {
          jsonrpc: "2.0",
          id: req.id,
          result: {
            protocolVersion: "2025-03-26",
            serverInfo: { name: "DeepWiki", version: "4.0.2" },
          },
        };
      } else if (req.method === "notifications/initialized") {
        return new Response("", { status: 202, headers: { "mcp-session-id": "sess-1" } });
      } else if (req.method === "tools/list") {
        payload = {
          jsonrpc: "2.0",
          id: req.id,
          result: {
            tools: [
              { name: "read_wiki_structure" },
              { name: "read_wiki_contents" },
              { name: "ask_wiki_question" },
            ],
          },
        };
      } else if (req.method === "tools/call" && req.params?.name === "generate_wiki") {
        payload = {
          jsonrpc: "2.0",
          id: req.id,
          error: { code: -32602, message: "Unknown or unauthorized tool: generate_wiki" },
        };
      } else if (req.method === "tools/call" && req.params?.name === "read_wiki_structure") {
        payload = {
          jsonrpc: "2.0",
          id: req.id,
          result: {
            content: [{ type: "text", text: "1. Overview\n2. Architecture" }],
          },
        };
      }
      return new Response(`event: message\ndata: ${JSON.stringify(payload)}\n\n`, {
        status: 200,
        headers: {
          "content-type": "text/event-stream",
          "mcp-session-id": "sess-1",
        },
      });
    };

    const result = await runDeepWikiSmoke({
      url: "https://mcp.deepwiki.com/mcp",
      repo: "pingdotgg/t3code",
      fetchImpl: mockFetch as typeof fetch,
    });
    expect(result.ok).toBe(true);
    expect(result.permissionBoundary.passed).toBe(true);
    expect(result.privateToolRejected).toBe(true);
    expect(result.sampleTool).toBe("read_wiki_structure");
    expect(result.samplePreview).toContain("1. Overview");
  });
});
