// @effect-diagnostics nodeBuiltinImport:off - Temp-directory tests for WhitefieldAuthService.
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import { afterEach, describe, expect, it } from "vite-plus/test";

import {
  authenticateWhitefieldPassword,
  getWhitefieldAuthPublicConfig,
  hashWhitefieldPassword,
  isWhitefieldLocalAutoAuthEnabled,
  isWhitefieldLocalMode,
  resetWhitefieldAuthRateLimitForTest,
  resolveWhitefieldLocalIdentity,
  resolveWhitefieldPortalCorsOrigin,
  verifyWhitefieldProxySecret,
} from "./WhitefieldAuthService.ts";

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "wf-auth-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  resetWhitefieldAuthRateLimitForTest();
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir && NodeFS.existsSync(dir)) {
      NodeFS.rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe("WhitefieldAuthService", () => {
  it("uses local QA default account outside production and disables default in production", () => {
    const stateDir = makeTempDir();
    const devConfig = getWhitefieldAuthPublicConfig(stateDir, { NODE_ENV: "development" });
    expect(devConfig.passwordLoginEnabled).toBe(true);
    expect(devConfig.devDefaultAccountHint).toBe("tester / whitefield123");

    const ok = authenticateWhitefieldPassword(stateDir, "tester", "whitefield123", {
      NODE_ENV: "development",
    });
    expect(ok).toEqual({
      ok: true,
      username: "tester",
      displayName: "测试人员（本地默认）",
    });

    const prodConfig = getWhitefieldAuthPublicConfig(stateDir, { NODE_ENV: "production" });
    expect(prodConfig.passwordLoginEnabled).toBe(false);
    expect(prodConfig.devDefaultAccountHint).toBeNull();
  });

  it("verifies scrypt-hashed accounts from users.json and enforces rate limit on repeated failures", () => {
    const stateDir = makeTempDir();
    const wfDir = NodePath.join(stateDir, "whitefield");
    NodeFS.mkdirSync(wfDir, { recursive: true });
    NodeFS.writeFileSync(
      NodePath.join(wfDir, "users.json"),
      JSON.stringify([
        {
          username: "qa_alice",
          password: hashWhitefieldPassword("SuperSecret!99"),
          displayName: "测试-Alice",
        },
      ]),
      "utf8",
    );

    const env = { NODE_ENV: "production" };
    expect(
      authenticateWhitefieldPassword(stateDir, "qa_alice", "SuperSecret!99", env, 1000),
    ).toEqual({
      ok: true,
      username: "qa_alice",
      displayName: "测试-Alice",
    });

    for (let i = 0; i < 5; i += 1) {
      expect(authenticateWhitefieldPassword(stateDir, "qa_alice", "wrong", env, 2000)).toEqual({
        ok: false,
        reason: "invalid_credentials",
      });
    }
    expect(
      authenticateWhitefieldPassword(stateDir, "qa_alice", "SuperSecret!99", env, 2500),
    ).toEqual({
      ok: false,
      reason: "rate_limited",
    });
    // Recovers after lockout window.
    expect(
      authenticateWhitefieldPassword(stateDir, "qa_alice", "SuperSecret!99", env, 70_000),
    ).toMatchObject({ ok: true, username: "qa_alice" });
  });

  it("enforces WF_AUTH_PROXY_SECRET when configured for K8s Hub SSO trust", () => {
    expect(verifyWhitefieldProxySecret(undefined, {})).toBe(true);
    expect(verifyWhitefieldProxySecret(undefined, { WF_AUTH_PROXY_SECRET: "shared-secret" })).toBe(
      false,
    );
    expect(verifyWhitefieldProxySecret("wrong", { WF_AUTH_PROXY_SECRET: "shared-secret" })).toBe(
      false,
    );
    expect(
      verifyWhitefieldProxySecret("shared-secret", { WF_AUTH_PROXY_SECRET: "shared-secret" }),
    ).toBe(true);
  });

  it("enables local auto-auth only on loopback hosts and never on remote hosts", () => {
    const stateDir = makeTempDir();
    expect(isWhitefieldLocalMode("127.0.0.1", { WF_LOCAL_MODE: "true" })).toBe(true);
    expect(isWhitefieldLocalAutoAuthEnabled("127.0.0.1", { WF_LOCAL_MODE: "true" })).toBe(true);
    expect(
      isWhitefieldLocalAutoAuthEnabled("127.0.0.1", {
        WF_LOCAL_MODE: "true",
        WF_AUTH_LOCAL_AUTO: "false",
      }),
    ).toBe(false);
    // Remote-reachable host must never allow local auto-auth even if env flag is set.
    expect(isWhitefieldLocalMode("0.0.0.0", { WF_LOCAL_MODE: "true" })).toBe(false);
    expect(
      isWhitefieldLocalAutoAuthEnabled("0.0.0.0", {
        WF_LOCAL_MODE: "true",
        WF_AUTH_LOCAL_AUTO: "true",
      }),
    ).toBe(false);

    const localConfig = getWhitefieldAuthPublicConfig(
      stateDir,
      {
        NODE_ENV: "production",
        WF_LOCAL_MODE: "true",
        WF_LOCAL_USER: "qa_bob",
        WF_LOCAL_DISPLAY_NAME: "测试-Bob",
      },
      "127.0.0.1",
    );
    expect(localConfig.localMode).toBe(true);
    expect(localConfig.localAutoAuthEnabled).toBe(true);
    expect(localConfig.localUserDisplayName).toBe("测试-Bob");
    expect(resolveWhitefieldLocalIdentity({ WF_LOCAL_USER: "alice" })).toEqual({
      username: "alice",
      displayName: "alice",
    });
  });

  it("resolves portal CORS origin allowlist for /api/whitefield/health", () => {
    expect(resolveWhitefieldPortalCorsOrigin("https://portal.corp.example.com", {})).toBe(
      "https://portal.corp.example.com",
    );
    expect(resolveWhitefieldPortalCorsOrigin(undefined, {})).toBe("*");

    const restricted = {
      WF_PORTAL_ALLOWED_ORIGINS: "https://portal.corp.example.com, http://qa.internal:8080",
    };
    expect(resolveWhitefieldPortalCorsOrigin("https://portal.corp.example.com", restricted)).toBe(
      "https://portal.corp.example.com",
    );
    expect(resolveWhitefieldPortalCorsOrigin("http://qa.internal:8080", restricted)).toBe(
      "http://qa.internal:8080",
    );
    expect(resolveWhitefieldPortalCorsOrigin("https://evil.example.com", restricted)).toBeNull();
  });
});
