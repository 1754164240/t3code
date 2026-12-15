export interface WhitefieldGitCommitItem {
  readonly hash: string;
  readonly shortHash: string;
  readonly subject: string;
  readonly date: string;
  readonly author: string;
}

export interface WhitefieldProjectContext {
  readonly commits: ReadonlyArray<WhitefieldGitCommitItem>;
  readonly docs: ReadonlyArray<string>;
}

const PROJECT_CONTEXT_ENDPOINT = "/api/whitefield/project-context";

export async function fetchWhitefieldProjectContext(
  projectId: string,
  limit = 20,
): Promise<WhitefieldProjectContext> {
  const params = new URLSearchParams({
    projectId,
    limit: String(limit),
  });
  const response = await fetch(`${PROJECT_CONTEXT_ENDPOINT}?${params.toString()}`, {
    method: "GET",
    credentials: "include",
  });
  if (!response.ok) {
    return { commits: [], docs: [] };
  }
  const data = (await response.json()) as Partial<WhitefieldProjectContext>;
  return {
    commits: Array.isArray(data.commits) ? data.commits : [],
    docs: Array.isArray(data.docs) ? data.docs : [],
  };
}
