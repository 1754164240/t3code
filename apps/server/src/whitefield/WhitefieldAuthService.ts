// @effect-diagnostics nodeBuiltinImport:off - File/crypto/OS helpers for Whitefield credential verification.
import * as NodeCrypto from "node:crypto";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as DateTime from "effect/DateTime";

import { isRemoteReachableHost } from "../auth/utils.ts";

export interface WhitefieldAuthAccount {
  readonly username: string;
  readonly password: string;
  readonly displayName?: string;
}

export interface WhitefieldAuthPublicConfig {
  readonly passwordLoginEnabled: boolean;
  readonly ssoEnabled: boolean;
  readonly localMode: boolean;
  readonly localAutoAuthEnabled: boolean;
  readonly localUserDisplayName: string | null;
  readonly devDefaultAccountHint: string | null;
}

export interface WhitefieldLocalIdentity {
  readonly username: string;
  readonly displayName: string;
}

export type WhitefieldLoginResult =
  | {
      readonly ok: true;
      readonly username: string;
      readonly displayName: string;
    }
  | {
      readonly ok: false;
      readonly reason: "invalid_credentials" | "rate_limited" | "password_login_disabled";
    };

const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_WINDOW_MS = 60_000;
const DEV_DEFAULT_USERNAME = "tester";
const DEV_DEFAULT_PASSWORD = "whitefield123";

interface FailureBucket {
  count: number;
  lockedUntil: number;
}

const failureBuckets = new Map<string, FailureBucket>();

export function resetWhitefieldAuthRateLimitForTest(): void {
  failureBuckets.clear();
}

export function hashWhitefieldPassword(password: string): string {
  const salt = NodeCrypto.randomBytes(16).toString("hex");
  const derived = NodeCrypto.scryptSync(password, salt, 32).toString("hex");
  return `scrypt:${salt}:${derived}`;
}

function timingSafeCompareStrings(a: string, b: string): boolean {
  const hashA = NodeCrypto.createHash("sha256").update(a).digest();
  const hashB = NodeCrypto.createHash("sha256").update(b).digest();
  return NodeCrypto.timingSafeEqual(hashA, hashB);
}

function verifyStoredPassword(stored: string, candidate: string): boolean {
  if (stored.startsWith("scrypt:")) {
    const parts = stored.split(":");
    if (parts.length !== 3) return false;
    const salt = parts[1] ?? "";
    const expectedHex = parts[2] ?? "";
    if (!salt || !expectedHex) return false;
    try {
      const expected = Buffer.from(expectedHex, "hex");
      const actual = NodeCrypto.scryptSync(candidate, salt, expected.length);
      return expected.length === actual.length && NodeCrypto.timingSafeEqual(expected, actual);
    } catch {
      return false;
    }
  }
  return timingSafeCompareStrings(stored, candidate);
}

function parseUsersJson(raw: string): ReadonlyArray<WhitefieldAuthAccount> {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const accounts: WhitefieldAuthAccount[] = [];
    for (const item of parsed) {
      if (typeof item !== "object" || item === null) continue;
      const record = item as Record<string, unknown>;
      if (typeof record.username !== "string" || typeof record.password !== "string") continue;
      const username = record.username.trim();
      if (!username || !record.password) continue;
      accounts.push({
        username,
        password: record.password,
        ...(typeof record.displayName === "string" && record.displayName.trim()
          ? { displayName: record.displayName.trim() }
          : {}),
      });
    }
    return accounts;
  } catch {
    return [];
  }
}

function loadWhitefieldAuthAccounts(
  stateDir: string,
  env: NodeJS.ProcessEnv = process.env,
): {
  readonly accounts: ReadonlyArray<WhitefieldAuthAccount>;
  readonly usingDevDefault: boolean;
} {
  const accounts: WhitefieldAuthAccount[] = [];

  // 1. Optional file-based user list under <stateDir>/whitefield/users.json
  const usersFile = NodePath.join(stateDir, "whitefield", "users.json");
  if (NodeFS.existsSync(usersFile)) {
    try {
      accounts.push(...parseUsersJson(NodeFS.readFileSync(usersFile, "utf8")));
    } catch {
      // Ignore unreadable user file.
    }
  }

  // 2. Multi-user JSON env variable WF_AUTH_USERS
  if (env.WF_AUTH_USERS?.trim()) {
    accounts.push(...parseUsersJson(env.WF_AUTH_USERS));
  }

  // 3. Single-user env variables WF_AUTH_USERNAME + WF_AUTH_PASSWORD
  const envUser = env.WF_AUTH_USERNAME?.trim();
  const envPass = env.WF_AUTH_PASSWORD;
  if (envUser && envPass) {
    accounts.push({ username: envUser, password: envPass, displayName: envUser });
  }

  if (accounts.length > 0) {
    return { accounts, usingDevDefault: false };
  }

  // In non-production mode (or when explicitly opted in), allow a clearly labeled local QA account.
  const isProduction = env.NODE_ENV === "production";
  if (!isProduction || env.WF_AUTH_DEV_DEFAULT === "true") {
    return {
      accounts: [
        {
          username: DEV_DEFAULT_USERNAME,
          password: DEV_DEFAULT_PASSWORD,
          displayName: "测试人员（本地默认）",
        },
      ],
      usingDevDefault: true,
    };
  }

  return { accounts: [], usingDevDefault: false };
}

export function isWhitefieldSsoTrusted(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.WF_AUTH_TRUST_SSO_HEADER === "true";
}

export function isWhitefieldLocalMode(
  host: string | undefined,
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  if (isRemoteReachableHost(host)) {
    return false;
  }
  return env.WF_LOCAL_MODE === "true" || env.WF_AUTH_LOCAL_AUTO === "true";
}

export function isWhitefieldLocalAutoAuthEnabled(
  host: string | undefined,
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  if (isRemoteReachableHost(host)) {
    return false;
  }
  if (env.WF_AUTH_LOCAL_AUTO === "false") {
    return false;
  }
  return env.WF_AUTH_LOCAL_AUTO === "true" || env.WF_LOCAL_MODE === "true";
}

export function resolveWhitefieldLocalIdentity(
  env: NodeJS.ProcessEnv = process.env,
): WhitefieldLocalIdentity {
  let osUsername = "";
  try {
    osUsername = NodeOS.userInfo().username.trim();
  } catch {
    osUsername = "";
  }
  const username = env.WF_LOCAL_USER?.trim() || osUsername || "local-user";
  const displayName = env.WF_LOCAL_DISPLAY_NAME?.trim() || username;
  return { username, displayName };
}

/**
 * Resolves Access-Control-Allow-Origin for the unauthenticated read-only `/api/whitefield/health`
 * probe called by the external company portal to check whether local Whitefield is running.
 * When `WF_PORTAL_ALLOWED_ORIGINS` is unset, any origin is allowed for the health probe only.
 */
export function resolveWhitefieldPortalCorsOrigin(
  requestOrigin: string | undefined,
  env: NodeJS.ProcessEnv = process.env,
): string | null {
  const configured = env.WF_PORTAL_ALLOWED_ORIGINS?.split(",")
    .map((item) => item.trim())
    .filter((item) => item.length > 0);

  if (!configured || configured.length === 0) {
    return requestOrigin?.trim() || "*";
  }

  if (configured.includes("*")) {
    return requestOrigin?.trim() || "*";
  }

  const normalizedRequest = requestOrigin?.trim().toLowerCase();
  if (!normalizedRequest) {
    return configured[0] ?? null;
  }

  const matched = configured.some((allowed) => allowed.toLowerCase() === normalizedRequest);
  return matched ? requestOrigin!.trim() : null;
}

export function verifyWhitefieldProxySecret(
  providedHeader: string | undefined,
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  const expected = env.WF_AUTH_PROXY_SECRET?.trim();
  if (!expected) {
    return true;
  }
  const candidate = providedHeader?.trim() ?? "";
  if (!candidate) {
    return false;
  }
  return timingSafeCompareStrings(expected, candidate);
}

export function getWhitefieldAuthPublicConfig(
  stateDir: string,
  env: NodeJS.ProcessEnv = process.env,
  host?: string | undefined,
): WhitefieldAuthPublicConfig {
  const { accounts, usingDevDefault } = loadWhitefieldAuthAccounts(stateDir, env);
  const localMode = isWhitefieldLocalMode(host, env);
  const localAutoAuthEnabled = isWhitefieldLocalAutoAuthEnabled(host, env);
  return {
    passwordLoginEnabled: accounts.length > 0,
    ssoEnabled: isWhitefieldSsoTrusted(env),
    localMode,
    localAutoAuthEnabled,
    localUserDisplayName: localMode ? resolveWhitefieldLocalIdentity(env).displayName : null,
    devDefaultAccountHint:
      !localAutoAuthEnabled && usingDevDefault
        ? `${DEV_DEFAULT_USERNAME} / ${DEV_DEFAULT_PASSWORD}`
        : null,
  };
}

export function authenticateWhitefieldPassword(
  stateDir: string,
  usernameInput: string,
  passwordInput: string,
  env: NodeJS.ProcessEnv = process.env,
  nowMs: number = DateTime.nowUnsafe().epochMilliseconds,
): WhitefieldLoginResult {
  const { accounts } = loadWhitefieldAuthAccounts(stateDir, env);
  if (accounts.length === 0) {
    return { ok: false, reason: "password_login_disabled" };
  }

  const username = usernameInput.trim();
  const bucketKey = username.toLowerCase() || "__empty__";
  const bucket = failureBuckets.get(bucketKey);
  if (bucket && bucket.lockedUntil > nowMs) {
    return { ok: false, reason: "rate_limited" };
  }

  const matched = accounts.find((account) => account.username === username);
  if (matched && verifyStoredPassword(matched.password, passwordInput)) {
    failureBuckets.delete(bucketKey);
    return {
      ok: true,
      username: matched.username,
      displayName: matched.displayName ?? matched.username,
    };
  }

  const nextCount =
    (bucket && bucket.lockedUntil > 0 && bucket.lockedUntil <= nowMs ? 0 : (bucket?.count ?? 0)) +
    1;
  failureBuckets.set(bucketKey, {
    count: nextCount,
    lockedUntil: nextCount >= MAX_FAILED_ATTEMPTS ? nowMs + LOCKOUT_WINDOW_MS : 0,
  });
  return { ok: false, reason: "invalid_credentials" };
}
