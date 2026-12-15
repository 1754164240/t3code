import { getDefaultSceneValues, type WhitefieldSceneId } from "./scenes";

const PORTAL_META_KEY = "whitefield:portal-meta:v1";
const PORTAL_LAUNCH_KEY = "whitefield:portal-launch:v1";

const VALID_SCENES: ReadonlySet<string> = new Set([
  "chat",
  "design-review",
  "code-analysis",
  "unit-test",
]);

const VALID_PREFILL_FIELDS = [
  "doc",
  "requirementDoc",
  "reqId",
  "skill",
  "commit",
  "target",
  "notes",
] as const;

export interface WhitefieldPortalMeta {
  readonly returnUrl: string | null;
  readonly portalName: string;
}

export interface WhitefieldPortalSceneLaunch {
  readonly sceneId: WhitefieldSceneId;
  readonly values: Record<string, string>;
}

export function sanitizePortalReturnUrl(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

export function parseWhitefieldPortalParams(search: string): {
  readonly meta: WhitefieldPortalMeta | null;
  readonly launch: WhitefieldPortalSceneLaunch | null;
} {
  const params = new URLSearchParams(search);

  const returnUrl = sanitizePortalReturnUrl(
    params.get("returnUrl")?.trim() || params.get("fromUrl")?.trim(),
  );
  const rawPortalName = params.get("portalName")?.trim() || params.get("from")?.trim() || "";
  const meta: WhitefieldPortalMeta | null =
    returnUrl !== null
      ? {
          returnUrl,
          portalName: rawPortalName.slice(0, 40) || "来源平台",
        }
      : null;

  const rawScene = params.get("scene")?.trim() ?? "";
  let launch: WhitefieldPortalSceneLaunch | null = null;
  if (VALID_SCENES.has(rawScene)) {
    const sceneId = rawScene as WhitefieldSceneId;
    const values = getDefaultSceneValues(sceneId);
    for (const field of VALID_PREFILL_FIELDS) {
      if (!Object.hasOwn(values, field)) continue;
      const value = params.get(field);
      if (value !== null && value.trim().length > 0) {
        values[field] = value.trim();
      }
    }
    // Accept common aliases from external platforms (docUrl -> doc/requirementDoc, targetPath -> target).
    const docUrl = params.get("docUrl")?.trim();
    if (docUrl) {
      if (Object.hasOwn(values, "doc") && !values.doc) {
        values.doc = docUrl;
      } else if (Object.hasOwn(values, "requirementDoc") && !values.requirementDoc) {
        values.requirementDoc = docUrl;
      }
    }
    const targetPath = params.get("targetPath")?.trim();
    if (targetPath && Object.hasOwn(values, "target") && !values.target) {
      values.target = targetPath;
    }
    launch = { sceneId, values };
  }

  return { meta, launch };
}

let iframeActivityBridgeStarted = false;

export function isWhitefieldEmbeddedInIframe(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

function startWhitefieldIframeActivityBridge(): void {
  if (iframeActivityBridgeStarted || !isWhitefieldEmbeddedInIframe()) return;
  iframeActivityBridgeStarted = true;
  let lastNotifiedAt = 0;
  const notifyParent = () => {
    const now = Date.now();
    if (now - lastNotifiedAt < 30_000) return;
    lastNotifiedAt = now;
    try {
      window.parent.postMessage({ type: "whitefield:activity", source: "whitefield-web" }, "*");
    } catch {
      // Ignore cross-origin postMessage restrictions.
    }
  };
  for (const eventName of ["pointerdown", "keydown", "focus"] as const) {
    window.addEventListener(eventName, notifyParent, { passive: true });
  }
  notifyParent();
}

export function captureWhitefieldPortalParamsFromWindow(): void {
  if (typeof window === "undefined") return;
  startWhitefieldIframeActivityBridge();
  const { meta, launch } = parseWhitefieldPortalParams(window.location.search);
  try {
    if (meta) {
      window.sessionStorage.setItem(PORTAL_META_KEY, JSON.stringify(meta));
    }
    if (launch) {
      window.sessionStorage.setItem(PORTAL_LAUNCH_KEY, JSON.stringify(launch));
    }
  } catch {
    // Ignore storage quota or private-browsing errors.
  }
}

export function readWhitefieldPortalMeta(): WhitefieldPortalMeta | null {
  if (typeof window === "undefined") return null;
  const live = parseWhitefieldPortalParams(window.location.search).meta;
  if (live) {
    try {
      window.sessionStorage.setItem(PORTAL_META_KEY, JSON.stringify(live));
    } catch {
      // Ignore.
    }
    return live;
  }
  try {
    const raw = window.sessionStorage.getItem(PORTAL_META_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<WhitefieldPortalMeta>;
    const returnUrl = sanitizePortalReturnUrl(parsed.returnUrl);
    if (!returnUrl) return null;
    return {
      returnUrl,
      portalName:
        typeof parsed.portalName === "string" && parsed.portalName.trim()
          ? parsed.portalName.trim()
          : "来源平台",
    };
  } catch {
    return null;
  }
}

export function consumeWhitefieldPortalSceneLaunch(): WhitefieldPortalSceneLaunch | null {
  if (typeof window === "undefined") return null;
  const live = parseWhitefieldPortalParams(window.location.search).launch;
  try {
    const storedRaw = window.sessionStorage.getItem(PORTAL_LAUNCH_KEY);
    window.sessionStorage.removeItem(PORTAL_LAUNCH_KEY);
    if (live) {
      return live;
    }
    if (!storedRaw) return null;
    const parsed = JSON.parse(storedRaw) as Partial<WhitefieldPortalSceneLaunch>;
    if (!parsed.sceneId || !VALID_SCENES.has(parsed.sceneId)) {
      return null;
    }
    return {
      sceneId: parsed.sceneId,
      values:
        parsed.values && typeof parsed.values === "object"
          ? { ...getDefaultSceneValues(parsed.sceneId), ...parsed.values }
          : getDefaultSceneValues(parsed.sceneId),
    };
  } catch {
    return live;
  }
}
