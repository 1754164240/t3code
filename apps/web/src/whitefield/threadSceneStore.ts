import type { WhitefieldSceneId } from "./scenes";

const STORAGE_KEY = "whitefield:thread-scenes:v1";

function buildScopedKey(threadId: string, environmentId?: string | null): string {
  const env = environmentId?.trim();
  return env ? `${env}:${threadId}` : threadId;
}

function readMap(): Record<string, WhitefieldSceneId> {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      return {};
    }
    return parsed as Record<string, WhitefieldSceneId>;
  } catch {
    return {};
  }
}

export function recordThreadScene(
  threadId: string,
  sceneId: WhitefieldSceneId,
  environmentId?: string | null,
): void {
  if (typeof window === "undefined") return;
  try {
    const key = buildScopedKey(threadId, environmentId);
    const next = { ...readMap(), [key]: sceneId };
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota or private-browsing errors.
  }
}

export function resolveThreadScene(
  map: Readonly<Record<string, WhitefieldSceneId>>,
  threadId: string,
  environmentId?: string | null,
): WhitefieldSceneId {
  const scopedKey = buildScopedKey(threadId, environmentId);
  return map[scopedKey] ?? map[threadId] ?? "chat";
}

export function readThreadSceneMap(): Readonly<Record<string, WhitefieldSceneId>> {
  return readMap();
}
