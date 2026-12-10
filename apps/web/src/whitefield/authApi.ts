/* oxlint-disable t3code/no-untranslated-copy -- 白域 internal Chinese auth messages */
export interface WhitefieldAuthPublicConfig {
  readonly passwordLoginEnabled: boolean;
  readonly ssoEnabled: boolean;
  readonly localMode: boolean;
  readonly localAutoAuthEnabled: boolean;
  readonly localUserDisplayName: string | null;
  readonly devDefaultAccountHint: string | null;
}

export type WhitefieldAuthActionResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly message: string };

export async function fetchWhitefieldAuthConfig(): Promise<WhitefieldAuthPublicConfig> {
  const response = await fetch("/api/whitefield/auth/config", {
    method: "GET",
    credentials: "include",
  }).catch(() => null);
  if (!response?.ok) {
    return {
      passwordLoginEnabled: true,
      ssoEnabled: false,
      localMode: false,
      localAutoAuthEnabled: false,
      localUserDisplayName: null,
      devDefaultAccountHint: null,
    };
  }
  return (await response.json()) as WhitefieldAuthPublicConfig;
}

export async function loginWithWhitefieldLocal(): Promise<WhitefieldAuthActionResult> {
  const response = await fetch("/api/whitefield/auth/local", {
    method: "POST",
    credentials: "include",
  }).catch(() => null);

  if (!response) {
    return { ok: false, message: "无法连接到本机白域服务，请确认本地服务已启动。" };
  }
  if (response.ok) {
    return { ok: true };
  }
  const payload = (await response.json().catch(() => null)) as { message?: string } | null;
  return {
    ok: false,
    message: payload?.message || "本机免密进入失败，请改用账号密码或配对码登录。",
  };
}

export async function loginWithWhitefieldPassword(
  username: string,
  password: string,
): Promise<WhitefieldAuthActionResult> {
  const response = await fetch("/api/whitefield/auth/login", {
    method: "POST",
    credentials: "include",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ username, password }),
  }).catch(() => null);

  if (!response) {
    return { ok: false, message: "无法连接到白域服务端，请检查服务是否已启动。" };
  }
  if (response.ok) {
    return { ok: true };
  }
  const payload = (await response.json().catch(() => null)) as { message?: string } | null;
  return { ok: false, message: payload?.message || "登录失败，请检查账号和密码。" };
}

export async function loginWithWhitefieldSso(): Promise<WhitefieldAuthActionResult> {
  const response = await fetch("/api/whitefield/auth/sso", {
    method: "POST",
    credentials: "include",
  }).catch(() => null);

  if (!response) {
    return { ok: false, message: "无法连接到白域服务端。" };
  }
  if (response.ok) {
    return { ok: true };
  }
  const payload = (await response.json().catch(() => null)) as { message?: string } | null;
  return { ok: false, message: payload?.message || "企业 SSO 登录失败。" };
}

export async function logoutWhitefield(): Promise<void> {
  await fetch("/api/whitefield/auth/logout", {
    method: "POST",
    credentials: "include",
  }).catch(() => null);
}
