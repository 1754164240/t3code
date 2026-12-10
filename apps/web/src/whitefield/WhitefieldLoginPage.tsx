/* oxlint-disable t3code/no-untranslated-copy -- 白域 internal Chinese login page */
import { KeyRoundIcon, LaptopIcon, LogInIcon, ShieldCheckIcon } from "lucide-react";
import { type ComponentProps, useEffect, useState } from "react";

import { PairingRouteSurface } from "../components/auth/PairingRouteSurface";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { StandalonePage, StandalonePageHeader } from "../components/ui/standalone-page";
import {
  fetchWhitefieldAuthConfig,
  loginWithWhitefieldLocal,
  loginWithWhitefieldPassword,
  loginWithWhitefieldSso,
  type WhitefieldAuthPublicConfig,
} from "./authApi";

const LOGIN_COPY = {
  context: "研发与测试工作台",
  title: "登录白域 Web 平台",
  localTitle: "本机白域工作台",
  description: "输入你的测试/研发账号和密码即可进入白域工作台，开始设计评审、代码分析与单元测试。",
  localDescription: "当前服务运行在你的本机环境，项目、会话与单测执行均与同事完全隔离。",
  localAutoEntering: "正在自动连接本机白域工作台…",
  localEnterButton: "一键进入本机工作台",
  localUserPrefix: "本机用户：",
  usernameLabel: "账号",
  usernamePlaceholder: "请输入用户名",
  passwordLabel: "密码",
  passwordPlaceholder: "请输入密码",
  submit: "登录",
  submitting: "登录中…",
  ssoButton: "使用企业 SSO 一键登录",
  switchToPair: "高级：使用配对码登录",
  switchToPassword: "返回白域登录",
  devHintPrefix: "当前为本地测试模式，默认体验账号：",
  emptyFields: "请输入账号和密码。",
  disabledNotice: "当前环境已关闭账号密码登录，请使用本机免密进入、企业 SSO 或配对码登录。",
} as const;

export function WhitefieldLoginPage({
  auth,
  onAuthenticated,
  initialErrorMessage,
}: {
  readonly auth: ComponentProps<typeof PairingRouteSurface>["auth"];
  readonly onAuthenticated: () => void;
  readonly initialErrorMessage?: string;
}) {
  const [config, setConfig] = useState<WhitefieldAuthPublicConfig | null>(null);
  const [usePairingFallback, setUsePairingFallback] = useState(false);
  const [autoEnteringLocal, setAutoEnteringLocal] = useState(false);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(initialErrorMessage ?? null);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- loads login mode capabilities and completes automatic local/SSO handoff on mount
  useEffect(() => {
    let active = true;
    const explicitLogout =
      typeof window !== "undefined" &&
      new URLSearchParams(window.location.search).get("loggedOut") === "1";

    void fetchWhitefieldAuthConfig().then(async (loaded) => {
      if (!active) return;
      setConfig(loaded);

      if (loaded.localAutoAuthEnabled && !initialErrorMessage && !explicitLogout) {
        setAutoEnteringLocal(true);
        const localResult = await loginWithWhitefieldLocal();
        if (!active) return;
        if (localResult.ok) {
          onAuthenticated();
          return;
        }
        setAutoEnteringLocal(false);
        setErrorMessage(localResult.message);
        return;
      }

      if (loaded.ssoEnabled && !initialErrorMessage && !explicitLogout) {
        const ssoResult = await loginWithWhitefieldSso();
        if (active && ssoResult.ok) {
          onAuthenticated();
        }
      }
    });
    return () => {
      active = false;
    };
  }, [initialErrorMessage, onAuthenticated]);

  if (usePairingFallback) {
    return (
      <div className="relative h-full">
        <PairingRouteSurface
          auth={auth}
          onAuthenticated={onAuthenticated}
          {...(initialErrorMessage ? { initialErrorMessage } : {})}
        />
        <div className="fixed right-4 bottom-4 z-20">
          <Button size="sm" variant="outline" onClick={() => setUsePairingFallback(false)}>
            {LOGIN_COPY.switchToPassword}
          </Button>
        </div>
      </div>
    );
  }

  const handlePasswordSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!username.trim() || !password) {
      setErrorMessage(LOGIN_COPY.emptyFields);
      return;
    }
    setSubmitting(true);
    setErrorMessage(null);
    const result = await loginWithWhitefieldPassword(username.trim(), password);
    setSubmitting(false);
    if (!result.ok) {
      setErrorMessage(result.message);
      return;
    }
    onAuthenticated();
  };

  const handleSsoLogin = async () => {
    setSubmitting(true);
    setErrorMessage(null);
    const result = await loginWithWhitefieldSso();
    setSubmitting(false);
    if (!result.ok) {
      setErrorMessage(result.message);
      return;
    }
    onAuthenticated();
  };

  const handleLocalLogin = async () => {
    setSubmitting(true);
    setErrorMessage(null);
    const result = await loginWithWhitefieldLocal();
    setSubmitting(false);
    if (!result.ok) {
      setErrorMessage(result.message);
      return;
    }
    onAuthenticated();
  };

  if (autoEnteringLocal) {
    return (
      <StandalonePage>
        <StandalonePageHeader
          context={LOGIN_COPY.context}
          title={LOGIN_COPY.localTitle}
          description={LOGIN_COPY.localAutoEntering}
        />
      </StandalonePage>
    );
  }

  return (
    <StandalonePage>
      <StandalonePageHeader
        context={LOGIN_COPY.context}
        title={config?.localMode ? LOGIN_COPY.localTitle : LOGIN_COPY.title}
        description={config?.localMode ? LOGIN_COPY.localDescription : LOGIN_COPY.description}
      />

      {config?.localAutoAuthEnabled ? (
        <div className="mt-6 flex flex-col gap-3 rounded-lg border border-border bg-muted/30 p-4">
          {config.localUserDisplayName ? (
            <p className="text-xs text-muted-foreground">
              {LOGIN_COPY.localUserPrefix}
              <span className="font-medium text-foreground">{config.localUserDisplayName}</span>
            </p>
          ) : null}
          {errorMessage ? <p className="text-xs text-destructive">{errorMessage}</p> : null}
          <Button type="button" disabled={submitting} onClick={() => void handleLocalLogin()}>
            <LaptopIcon className="size-4" aria-hidden />
            {submitting ? LOGIN_COPY.submitting : LOGIN_COPY.localEnterButton}
          </Button>
        </div>
      ) : null}

      {config?.devDefaultAccountHint ? (
        <div className="mt-4 rounded-lg border border-border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
          {LOGIN_COPY.devHintPrefix}
          <code className="font-mono font-medium text-foreground">
            {config.devDefaultAccountHint}
          </code>
        </div>
      ) : null}

      {(config === null || config.passwordLoginEnabled) && !config?.localAutoAuthEnabled ? (
        <form
          className="mt-6 flex flex-col gap-4"
          onSubmit={(event) => void handlePasswordSubmit(event)}
        >
          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-medium text-muted-foreground" htmlFor="wf-login-user">
              {LOGIN_COPY.usernameLabel}
            </label>
            <Input
              id="wf-login-user"
              autoComplete="username"
              autoFocus
              placeholder={LOGIN_COPY.usernamePlaceholder}
              value={username}
              onChange={(event) => {
                setUsername(event.target.value);
                if (errorMessage) setErrorMessage(null);
              }}
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-medium text-muted-foreground" htmlFor="wf-login-pass">
              {LOGIN_COPY.passwordLabel}
            </label>
            <Input
              id="wf-login-pass"
              type="password"
              autoComplete="current-password"
              placeholder={LOGIN_COPY.passwordPlaceholder}
              value={password}
              onChange={(event) => {
                setPassword(event.target.value);
                if (errorMessage) setErrorMessage(null);
              }}
            />
          </div>

          {errorMessage ? <p className="text-xs text-destructive">{errorMessage}</p> : null}

          <Button type="submit" disabled={submitting}>
            <LogInIcon className="size-4" aria-hidden />
            {submitting ? LOGIN_COPY.submitting : LOGIN_COPY.submit}
          </Button>
        </form>
      ) : !config?.localAutoAuthEnabled ? (
        <p className="mt-6 text-xs text-muted-foreground">{LOGIN_COPY.disabledNotice}</p>
      ) : null}

      {config?.ssoEnabled ? (
        <div className="mt-4 flex flex-col gap-2">
          <Button
            type="button"
            variant="outline"
            disabled={submitting}
            onClick={() => void handleSsoLogin()}
          >
            <ShieldCheckIcon className="size-4" aria-hidden />
            {LOGIN_COPY.ssoButton}
          </Button>
        </div>
      ) : null}

      <div className="mt-6 flex justify-end border-t border-border pt-4">
        <Button type="button" size="xs" variant="ghost" onClick={() => setUsePairingFallback(true)}>
          <KeyRoundIcon className="size-3.5" aria-hidden />
          {LOGIN_COPY.switchToPair}
        </Button>
      </div>
    </StandalonePage>
  );
}
