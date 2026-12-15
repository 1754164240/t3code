/* oxlint-disable t3code/no-untranslated-copy -- 白域 internal Chinese workspace copy */
import { scopeProjectRef } from "@t3tools/client-runtime/environment";
import { Link, useNavigate } from "@tanstack/react-router";
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  FileSearchIcon,
  FileUpIcon,
  FlaskConicalIcon,
  GitCompareArrowsIcon,
  LaptopIcon,
  LogOutIcon,
  MessageSquareIcon,
  WorkflowIcon,
  XIcon,
} from "lucide-react";
import { useEffect, useState } from "react";

import { NoProjectsHero } from "../components/NoProjectsHero";
import { sortScopedProjectsForSidebar } from "../components/Sidebar.logic";
import { Badge } from "../components/ui/badge";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { SidebarInset } from "../components/ui/sidebar";
import { Textarea } from "../components/ui/textarea";
import { WorkspacePageHeader } from "../components/WorkspacePageHeader";
import { isElectron } from "../env";
import { useNewThreadHandler } from "../hooks/useHandleNewThread";
import { workspaceAreaProps } from "../lib/workspaceFocus";
import {
  useAllEnvironmentShellsBootstrapped,
  useProjects,
  useVisibleThreadShells,
} from "../state/entities";
import { usePrimaryEnvironment } from "../state/environments";
import { useWorkflowEnvironmentIds } from "../components/workflows/useWorkflowEnvironmentIds";
import { logoutWhitefield } from "./authApi";
import {
  consumeWhitefieldPortalSceneLaunch,
  isWhitefieldEmbeddedInIframe,
  readWhitefieldPortalMeta,
} from "./portalContext";
import { WhitefieldMark } from "./WhitefieldMark";
import { WhitefieldReportsSection } from "./WhitefieldReportsSection";
import { fetchWhitefieldProjectContext, type WhitefieldProjectContext } from "./projectContextApi";
import {
  getDefaultSceneValues,
  getSceneDocContentKey,
  getWhitefieldScene,
  renderScenePrompt,
  validateSceneValues,
  WHITEFIELD_SCENES,
  type WhitefieldSceneId,
} from "./scenes";
import { readThreadSceneMap, recordThreadScene, resolveThreadScene } from "./threadSceneStore";

const HOME_COPY = {
  workspaceLabel: "白域工作台",
  subtitle: "AI 代码质量与测试工作台 · Claude Code / Codex · 企业 Skills & MCP",
  selectProject: "目标代码仓 / 项目",
  launchButton: "发起任务并进入会话",
  launching: "正在创建会话…",
  cancel: "返回场景总览",
  recentTitle: "最近任务与会话",
  filterAll: "全部",
  emptyThreads: "暂无会话记录，点击上方场景卡片即可发起任务。",
  worktreeHint: "将在独立 Worktree 中执行，避免污染主分支",
  startFailed: "创建会话失败，请重试。",
  workflowsLink: "持久化流程（闭环验证）",
  disconnectButton: "断开执行环境",
  envConnected: "本地环境：已连接",
  envConnecting: "本地环境：连接中…",
  envDisconnected: "本地环境：未连接",
  returnToPortalPrefix: "返回",
} as const;

function resolveConnectionBadge(
  phase: string | undefined,
  label: string | undefined,
): { readonly text: string; readonly variant: "secondary" | "outline" | "destructive" } {
  const suffix = label ? ` · ${label}` : "";
  if (phase === "connected") {
    return { text: `${HOME_COPY.envConnected}${suffix}`, variant: "secondary" };
  }
  if (phase === "connecting" || phase === "reconnecting") {
    return { text: `${HOME_COPY.envConnecting}${suffix}`, variant: "outline" };
  }
  return { text: `${HOME_COPY.envDisconnected}${suffix}`, variant: "destructive" };
}

function SceneIcon({ sceneId }: { readonly sceneId: WhitefieldSceneId }) {
  switch (sceneId) {
    case "chat":
      return <MessageSquareIcon className="size-5 text-whitefield" aria-hidden />;
    case "design-review":
      return <FileSearchIcon className="size-5 text-whitefield" aria-hidden />;
    case "code-analysis":
      return <GitCompareArrowsIcon className="size-5 text-whitefield" aria-hidden />;
    case "unit-test":
      return <FlaskConicalIcon className="size-5 text-whitefield" aria-hidden />;
  }
}

export function WhitefieldHome() {
  const projects = useProjects();
  const threads = useVisibleThreadShells();
  const bootstrapped = useAllEnvironmentShellsBootstrapped();
  const primaryEnvironment = usePrimaryEnvironment();
  const workflowEnvironmentIds = useWorkflowEnvironmentIds();
  const handleNewThread = useNewThreadHandler();
  const navigate = useNavigate();

  const activeProjects = sortScopedProjectsForSidebar(
    projects.filter((project) => project.archivedAt == null),
    threads,
    "updated_at",
  );

  const [initialPortalState] = useState(() => ({
    launch: consumeWhitefieldPortalSceneLaunch(),
    meta: readWhitefieldPortalMeta(),
    embeddedInIframe: isWhitefieldEmbeddedInIframe(),
  }));

  const [selectedSceneId, setSelectedSceneId] = useState<WhitefieldSceneId | null>(() => {
    const requested = initialPortalState.launch?.sceneId;
    return requested && requested !== "chat" ? requested : null;
  });
  const [selectedProjectKey, setSelectedProjectKey] = useState<string>("");
  const [formValues, setFormValues] = useState<Record<string, string>>(
    () => initialPortalState.launch?.values ?? {},
  );
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [sceneFilter, setSceneFilter] = useState<WhitefieldSceneId | "all">("all");
  const [projectContext, setProjectContext] = useState<{
    readonly projectId: string;
    readonly data: WhitefieldProjectContext;
  } | null>(null);

  const effectiveProject =
    activeProjects.find(
      (project) => `${project.environmentId}:${project.id}` === selectedProjectKey,
    ) ?? activeProjects[0];

  const activeProjectId = effectiveProject?.id ?? null;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- loads Git commits & project doc paths when scene form opens or selected project changes
  useEffect(() => {
    if (!selectedSceneId || !activeProjectId) return;
    let active = true;
    void fetchWhitefieldProjectContext(activeProjectId).then((data) => {
      if (!active) return;
      setProjectContext({ projectId: activeProjectId, data });
    });
    return () => {
      active = false;
    };
  }, [activeProjectId, selectedSceneId]);

  if (activeProjects.length === 0 || !effectiveProject) {
    return bootstrapped ? <NoProjectsHero /> : null;
  }

  const activeProjectContext: WhitefieldProjectContext =
    projectContext?.projectId === effectiveProject.id
      ? projectContext.data
      : { commits: [], docs: [] };

  const activeScene = selectedSceneId ? getWhitefieldScene(selectedSceneId) : null;
  const threadSceneMap = readThreadSceneMap();
  const activeEnvironmentId = primaryEnvironment?.environmentId ?? effectiveProject.environmentId;
  const environmentThreads = threads.filter(
    (thread) => thread.environmentId === activeEnvironmentId,
  );
  const recentThreads = environmentThreads
    .filter((thread) => {
      if (sceneFilter === "all") return true;
      return resolveThreadScene(threadSceneMap, thread.id, thread.environmentId) === sceneFilter;
    })
    .slice(0, 8);
  const connectionBadge = resolveConnectionBadge(
    primaryEnvironment?.connection.phase,
    primaryEnvironment?.label,
  );

  const contentArea = workspaceAreaProps("home", 1, HOME_COPY.workspaceLabel);

  const openChatImmediately = async () => {
    setSubmitting(true);
    setFormError(null);
    const projectRef = scopeProjectRef(effectiveProject.environmentId, effectiveProject.id);
    const opened = await handleNewThread(projectRef).catch(() => null);
    setSubmitting(false);
    if (!opened) {
      setFormError(HOME_COPY.startFailed);
      return;
    }
    recordThreadScene(opened.threadId, "chat", effectiveProject.environmentId);
  };

  const handleSelectScene = (sceneId: WhitefieldSceneId) => {
    setFormError(null);
    if (sceneId === "chat") {
      void openChatImmediately();
      return;
    }
    setSelectedSceneId(sceneId);
    setFormValues(getDefaultSceneValues(sceneId));
  };

  const handleFieldChange = (fieldId: string, value: string) => {
    setFormValues((prev) => {
      const next = { ...prev, [fieldId]: value };
      if (!value.trim()) {
        delete next[getSceneDocContentKey(fieldId)];
      }
      return next;
    });
    if (formError) setFormError(null);
  };

  const handleLocalDocUpload = async (fieldId: string, file: File | null) => {
    if (!file) return;
    const maxBytes = 32 * 1024;
    const raw = await file.text();
    const content =
      raw.length > maxBytes
        ? `${raw.slice(0, maxBytes)}\n\n...（文件内容超过 32KB，已截断；如需完整分析可在会话中直接上传附件）`
        : raw;
    setFormValues((prev) => ({
      ...prev,
      [fieldId]: file.name,
      [getSceneDocContentKey(fieldId)]: content,
    }));
    if (formError) setFormError(null);
  };

  const handleClearLocalDoc = (fieldId: string) => {
    setFormValues((prev) => {
      const next = { ...prev };
      delete next[getSceneDocContentKey(fieldId)];
      next[fieldId] = "";
      return next;
    });
  };

  const handleSubmitScene = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!activeScene) return;

    const validationError = validateSceneValues(activeScene.id, formValues);
    if (validationError) {
      setFormError(validationError);
      return;
    }

    setSubmitting(true);
    setFormError(null);
    const prompt = renderScenePrompt(activeScene.id, formValues);
    const projectRef = scopeProjectRef(effectiveProject.environmentId, effectiveProject.id);
    const opened = await handleNewThread(projectRef, {
      prompt,
      envMode: activeScene.defaultEnvMode,
    }).catch(() => null);
    setSubmitting(false);

    if (!opened) {
      setFormError(HOME_COPY.startFailed);
      return;
    }
    recordThreadScene(opened.threadId, activeScene.id, effectiveProject.environmentId);
  };

  const handleStartDefectWriteback = async (prompt: string) => {
    const projectRef = scopeProjectRef(effectiveProject.environmentId, effectiveProject.id);
    const opened = await handleNewThread(projectRef, { prompt }).catch(() => null);
    if (opened) {
      recordThreadScene(opened.threadId, "design-review", effectiveProject.environmentId);
    }
  };

  const handleLogout = async () => {
    await logoutWhitefield();
    window.location.assign("/pair?loggedOut=1");
  };

  return (
    <SidebarInset
      {...contentArea}
      role="main"
      className="h-dvh min-h-0 overflow-y-auto overscroll-y-none scrollbar-gutter-both"
    >
      {isElectron ? <WorkspacePageHeader electron /> : null}
      <div className="mx-auto flex w-full max-w-4xl flex-col gap-8 px-6 py-10">
        <header className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center gap-2.5">
              <WhitefieldMark className="size-7 text-whitefield" aria-hidden />
              <h1 className="text-2xl font-semibold tracking-tight">{HOME_COPY.workspaceLabel}</h1>
              <Badge variant={connectionBadge.variant}>
                <LaptopIcon className="size-3" aria-hidden />
                {connectionBadge.text}
              </Badge>
            </div>
            <p className="text-sm text-muted-foreground">{HOME_COPY.subtitle}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {!initialPortalState.embeddedInIframe && initialPortalState.meta?.returnUrl ? (
              <Button
                size="sm"
                variant="outline"
                render={<a href={initialPortalState.meta.returnUrl} rel="noopener noreferrer" />}
              >
                <ArrowLeftIcon className="size-4" aria-hidden />
                {HOME_COPY.returnToPortalPrefix}
                {initialPortalState.meta.portalName}
              </Button>
            ) : null}
            {workflowEnvironmentIds.length > 0 ? (
              <Button size="sm" variant="outline" render={<Link to="/workflows" />}>
                <WorkflowIcon className="size-4" aria-hidden />
                {HOME_COPY.workflowsLink}
              </Button>
            ) : null}
            {!initialPortalState.embeddedInIframe ? (
              <Button size="sm" variant="ghost" onClick={() => void handleLogout()}>
                <LogOutIcon className="size-4" aria-hidden />
                {HOME_COPY.disconnectButton}
              </Button>
            ) : null}
          </div>
        </header>

        <section className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {WHITEFIELD_SCENES.map((scene) => {
            const isSelected = selectedSceneId === scene.id;
            return (
              <button
                key={scene.id}
                type="button"
                disabled={submitting}
                onClick={() => handleSelectScene(scene.id)}
                className={`group flex flex-col gap-2 rounded-xl border p-4 text-left transition-colors hover:border-whitefield/60 hover:bg-accent/40 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset focus-visible:outline-hidden ${
                  isSelected ? "border-whitefield bg-accent/50" : "border-border bg-card"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <SceneIcon sceneId={scene.id} />
                    <span className="text-base font-medium">{scene.title}</span>
                  </div>
                  <Badge variant="outline">{scene.badge}</Badge>
                </div>
                <p className="text-xs leading-relaxed text-muted-foreground">{scene.subtitle}</p>
              </button>
            );
          })}
        </section>

        {activeScene ? (
          <section className="rounded-xl border border-border bg-card p-5">
            <div className="mb-4 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <SceneIcon sceneId={activeScene.id} />
                <h2 className="text-base font-semibold">{activeScene.title}</h2>
                {activeScene.defaultEnvMode === "worktree" ? (
                  <Badge variant="secondary">{HOME_COPY.worktreeHint}</Badge>
                ) : null}
              </div>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  setSelectedSceneId(null);
                  setFormError(null);
                }}
              >
                {HOME_COPY.cancel}
              </Button>
            </div>

            <form
              className="flex flex-col gap-4"
              onSubmit={(event) => void handleSubmitScene(event)}
            >
              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-medium text-muted-foreground" htmlFor="wf-project">
                  {HOME_COPY.selectProject}
                </label>
                <select
                  id="wf-project"
                  value={`${effectiveProject.environmentId}:${effectiveProject.id}`}
                  onChange={(event) => setSelectedProjectKey(event.target.value)}
                  className="h-9 rounded-md border border-input bg-background px-3 text-sm text-foreground outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
                >
                  {activeProjects.map((project) => (
                    <option
                      key={`${project.environmentId}:${project.id}`}
                      value={`${project.environmentId}:${project.id}`}
                    >
                      {project.title} ({project.workspaceRoot})
                    </option>
                  ))}
                </select>
              </div>

              {activeScene.form.map((field) => (
                <div key={field.id} className="flex flex-col gap-1.5">
                  <label
                    className="text-xs font-medium text-muted-foreground"
                    htmlFor={`wf-field-${field.id}`}
                  >
                    {field.label}
                  </label>
                  {field.kind === "select" ? (
                    <select
                      id={`wf-field-${field.id}`}
                      value={formValues[field.id] ?? field.defaultValue ?? ""}
                      onChange={(event) => handleFieldChange(field.id, event.target.value)}
                      className="h-9 rounded-md border border-input bg-background px-3 text-sm text-foreground outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
                    >
                      {(field.options ?? []).map((option) => (
                        <option key={option.value} value={option.value}>
                          {option.label}
                        </option>
                      ))}
                    </select>
                  ) : field.kind === "commit" ? (
                    <div className="flex flex-col gap-2">
                      {activeProjectContext.commits.length > 0 ? (
                        <select
                          aria-label={`${field.label}快速选择`}
                          value={
                            activeProjectContext.commits.some(
                              (c) =>
                                c.shortHash === formValues[field.id] ||
                                c.hash === formValues[field.id],
                            )
                              ? (formValues[field.id] ?? "")
                              : ""
                          }
                          onChange={(event) => {
                            if (event.target.value) {
                              handleFieldChange(field.id, event.target.value);
                            }
                          }}
                          className="h-9 rounded-md border border-input bg-background px-3 text-sm text-foreground outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
                        >
                          <option value="">
                            从当前项目最近 {activeProjectContext.commits.length} 次提交中选择…
                          </option>
                          {activeProjectContext.commits.map((commit) => (
                            <option key={commit.hash} value={commit.shortHash}>
                              {commit.shortHash} · {commit.date} · {commit.subject}
                            </option>
                          ))}
                        </select>
                      ) : null}
                      <Input
                        id={`wf-field-${field.id}`}
                        placeholder={field.placeholder}
                        value={formValues[field.id] ?? ""}
                        onChange={(event) => handleFieldChange(field.id, event.target.value)}
                      />
                    </div>
                  ) : field.kind === "doc" ? (
                    <div className="flex flex-col gap-2">
                      {field.allowProjectDocs && activeProjectContext.docs.length > 0 ? (
                        <select
                          aria-label={`${field.label}仓内文档选择`}
                          value={
                            activeProjectContext.docs.includes(formValues[field.id] ?? "")
                              ? (formValues[field.id] ?? "")
                              : ""
                          }
                          onChange={(event) => {
                            if (event.target.value) {
                              setFormValues((prev) => {
                                const next = { ...prev, [field.id]: event.target.value };
                                delete next[getSceneDocContentKey(field.id)];
                                return next;
                              });
                              if (formError) setFormError(null);
                            }
                          }}
                          className="h-9 rounded-md border border-input bg-background px-3 text-sm text-foreground outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
                        >
                          <option value="">
                            从当前项目文档中选择（共 {activeProjectContext.docs.length} 个）…
                          </option>
                          {activeProjectContext.docs.map((docPath) => (
                            <option key={docPath} value={docPath}>
                              {docPath}
                            </option>
                          ))}
                        </select>
                      ) : null}
                      <div className="flex flex-wrap items-center gap-2">
                        <label className="inline-flex h-9 shrink-0 cursor-pointer items-center gap-1.5 rounded-md border border-input bg-background px-3 text-xs font-medium text-foreground transition-colors hover:bg-accent">
                          <FileUpIcon className="size-3.5" aria-hidden />
                          <span>选择本地文档</span>
                          <input
                            type="file"
                            className="sr-only"
                            accept=".md,.markdown,.txt,.json,.yaml,.yml,.csv"
                            onChange={(event) => {
                              const file = event.target.files?.[0] ?? null;
                              void handleLocalDocUpload(field.id, file);
                              event.target.value = "";
                            }}
                          />
                        </label>
                        <div className="min-w-0 flex-1">
                          <Input
                            id={`wf-field-${field.id}`}
                            placeholder={field.placeholder}
                            value={formValues[field.id] ?? ""}
                            onChange={(event) => handleFieldChange(field.id, event.target.value)}
                          />
                        </div>
                        {formValues[getSceneDocContentKey(field.id)] ? (
                          <Button
                            type="button"
                            size="xs"
                            variant="ghost"
                            onClick={() => handleClearLocalDoc(field.id)}
                          >
                            <XIcon className="size-3.5" aria-hidden />
                            已附带正文
                          </Button>
                        ) : null}
                      </div>
                    </div>
                  ) : field.kind === "textarea" ? (
                    <Textarea
                      id={`wf-field-${field.id}`}
                      placeholder={field.placeholder}
                      value={formValues[field.id] ?? ""}
                      onChange={(event) => handleFieldChange(field.id, event.target.value)}
                      rows={3}
                    />
                  ) : (
                    <Input
                      id={`wf-field-${field.id}`}
                      placeholder={field.placeholder}
                      value={formValues[field.id] ?? ""}
                      onChange={(event) => handleFieldChange(field.id, event.target.value)}
                    />
                  )}
                </div>
              ))}

              {formError ? <p className="text-xs text-destructive">{formError}</p> : null}

              <div className="flex justify-end">
                <Button type="submit" disabled={submitting}>
                  {submitting ? HOME_COPY.launching : HOME_COPY.launchButton}
                  <ArrowRightIcon className="size-4" aria-hidden />
                </Button>
              </div>
            </form>
          </section>
        ) : null}

        <section className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-medium text-muted-foreground">{HOME_COPY.recentTitle}</h2>
            <div className="flex flex-wrap items-center gap-1.5">
              <Button
                size="xs"
                variant={sceneFilter === "all" ? "secondary" : "ghost"}
                onClick={() => setSceneFilter("all")}
              >
                {HOME_COPY.filterAll}
              </Button>
              {WHITEFIELD_SCENES.map((scene) => (
                <Button
                  key={scene.id}
                  size="xs"
                  variant={sceneFilter === scene.id ? "secondary" : "ghost"}
                  onClick={() => setSceneFilter(scene.id)}
                >
                  {scene.title}
                </Button>
              ))}
            </div>
          </div>

          {recentThreads.length === 0 ? (
            <p className="rounded-lg border border-dashed border-border px-4 py-6 text-center text-xs text-muted-foreground">
              {HOME_COPY.emptyThreads}
            </p>
          ) : (
            <div className="divide-y divide-border rounded-xl border border-border bg-card">
              {recentThreads.map((thread) => {
                const scene = getWhitefieldScene(
                  resolveThreadScene(threadSceneMap, thread.id, thread.environmentId),
                );
                return (
                  <button
                    key={`${thread.environmentId}:${thread.id}`}
                    type="button"
                    onClick={() =>
                      void navigate({
                        to: "/$environmentId/$threadId",
                        params: {
                          environmentId: thread.environmentId,
                          threadId: thread.id,
                        },
                      })
                    }
                    className="flex w-full items-center justify-between gap-3 px-4 py-2.5 text-left transition-colors hover:bg-accent/40"
                  >
                    <span className="truncate text-sm font-medium">{thread.title}</span>
                    <Badge variant="outline">{scene.title}</Badge>
                  </button>
                );
              })}
            </div>
          )}
        </section>
        <WhitefieldReportsSection
          key={activeEnvironmentId}
          environmentId={activeEnvironmentId}
          onOpenThread={(environmentId, threadId) =>
            void navigate({
              to: "/$environmentId/$threadId",
              params: { environmentId, threadId },
            })
          }
          onStartDefectWriteback={(prompt) => void handleStartDefectWriteback(prompt)}
        />
      </div>
    </SidebarInset>
  );
}
