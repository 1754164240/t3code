import * as NodeCrypto from "node:crypto";
import * as NodeFS from "node:fs";

import { normalizeK8sUserId } from "./userSlug.mjs";

export const HUB_SESSION_COOKIE = "wf_hub_session";
const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_WINDOW_MS = 60_000;

const failureBuckets = new Map();

export function resetHubRateLimitsForTest() {
  failureBuckets.clear();
}

export function hashHubPassword(password) {
  const salt = NodeCrypto.randomBytes(16).toString("hex");
  const derived = NodeCrypto.scryptSync(password, salt, 32).toString("hex");
  return `scrypt:${salt}:${derived}`;
}

export function timingSafeCompare(a, b) {
  const digestA = NodeCrypto.createHash("sha256").update(String(a)).digest();
  const digestB = NodeCrypto.createHash("sha256").update(String(b)).digest();
  return NodeCrypto.timingSafeEqual(digestA, digestB);
}

function verifyPassword(stored, candidate) {
  if (typeof stored !== "string" || typeof candidate !== "string") return false;
  if (stored.startsWith("scrypt:")) {
    const parts = stored.split(":");
    if (parts.length !== 3) return false;
    const [, salt, expectedHex] = parts;
    if (!salt || !expectedHex) return false;
    try {
      const expected = Buffer.from(expectedHex, "hex");
      const actual = NodeCrypto.scryptSync(candidate, salt, expected.length);
      return expected.length === actual.length && NodeCrypto.timingSafeEqual(expected, actual);
    } catch {
      return false;
    }
  }
  return timingSafeCompare(stored, candidate);
}

function parseUsersJson(raw) {
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const accounts = [];
    for (const entry of parsed) {
      if (!entry || typeof entry !== "object") continue;
      if (typeof entry.username !== "string" || typeof entry.password !== "string") continue;
      const username = entry.username.trim();
      if (!username || !entry.password) continue;
      accounts.push({
        username,
        password: entry.password,
        email:
          typeof entry.email === "string" && entry.email.trim()
            ? entry.email.trim()
            : `${username}@whitefield.local`,
        displayName:
          typeof entry.displayName === "string" && entry.displayName.trim()
            ? entry.displayName.trim()
            : username,
      });
    }
    return accounts;
  } catch {
    return [];
  }
}

export function loadHubAccounts(config) {
  const accounts = [];
  if (config.usersFile && NodeFS.existsSync(config.usersFile)) {
    try {
      accounts.push(...parseUsersJson(NodeFS.readFileSync(config.usersFile, "utf8")));
    } catch {
      // Ignore unreadable user file.
    }
  }
  if (config.usersJson) {
    accounts.push(...parseUsersJson(config.usersJson));
  }
  return accounts;
}

export function authenticateHubPassword(config, usernameInput, passwordInput, nowMs = Date.now()) {
  const accounts = loadHubAccounts(config);
  if (accounts.length === 0) {
    return { ok: false, reason: "password_login_disabled" };
  }

  const username = String(usernameInput ?? "").trim();
  const bucketKey = username.toLowerCase() || "__empty__";
  const bucket = failureBuckets.get(bucketKey);
  if (bucket && bucket.lockedUntil > nowMs) {
    return { ok: false, reason: "rate_limited" };
  }

  const matched = accounts.find(
    (account) =>
      account.username === username || account.email.toLowerCase() === username.toLowerCase(),
  );
  if (matched && verifyPassword(matched.password, String(passwordInput ?? ""))) {
    failureBuckets.delete(bucketKey);
    return {
      ok: true,
      user: {
        userId: normalizeK8sUserId(matched.username),
        username: matched.username,
        email: matched.email,
        displayName: matched.displayName,
        source: "cookie",
      },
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

export function signHubSessionToken(user, sessionSecret, ttlSeconds, nowMs = Date.now()) {
  const payload = {
    uid: user.userId,
    u: user.username,
    e: user.email,
    n: user.displayName,
    exp: Math.floor(nowMs / 1000) + ttlSeconds,
  };
  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = NodeCrypto.createHmac("sha256", sessionSecret).update(encoded).digest("base64url");
  return `${encoded}.${sig}`;
}

export function verifyHubSessionToken(token, sessionSecret, nowMs = Date.now()) {
  if (typeof token !== "string" || !token.includes(".")) return null;
  const [encoded, sig] = token.split(".");
  if (!encoded || !sig) return null;
  const expectedSig = NodeCrypto.createHmac("sha256", sessionSecret)
    .update(encoded)
    .digest("base64url");
  if (!timingSafeCompare(expectedSig, sig)) return null;

  try {
    const parsed = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8"));
    if (!parsed || typeof parsed !== "object") return null;
    if (typeof parsed.exp !== "number" || parsed.exp <= Math.floor(nowMs / 1000)) return null;
    if (typeof parsed.uid !== "string" || typeof parsed.u !== "string") return null;
    return {
      userId: normalizeK8sUserId(parsed.uid),
      username: parsed.u,
      email: typeof parsed.e === "string" ? parsed.e : parsed.u,
      displayName: typeof parsed.n === "string" ? parsed.n : parsed.u,
      source: "cookie",
    };
  } catch {
    return null;
  }
}

export function parseCookieHeader(cookieHeader) {
  const result = {};
  if (typeof cookieHeader !== "string" || !cookieHeader.trim()) return result;
  for (const part of cookieHeader.split(";")) {
    const eq = part.indexOf("=");
    if (eq <= 0) continue;
    const key = part.slice(0, eq).trim();
    const value = part.slice(eq + 1).trim();
    if (key) {
      result[key] = decodeURIComponent(value);
    }
  }
  return result;
}

export function formatHubSessionCookie(token, { secure, maxAgeSeconds }) {
  const attrs = [
    `${HUB_SESSION_COOKIE}=${encodeURIComponent(token)}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${Math.max(0, Math.floor(maxAgeSeconds))}`,
  ];
  if (secure) attrs.push("Secure");
  return attrs.join("; ");
}

export function formatExpiredHubSessionCookie({ secure }) {
  return formatHubSessionCookie("", { secure, maxAgeSeconds: 0 });
}

export function resolveAuthenticatedHubUser(req, config, nowMs = Date.now()) {
  if (config.trustSsoHeader) {
    const email = String(req.headers["x-auth-request-email"] ?? "").trim();
    const user = String(req.headers["x-auth-request-user"] ?? "").trim();
    const identity = email || user;
    if (identity) {
      return {
        userId: normalizeK8sUserId(identity),
        username: user || identity,
        email: email || identity,
        displayName: user || identity,
        source: "sso",
      };
    }
  }

  const cookies = parseCookieHeader(req.headers.cookie);
  const sessionToken = cookies[HUB_SESSION_COOKIE];
  if (!sessionToken) return null;
  return verifyHubSessionToken(sessionToken, config.sessionSecret, nowMs);
}
