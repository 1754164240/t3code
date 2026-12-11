// @effect-diagnostics nodeBuiltinImport:off - Ephemeral HTTP + shell E2E test for sync-config.sh.
import * as NodeChildProcess from "node:child_process";
import * as NodeCrypto from "node:crypto";
import * as NodeFS from "node:fs";
import * as NodeHttp from "node:http";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import { afterEach, describe, expect, it } from "vite-plus/test";

const tempDirs: Array<string> = [];
const activeServers: Array<NodeHttp.Server> = [];

function createTempDir(): string {
  const dir = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "wf-sync-e2e-"));
  tempDirs.push(dir);
  return dir;
}

function sha256(content: string): string {
  return NodeCrypto.createHash("sha256").update(content, "utf8").digest("hex");
}

afterEach(async () => {
  for (const srv of activeServers.splice(0, activeServers.length)) {
    await new Promise<void>((resolve) => srv.close(() => resolve()));
  }
  for (const dir of tempDirs.splice(0, tempDirs.length)) {
    NodeFS.rmSync(dir, { recursive: true, force: true });
  }
});

describe("deploy/local/sync-config.sh upgrade & rollback E2E", () => {
  it("supports initial sync, 304 ETag cache, atomic upgrade, tampered SHA-256 rejection, and explicit rollback", async () => {
    let activeVersion = {
      version: "v1.0.0",
      etag: '"v1.0.0-etag"',
      files: {
        "t3-policy": {
          path: "t3/policy.json",
          content: '{"schemaVersion":1,"organization":"v1"}\n',
          reportedSha: "",
        },
        "claude-settings": {
          path: "claude/settings.json",
          content: '{"permissions":{"allow":["Read"]}}\n',
          reportedSha: "",
        },
      },
    };
    activeVersion.files["t3-policy"].reportedSha = sha256(activeVersion.files["t3-policy"].content);
    activeVersion.files["claude-settings"].reportedSha = sha256(
      activeVersion.files["claude-settings"].content,
    );

    const observedAuthHeaders: Array<{
      accessKey: string | undefined;
      signature: string | undefined;
    }> = [];

    const server = NodeHttp.createServer((req, res) => {
      observedAuthHeaders.push({
        accessKey: req.headers.accesskey as string | undefined,
        signature: req.headers.signature as string | undefined,
      });
      if (req.url === "/api/ai/client/config") {
        if (req.headers["if-none-match"] === activeVersion.etag) {
          res.writeHead(304, { ETag: activeVersion.etag });
          res.end();
          return;
        }
        const manifest = {
          version: activeVersion.version,
          etag: activeVersion.etag,
          files: Object.entries(activeVersion.files).map(([id, entry]) => ({
            id,
            path: entry.path,
            sha256: entry.reportedSha,
          })),
        };
        res.writeHead(200, {
          "Content-Type": "application/json",
          ETag: activeVersion.etag,
        });
        res.end(JSON.stringify({ success: true, data: manifest }));
        return;
      }

      const fileMatch = /^\/api\/ai\/client\/config\/files\/([^/?]+)$/.exec(req.url || "");
      if (fileMatch?.[1]) {
        const entry = activeVersion.files[fileMatch[1] as keyof typeof activeVersion.files];
        if (!entry) {
          res.writeHead(404);
          res.end("not found");
          return;
        }
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(entry.content);
        return;
      }

      res.writeHead(404);
      res.end();
    });
    activeServers.push(server);

    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
    const address = server.address();
    if (!address || typeof address === "string") {
      throw new Error("Failed to bind ephemeral HTTP server");
    }
    const baseUrl = `http://127.0.0.1:${address.port}`;
    const targetDir = createTempDir();
    const scriptPath = NodePath.resolve(process.cwd(), "../../deploy/local/sync-config.sh");
    const resolvedScript = NodeFS.existsSync(scriptPath)
      ? scriptPath
      : NodePath.resolve(process.cwd(), "deploy/local/sync-config.sh");

    const runSync = (extraArgs: Array<string> = []) =>
      new Promise<string>((resolve, reject) => {
        NodeChildProcess.execFile(
          "bash",
          [resolvedScript, "--target-dir", targetDir, ...extraArgs],
          {
            encoding: "utf8",
            env: {
              ...process.env,
              PITP_ACCESS_KEY: "ak-test",
              PITP_SIGNATURE: "sig-test",
            },
          },
          (error, stdout, stderr) => {
            if (error) {
              reject(new Error(`${error.message}\n${stderr}`));
              return;
            }
            resolve(stdout);
          },
        );
      });

    // 1. 首次拉取 v1.0.0
    const out1 = await runSync(["--pitp-url", baseUrl]);
    expect(out1).toContain("企业配置同步完成");
    expect(NodeFS.readFileSync(NodePath.join(targetDir, "t3/policy.json"), "utf8")).toContain(
      '"v1"',
    );
    expect(observedAuthHeaders[0]).toEqual({ accessKey: "ak-test", signature: "sig-test" });

    // 2. ETag 未变触发 304 快速跳过
    const out2 = await runSync(["--pitp-url", baseUrl]);
    expect(out2).toContain("304 Not Modified");

    // 3. 升级到 v1.1.0，校验原子切换与上一版本快照
    activeVersion = {
      version: "v1.1.0",
      etag: '"v1.1.0-etag"',
      files: {
        "t3-policy": {
          path: "t3/policy.json",
          content: '{"schemaVersion":1,"organization":"v2"}\n',
          reportedSha: sha256('{"schemaVersion":1,"organization":"v2"}\n'),
        },
        "claude-settings": {
          path: "claude/settings.json",
          content: '{"permissions":{"allow":["Read","Glob"]}}\n',
          reportedSha: sha256('{"permissions":{"allow":["Read","Glob"]}}\n'),
        },
      },
    };
    const out3 = await runSync(["--pitp-url", baseUrl]);
    expect(out3).toContain("企业配置同步完成");
    expect(NodeFS.readFileSync(NodePath.join(targetDir, "t3/policy.json"), "utf8")).toContain(
      '"v2"',
    );

    // 4. 服务端下发篡改的 SHA-256，脚本必须拒绝并保持 v1.1.0 完好
    activeVersion = {
      version: "v1.2.0-corrupt",
      etag: '"v1.2.0-etag"',
      files: {
        "t3-policy": {
          path: "t3/policy.json",
          content: '{"schemaVersion":1,"organization":"tampered"}\n',
          reportedSha: "0".repeat(64),
        },
        "claude-settings": {
          path: "claude/settings.json",
          content: '{"permissions":{"allow":[]}}\n',
          reportedSha: sha256('{"permissions":{"allow":[]}}\n'),
        },
      },
    };
    await expect(runSync(["--pitp-url", baseUrl])).rejects.toThrow();
    expect(NodeFS.readFileSync(NodePath.join(targetDir, "t3/policy.json"), "utf8")).toContain(
      '"v2"',
    );

    // 5. 手动 --rollback 回退至 v1.0.0
    const out5 = await runSync(["--rollback"]);
    expect(out5).toContain("已回滚企业配置至上一已验证版本");
    expect(NodeFS.readFileSync(NodePath.join(targetDir, "t3/policy.json"), "utf8")).toContain(
      '"v1"',
    );
  });
});
