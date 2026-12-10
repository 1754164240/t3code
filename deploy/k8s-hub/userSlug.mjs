import * as NodeCrypto from "node:crypto";

const SIMPLE_K8S_USER_RE = /^[a-z0-9](?:[a-z0-9-]{0,30}[a-z0-9])?$/;

/**
 * Deterministically maps an email or username to a valid DNS-1123 Kubernetes label/name suffix
 * (lowercase alphanumeric + '-', max 32 chars) while avoiding collisions such as
 * `alice@a.com` vs `alice@b.com` or `zhang.san` vs `zhang_san`.
 */
export function normalizeK8sUserId(rawIdentity) {
  const normalized = String(rawIdentity ?? "")
    .trim()
    .toLowerCase();
  if (!normalized) {
    throw new Error("Empty user identity cannot be mapped to a Kubernetes user ID.");
  }

  if (SIMPLE_K8S_USER_RE.test(normalized)) {
    return normalized;
  }

  const localPart = normalized.includes("@")
    ? normalized.slice(0, normalized.indexOf("@"))
    : normalized;
  const sanitized = localPart
    .replace(/[^a-z0-9]+/gu, "-")
    .replace(/^-+|-+$/gu, "")
    .slice(0, 24)
    .replace(/-+$/gu, "");

  const hash = NodeCrypto.createHash("sha256").update(normalized).digest("hex").slice(0, 6);
  const prefix = sanitized || "user";
  return `${prefix}-${hash}`;
}
