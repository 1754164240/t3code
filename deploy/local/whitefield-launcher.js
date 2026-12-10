/**
 * 白域（Whitefield）外部平台入口接入 SDK（零依赖，挂载于 window.WhitefieldLauncher）。
 * 提供 probeWhitefieldLocal / buildWhitefieldUrl / openWhitefield。
 */
(function (globalScope) {
  const DEFAULT_LOCAL_URL = "http://127.0.0.1:18773";

  function normalizeBaseUrl(baseUrl) {
    const raw = (baseUrl || DEFAULT_LOCAL_URL).trim();
    return raw.replace(/\/+$/, "");
  }

  /**
   * 探测本机白域服务是否在线。
   * @param {{ baseUrl?: string, timeoutMs?: number }} [options]
   * @returns {Promise<{ running: true, version: string, localMode: boolean, localAutoAuthEnabled: boolean, url: string } | { running: false, reason: string }>}
   */
  async function probeWhitefieldLocal(options) {
    const baseUrl = normalizeBaseUrl(options && options.baseUrl);
    const timeoutMs = (options && options.timeoutMs) || 1800;
    const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;

    try {
      const response = await fetch(`${baseUrl}/api/whitefield/health`, {
        method: "GET",
        mode: "cors",
        cache: "no-store",
        ...(controller ? { signal: controller.signal } : {}),
      });
      if (!response.ok) {
        return { running: false, reason: `HTTP ${response.status}` };
      }
      const data = await response.json();
      if (!data || data.ok !== true || data.app !== "whitefield") {
        return { running: false, reason: "unexpected_payload" };
      }
      return {
        running: true,
        version: String(data.version || "unknown"),
        localMode: Boolean(data.localMode),
        localAutoAuthEnabled: Boolean(data.localAutoAuthEnabled),
        url: baseUrl,
      };
    } catch (error) {
      return {
        running: false,
        reason: error && error.name === "AbortError" ? "timeout" : "unreachable",
      };
    } finally {
      if (timer !== null) {
        clearTimeout(timer);
      }
    }
  }

  function buildWhitefieldUrl(options) {
    const opts = options || {};
    const url = new URL(`${normalizeBaseUrl(opts.baseUrl)}/`);
    if (opts.scene) {
      url.searchParams.set("scene", opts.scene);
    }
    if (opts.params && typeof opts.params === "object") {
      for (const [key, value] of Object.entries(opts.params)) {
        if (typeof value === "string" && value.trim().length > 0) {
          url.searchParams.set(key, value.trim());
        }
      }
    }
    const returnUrl =
      opts.returnUrl !== undefined
        ? opts.returnUrl
        : typeof window !== "undefined" && window.location
          ? window.location.href
          : "";
    if (returnUrl) {
      url.searchParams.set("returnUrl", returnUrl);
    }
    if (opts.portalName) {
      url.searchParams.set("portalName", opts.portalName);
    }
    return url.toString();
  }

  /**
   * 先探测本机服务状态，再打开本机白域页面。
   * 注意：若在同步点击事件中为了避免浏览器拦截弹窗，可传 `skipProbe: true` 直接打开，
   * 或在页面加载时提前调用 `probeWhitefieldLocal()` 缓存状态。
   */
  async function openWhitefield(options) {
    const opts = options || {};
    const targetUrl = buildWhitefieldUrl(opts);

    if (!opts.skipProbe) {
      const health = await probeWhitefieldLocal({
        baseUrl: opts.baseUrl,
        timeoutMs: opts.timeoutMs,
      });
      if (!health.running) {
        if (typeof opts.onNotRunning === "function") {
          opts.onNotRunning(health);
        }
        return { opened: false, url: targetUrl, health };
      }
    }

    const targetWindow = opts.targetWindow || "_blank";
    if (targetWindow === "_self") {
      window.location.assign(targetUrl);
    } else {
      window.open(targetUrl, targetWindow, "noopener,noreferrer");
    }
    return { opened: true, url: targetUrl };
  }

  const api = {
    DEFAULT_LOCAL_URL,
    probeWhitefieldLocal,
    buildWhitefieldUrl,
    openWhitefield,
  };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
  if (globalScope) {
    globalScope.WhitefieldLauncher = api;
  }
})(typeof window !== "undefined" ? window : globalThis);
