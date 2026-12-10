// Pure helper resolving SPA framing headers for PITP iframe integration.
// Default remains fail-closed ("frame-ancestors 'none'" + "X-Frame-Options: DENY").

const DEFAULT_SPA_FRAME_HEADERS: Readonly<Record<string, string>> = {
  "Content-Security-Policy": "frame-ancestors 'none'",
  "X-Frame-Options": "DENY",
};

function parseAllowedAncestorOrigin(token: string): string | null {
  const trimmed = token.trim();
  if (!trimmed || trimmed.includes("*")) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
    if (parsed.pathname !== "/" || parsed.search !== "" || parsed.hash !== "") return null;
    if (parsed.username || parsed.password) return null;
    return parsed.origin;
  } catch {
    return null;
  }
}

export function resolveWhitefieldFrameAncestors(
  env: NodeJS.ProcessEnv = process.env,
): ReadonlyArray<string> {
  const raw = env.WF_FRAME_ANCESTORS?.trim();
  if (!raw) return [];
  const unique = new Set<string>();
  for (const token of raw.split(/[\s,]+/)) {
    const origin = parseAllowedAncestorOrigin(token);
    if (origin) unique.add(origin);
  }
  return [...unique];
}

export function resolveSpaFrameHeaders(
  env: NodeJS.ProcessEnv = process.env,
): Readonly<Record<string, string>> {
  const ancestors = resolveWhitefieldFrameAncestors(env);
  if (ancestors.length === 0) {
    return DEFAULT_SPA_FRAME_HEADERS;
  }
  return {
    "Content-Security-Policy": `frame-ancestors 'self' ${ancestors.join(" ")}`,
  };
}
