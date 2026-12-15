import {
  AuthOrchestrationOperateScope,
  AuthOrchestrationReadScope,
  AuthStandardClientScopes,
  ProjectId,
} from "@t3tools/contracts";
import * as ByteSize from "effect/ByteSize";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Cookies from "effect/http/Cookies";
import { HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http";
import * as HttpIncomingMessage from "effect/http/HttpIncomingMessage";

import * as EnvironmentAuth from "../auth/EnvironmentAuth.ts";
import * as SessionStore from "../auth/SessionStore.ts";
import {
  failEnvironmentAuthInvalid,
  failEnvironmentInternal,
  failEnvironmentScopeRequired,
} from "../auth/http.ts";
import * as ServerConfig from "../config.ts";
import * as ProjectStore from "../orchestration-v2/ProjectStore.ts";
import { requestUrl } from "../requestUrl.ts";
import packageJson from "../../package.json" with { type: "json" };
import {
  deleteWhitefieldReportSync,
  getWhitefieldReportSync,
  listWhitefieldReportsSync,
  saveWhitefieldReportSync,
  type WhitefieldReportSceneId,
} from "./ReportArchiveService.ts";
import { getWhitefieldProjectContextSync } from "./WhitefieldProjectContextService.ts";
import {
  authenticateWhitefieldPassword,
  getWhitefieldAuthPublicConfig,
  isWhitefieldLocalAutoAuthEnabled,
  isWhitefieldLocalMode,
  isWhitefieldSsoTrusted,
  resolveWhitefieldLocalIdentity,
  resolveWhitefieldPortalCorsOrigin,
  verifyWhitefieldProxySecret,
} from "./WhitefieldAuthService.ts";

const HEALTH_PATH = "/api/whitefield/health";
const REPORTS_BASE_PATH = "/api/whitefield/reports";
const REPORTS_ITEM_PATH = "/api/whitefield/reports/:reportId";
const PROJECT_CONTEXT_PATH = "/api/whitefield/project-context";
const AUTH_CONFIG_PATH = "/api/whitefield/auth/config";
const AUTH_LOGIN_PATH = "/api/whitefield/auth/login";
const AUTH_LOCAL_PATH = "/api/whitefield/auth/local";
const AUTH_SSO_PATH = "/api/whitefield/auth/sso";
const AUTH_LOGOUT_PATH = "/api/whitefield/auth/logout";

const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "::1"]);

const MAX_REPORT_BODY_BYTES = 1024 * 1024;
const MAX_AUTH_BODY_BYTES = 16 * 1024;
const NO_STORE_HEADERS = { "cache-control": "no-store" } as const;

const WhitefieldSceneIdSchema = Schema.Literals([
  "chat",
  "design-review",
  "code-analysis",
  "unit-test",
]);

const WhitefieldReportSourceSchema = Schema.Literals(["manual", "thread", "auto"]);

const SaveReportPayloadSchema = Schema.Struct({
  id: Schema.optionalKey(Schema.String),
  environmentId: Schema.optionalKey(Schema.NullOr(Schema.String)),
  threadId: Schema.optionalKey(Schema.NullOr(Schema.String)),
  sceneId: WhitefieldSceneIdSchema,
  title: Schema.optionalKey(Schema.String),
  source: Schema.optionalKey(WhitefieldReportSourceSchema),
  markdown: Schema.String,
});

const LoginPayloadSchema = Schema.Struct({
  username: Schema.String,
  password: Schema.String,
});

const decodeSaveReportPayload = Schema.decodeUnknownOption(SaveReportPayloadSchema);
const decodeLoginPayload = Schema.decodeUnknownOption(LoginPayloadSchema);

const sessionCookieOptions = (request: HttpServerRequest.HttpServerRequest) => ({
  httpOnly: true,
  path: "/",
  sameSite: "lax" as const,
  secure: Option.exists(requestUrl(request), (url) => url.protocol === "https:"),
});

const issueWhitefieldBrowserSessionResponse = Effect.fnUntraced(function* (input: {
  readonly request: HttpServerRequest.HttpServerRequest;
  readonly username: string;
  readonly displayName: string;
}) {
  const sessions = yield* SessionStore.SessionStore;
  const issued = yield* sessions
    .issue({
      subject: `whitefield:${input.username}`,
      method: "browser-session-cookie",
      scopes: AuthStandardClientScopes,
      client: {
        label: `白域 Web (${input.displayName})`,
        deviceType: "desktop",
      },
    })
    .pipe(Effect.option);

  if (Option.isNone(issued)) {
    return HttpServerResponse.jsonUnsafe(
      { error: "Failed to issue browser session" },
      { status: 500, headers: NO_STORE_HEADERS },
    );
  }

  const cookies = yield* Effect.fromResult(
    Cookies.set(Cookies.empty, sessions.cookieName, issued.value.token, {
      ...sessionCookieOptions(input.request),
      expires: DateTime.toDate(issued.value.expiresAt),
    }),
  ).pipe(Effect.option);

  if (Option.isNone(cookies)) {
    return HttpServerResponse.jsonUnsafe(
      { error: "Failed to encode session cookie" },
      { status: 500, headers: NO_STORE_HEADERS },
    );
  }

  return HttpServerResponse.mergeCookies(
    HttpServerResponse.jsonUnsafe(
      {
        authenticated: true,
        user: { username: input.username, displayName: input.displayName },
      },
      { headers: NO_STORE_HEADERS },
    ),
    cookies.value,
  );
});

const authenticateScope = Effect.fnUntraced(function* (
  scope: typeof AuthOrchestrationReadScope | typeof AuthOrchestrationOperateScope,
) {
  const request = yield* HttpServerRequest.HttpServerRequest;
  const serverAuth = yield* EnvironmentAuth.EnvironmentAuth;
  const session = yield* serverAuth.authenticateHttpRequest(request).pipe(
    Effect.catchIf(EnvironmentAuth.isServerAuthCredentialError, (error) =>
      failEnvironmentAuthInvalid(
        EnvironmentAuth.serverAuthCredentialReason(error),
        EnvironmentAuth.serverAuthDpopFailureReason(error),
      ),
    ),
    Effect.catchIf(EnvironmentAuth.isServerAuthInternalError, (error) =>
      failEnvironmentInternal("internal_error", error),
    ),
  );
  if (!session.scopes.includes(scope)) {
    return yield* failEnvironmentScopeRequired(scope);
  }
});

function parseSceneIdParam(value: string | null): WhitefieldReportSceneId | undefined {
  if (
    value === "chat" ||
    value === "design-review" ||
    value === "code-analysis" ||
    value === "unit-test"
  ) {
    return value;
  }
  return undefined;
}

function extractReportIdFromRequest(request: HttpServerRequest.HttpServerRequest): string {
  const url = Option.getOrUndefined(requestUrl(request));
  const pathname = url?.pathname ?? "";
  const prefix = `${REPORTS_BASE_PATH}/`;
  if (!pathname.startsWith(prefix)) return "";
  try {
    return decodeURIComponent(pathname.slice(prefix.length));
  } catch {
    return "";
  }
}

function isLoopbackHostName(hostname: string): boolean {
  const normalized = hostname
    .trim()
    .toLowerCase()
    .replace(/^\[(.*)\]$/, "$1");
  return LOOPBACK_HOSTS.has(normalized);
}

function isSameOriginLocalRequest(
  request: HttpServerRequest.HttpServerRequest,
  config: ServerConfig.ServerConfig["Service"],
): boolean {
  const secFetchSite = request.headers["sec-fetch-site"];
  if (
    typeof secFetchSite === "string" &&
    secFetchSite.trim().length > 0 &&
    secFetchSite !== "same-origin" &&
    secFetchSite !== "none"
  ) {
    return false;
  }

  const originHeader = request.headers.origin;
  if (typeof originHeader !== "string" || originHeader.trim().length === 0) {
    return true;
  }

  let parsedOrigin: URL;
  try {
    parsedOrigin = new URL(originHeader);
  } catch {
    return false;
  }
  if (!isLoopbackHostName(parsedOrigin.hostname)) {
    return false;
  }

  const hostHeader = typeof request.headers.host === "string" ? request.headers.host.trim() : "";
  if (hostHeader && parsedOrigin.host.toLowerCase() === hostHeader.toLowerCase()) {
    return true;
  }
  if (config.devUrl && parsedOrigin.origin.toLowerCase() === config.devUrl.origin.toLowerCase()) {
    return true;
  }
  return false;
}

function buildHealthCorsHeaders(allowedOrigin: string): Record<string, string> {
  return {
    ...NO_STORE_HEADERS,
    vary: "Origin, Access-Control-Request-Private-Network",
    "access-control-allow-origin": allowedOrigin,
    "access-control-allow-methods": "GET, OPTIONS",
    "access-control-allow-headers": "content-type",
    "access-control-allow-private-network": "true",
    "access-control-max-age": "600",
  };
}

const healthOptionsRoute = HttpRouter.add(
  "OPTIONS",
  HEALTH_PATH,
  Effect.gen(function* () {
    const request = yield* HttpServerRequest.HttpServerRequest;
    const originHeader =
      typeof request.headers.origin === "string" ? request.headers.origin : undefined;
    const allowedOrigin = resolveWhitefieldPortalCorsOrigin(originHeader);
    if (allowedOrigin === null) {
      return HttpServerResponse.empty({ status: 403, headers: NO_STORE_HEADERS });
    }
    return HttpServerResponse.empty({
      status: 204,
      headers: buildHealthCorsHeaders(allowedOrigin),
    });
  }),
);

const healthGetRoute = HttpRouter.add(
  "GET",
  HEALTH_PATH,
  Effect.gen(function* () {
    const request = yield* HttpServerRequest.HttpServerRequest;
    const config = yield* ServerConfig.ServerConfig;
    const originHeader =
      typeof request.headers.origin === "string" ? request.headers.origin : undefined;
    const allowedOrigin = resolveWhitefieldPortalCorsOrigin(originHeader);
    if (allowedOrigin === null) {
      return HttpServerResponse.jsonUnsafe(
        { ok: false, error: "origin_not_allowed" },
        { status: 403, headers: NO_STORE_HEADERS },
      );
    }

    const host = config.host && config.host !== "0.0.0.0" ? config.host : "127.0.0.1";
    const localMode = isWhitefieldLocalMode(config.host);
    const localAutoAuthEnabled = isWhitefieldLocalAutoAuthEnabled(config.host);

    return HttpServerResponse.jsonUnsafe(
      {
        ok: true,
        app: "whitefield",
        version: packageJson.version,
        localMode,
        localAutoAuthEnabled,
        port: config.port,
        url: `http://${host}:${config.port}`,
      },
      { headers: buildHealthCorsHeaders(allowedOrigin) },
    );
  }),
);

const authConfigRoute = HttpRouter.add(
  "GET",
  AUTH_CONFIG_PATH,
  Effect.gen(function* () {
    const config = yield* ServerConfig.ServerConfig;
    return HttpServerResponse.jsonUnsafe(
      getWhitefieldAuthPublicConfig(config.stateDir, process.env, config.host),
      {
        headers: NO_STORE_HEADERS,
      },
    );
  }),
);

const authLocalRoute = HttpRouter.add(
  "POST",
  AUTH_LOCAL_PATH,
  Effect.gen(function* () {
    const request = yield* HttpServerRequest.HttpServerRequest;
    const config = yield* ServerConfig.ServerConfig;
    if (!isWhitefieldLocalAutoAuthEnabled(config.host)) {
      return HttpServerResponse.jsonUnsafe(
        {
          error: "local_auto_auth_disabled",
          message: "当前环境未开启本机免密进入，请使用账号密码或企业 SSO 登录。",
        },
        { status: 403, headers: NO_STORE_HEADERS },
      );
    }

    if (!isSameOriginLocalRequest(request, config)) {
      return HttpServerResponse.jsonUnsafe(
        {
          error: "cross_origin_forbidden",
          message: "本机免密进入仅允许从本机白域页面同源发起。",
        },
        { status: 403, headers: NO_STORE_HEADERS },
      );
    }

    const identity = resolveWhitefieldLocalIdentity();
    return yield* issueWhitefieldBrowserSessionResponse({
      request,
      username: identity.username,
      displayName: identity.displayName,
    });
  }),
);

const authLoginRoute = HttpRouter.add(
  "POST",
  AUTH_LOGIN_PATH,
  Effect.gen(function* () {
    const request = yield* HttpServerRequest.HttpServerRequest;
    const config = yield* ServerConfig.ServerConfig;

    const rawBody = yield* request.json.pipe(
      Effect.provideService(HttpIncomingMessage.MaxBodySize, ByteSize.bytes(MAX_AUTH_BODY_BYTES)),
      Effect.option,
    );
    const decoded = Option.isSome(rawBody) ? decodeLoginPayload(rawBody.value) : Option.none();
    if (Option.isNone(decoded)) {
      return HttpServerResponse.jsonUnsafe(
        { error: "invalid_request", message: "请输入账号和密码。" },
        { status: 400, headers: NO_STORE_HEADERS },
      );
    }

    const result = authenticateWhitefieldPassword(
      config.stateDir,
      decoded.value.username,
      decoded.value.password,
    );
    if (!result.ok) {
      const status = result.reason === "rate_limited" ? 429 : 401;
      const message =
        result.reason === "rate_limited"
          ? "登录尝试过于频繁，请 1 分钟后再试。"
          : result.reason === "password_login_disabled"
            ? "当前环境未开启账号密码登录，请联系管理员或使用企业 SSO。"
            : "账号或密码错误。";
      return HttpServerResponse.jsonUnsafe(
        { error: result.reason, message },
        { status, headers: NO_STORE_HEADERS },
      );
    }

    return yield* issueWhitefieldBrowserSessionResponse({
      request,
      username: result.username,
      displayName: result.displayName,
    });
  }),
);

const authSsoRoute = HttpRouter.add(
  "POST",
  AUTH_SSO_PATH,
  Effect.gen(function* () {
    const request = yield* HttpServerRequest.HttpServerRequest;
    if (!isWhitefieldSsoTrusted()) {
      return HttpServerResponse.jsonUnsafe(
        { error: "sso_disabled", message: "当前环境未启用企业 SSO 网关头认证。" },
        { status: 403, headers: NO_STORE_HEADERS },
      );
    }

    const proxySecretHeader = request.headers["x-whitefield-proxy-secret"];
    if (
      !verifyWhitefieldProxySecret(
        typeof proxySecretHeader === "string" ? proxySecretHeader : undefined,
      )
    ) {
      return HttpServerResponse.jsonUnsafe(
        { error: "sso_proxy_untrusted", message: "网关代理校验失败，请通过白域统一入口访问。" },
        { status: 403, headers: NO_STORE_HEADERS },
      );
    }

    const emailHeader = request.headers["x-auth-request-email"];
    const userHeader = request.headers["x-auth-request-user"];
    const identity = (
      (typeof emailHeader === "string" ? emailHeader : "") ||
      (typeof userHeader === "string" ? userHeader : "")
    ).trim();

    if (!identity) {
      return HttpServerResponse.jsonUnsafe(
        {
          error: "sso_identity_missing",
          message: "未检测到企业 SSO 身份头，请先通过企业门户登录。",
        },
        { status: 401, headers: NO_STORE_HEADERS },
      );
    }

    return yield* issueWhitefieldBrowserSessionResponse({
      request,
      username: identity,
      displayName: identity,
    });
  }),
);

const authLogoutRoute = HttpRouter.add(
  "POST",
  AUTH_LOGOUT_PATH,
  Effect.gen(function* () {
    const request = yield* HttpServerRequest.HttpServerRequest;
    const serverAuth = yield* EnvironmentAuth.EnvironmentAuth;
    const sessions = yield* SessionStore.SessionStore;

    const current = yield* serverAuth.authenticateHttpRequest(request).pipe(Effect.option);
    if (Option.isSome(current)) {
      yield* serverAuth.revokeSession(current.value.sessionId).pipe(Effect.ignore);
    }

    const expired = yield* Effect.fromResult(
      Cookies.expireCookie(Cookies.empty, sessions.cookieName, sessionCookieOptions(request)),
    ).pipe(Effect.option);

    const response = HttpServerResponse.jsonUnsafe(
      { loggedOut: true },
      { headers: NO_STORE_HEADERS },
    );
    return Option.isSome(expired)
      ? HttpServerResponse.mergeCookies(response, expired.value)
      : response;
  }),
);

const listReportsRoute = HttpRouter.add(
  "GET",
  REPORTS_BASE_PATH,
  Effect.gen(function* () {
    yield* authenticateScope(AuthOrchestrationReadScope);
    const request = yield* HttpServerRequest.HttpServerRequest;
    const config = yield* ServerConfig.ServerConfig;
    const url = Option.getOrUndefined(requestUrl(request));
    const environmentId = url?.searchParams.get("environmentId")?.trim() || undefined;
    const sceneId = parseSceneIdParam(url?.searchParams.get("sceneId") ?? null);
    const threadId = url?.searchParams.get("threadId")?.trim() || undefined;
    const reports = listWhitefieldReportsSync(config.stateDir, {
      ...(environmentId ? { environmentId } : {}),
      ...(sceneId ? { sceneId } : {}),
      ...(threadId ? { threadId } : {}),
    });
    return HttpServerResponse.jsonUnsafe({ reports }, { headers: NO_STORE_HEADERS });
  }),
);

const createReportRoute = HttpRouter.add(
  "POST",
  REPORTS_BASE_PATH,
  Effect.gen(function* () {
    yield* authenticateScope(AuthOrchestrationOperateScope);
    const request = yield* HttpServerRequest.HttpServerRequest;
    const config = yield* ServerConfig.ServerConfig;

    const rawBody = yield* request.json.pipe(
      Effect.provideService(HttpIncomingMessage.MaxBodySize, ByteSize.bytes(MAX_REPORT_BODY_BYTES)),
      Effect.option,
    );
    const decoded = Option.isSome(rawBody) ? decodeSaveReportPayload(rawBody.value) : Option.none();
    if (Option.isNone(decoded) || decoded.value.markdown.trim().length === 0) {
      return HttpServerResponse.jsonUnsafe(
        { error: "Invalid report payload" },
        { status: 400, headers: NO_STORE_HEADERS },
      );
    }

    const saved = yield* Effect.try({
      try: () => saveWhitefieldReportSync(config.stateDir, decoded.value),
      catch: (error) => String(error),
    }).pipe(Effect.option);

    if (Option.isNone(saved)) {
      return HttpServerResponse.jsonUnsafe(
        { error: "Failed to save report" },
        { status: 400, headers: NO_STORE_HEADERS },
      );
    }
    return HttpServerResponse.jsonUnsafe(
      { report: saved.value },
      { status: 201, headers: NO_STORE_HEADERS },
    );
  }),
);

const getReportRoute = HttpRouter.add(
  "GET",
  REPORTS_ITEM_PATH,
  Effect.gen(function* () {
    yield* authenticateScope(AuthOrchestrationReadScope);
    const request = yield* HttpServerRequest.HttpServerRequest;
    const config = yield* ServerConfig.ServerConfig;
    const reportId = extractReportIdFromRequest(request);

    const loaded = yield* Effect.try({
      try: () => getWhitefieldReportSync(config.stateDir, reportId),
      catch: () => null,
    }).pipe(Effect.orElseSucceed(() => null));

    if (!loaded) {
      return HttpServerResponse.jsonUnsafe(
        { error: "Report not found" },
        { status: 404, headers: NO_STORE_HEADERS },
      );
    }

    const url = Option.getOrUndefined(requestUrl(request));
    if (url?.searchParams.get("format") === "markdown") {
      return HttpServerResponse.text(loaded.markdown, {
        contentType: "text/markdown; charset=utf-8",
        headers: {
          ...NO_STORE_HEADERS,
          "content-disposition": `attachment; filename="${loaded.id}.md"`,
        },
      });
    }

    return HttpServerResponse.jsonUnsafe({ report: loaded }, { headers: NO_STORE_HEADERS });
  }),
);

const deleteReportRoute = HttpRouter.add(
  "DELETE",
  REPORTS_ITEM_PATH,
  Effect.gen(function* () {
    yield* authenticateScope(AuthOrchestrationOperateScope);
    const request = yield* HttpServerRequest.HttpServerRequest;
    const config = yield* ServerConfig.ServerConfig;
    const reportId = extractReportIdFromRequest(request);

    const deleted = yield* Effect.try({
      try: () => deleteWhitefieldReportSync(config.stateDir, reportId),
      catch: () => false,
    }).pipe(Effect.orElseSucceed(() => false));

    if (!deleted) {
      return HttpServerResponse.jsonUnsafe(
        { error: "Report not found" },
        { status: 404, headers: NO_STORE_HEADERS },
      );
    }
    return HttpServerResponse.jsonUnsafe({ deleted: true }, { headers: NO_STORE_HEADERS });
  }),
);

const projectContextRoute = HttpRouter.add(
  "GET",
  PROJECT_CONTEXT_PATH,
  Effect.gen(function* () {
    yield* authenticateScope(AuthOrchestrationReadScope);
    const request = yield* HttpServerRequest.HttpServerRequest;
    const projects = yield* ProjectStore.ProjectStoreV2;
    const url = Option.getOrUndefined(requestUrl(request));
    const projectIdParam = url?.searchParams.get("projectId")?.trim() ?? "";
    const limitParam = Number.parseInt(url?.searchParams.get("limit") ?? "20", 10);
    if (!projectIdParam) {
      return HttpServerResponse.jsonUnsafe(
        { commits: [], docs: [] },
        { status: 200, headers: NO_STORE_HEADERS },
      );
    }
    const project = yield* projects
      .get(ProjectId.make(projectIdParam))
      .pipe(Effect.orElseSucceed(() => Option.none()));
    if (Option.isNone(project)) {
      return HttpServerResponse.jsonUnsafe(
        { commits: [], docs: [] },
        { status: 200, headers: NO_STORE_HEADERS },
      );
    }
    const context = getWhitefieldProjectContextSync(
      project.value.workspaceRoot,
      Number.isFinite(limitParam) ? limitParam : 20,
    );
    if (!context) {
      return HttpServerResponse.jsonUnsafe(
        { commits: [], docs: [] },
        { status: 200, headers: NO_STORE_HEADERS },
      );
    }
    return HttpServerResponse.jsonUnsafe(context, { headers: NO_STORE_HEADERS });
  }),
);

export const layer = Layer.mergeAll(
  healthOptionsRoute,
  healthGetRoute,
  authConfigRoute,
  authLoginRoute,
  authLocalRoute,
  authSsoRoute,
  authLogoutRoute,
  listReportsRoute,
  createReportRoute,
  getReportRoute,
  deleteReportRoute,
  projectContextRoute,
);
