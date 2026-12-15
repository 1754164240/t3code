import type { OrchestrationV2DomainEvent } from "@t3tools/contracts";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import type * as Scope from "effect/Scope";
import * as Stream from "effect/Stream";

import { ServerConfig } from "../config.ts";
import * as ServerEnvironment from "../environment/ServerEnvironment.ts";
import * as Orchestrator from "../orchestration-v2/Orchestrator.ts";
import * as ProjectionStore from "../orchestration-v2/ProjectionStore.ts";
import { forkParked } from "../serverActivation.ts";
import { tryAutoArchiveRunReport } from "./ReportAutoArchiveService.ts";

class ReportAutoArchiveError extends Schema.TaggedError<ReportAutoArchiveError>()(
  "ReportAutoArchiveError",
  { cause: Schema.Defect() },
) {}

export class ReportAutoArchiveReactor extends Context.Service<
  ReportAutoArchiveReactor,
  {
    readonly start: () => Effect.Effect<void, never, Scope.Scope>;
    readonly handle: (event: OrchestrationV2DomainEvent) => Effect.Effect<void>;
  }
>()("t3/whitefield/ReportAutoArchiveReactor") {}

const make = Effect.gen(function* () {
  const engine = yield* Orchestrator.OrchestratorV2;
  const projections = yield* ProjectionStore.ProjectionStoreV2;
  const serverConfig = yield* ServerConfig;
  const environment = yield* ServerEnvironment.ServerEnvironment;

  const handle: ReportAutoArchiveReactor["Service"]["handle"] = Effect.fn(
    "ReportAutoArchiveReactor.handle",
  )(function* (event) {
    if (event.type !== "run.updated") return;
    if (event.payload.status !== "completed") return;

    const records = yield* projections
      .getThreadRecords(event.threadId, ["messages"], {
        messageRoles: ["assistant"],
      })
      .pipe(
        Effect.catchCause((cause) =>
          Effect.logWarning("whitefield auto-archive failed to load thread messages", {
            threadId: event.threadId,
            runId: event.payload.id,
            cause,
          }).pipe(Effect.as(null)),
        ),
      );
    if (records === null) return;

    const runMessages = records.messages.filter(
      (message) => message.runId === event.payload.id && !message.streaming,
    );
    const finalMessage = runMessages[runMessages.length - 1];
    if (!finalMessage) return;

    const environmentId = yield* environment.getEnvironmentId.pipe(
      Effect.catchCause(() => Effect.succeed(null)),
    );

    const outcome = yield* Effect.try({
      try: () =>
        tryAutoArchiveRunReport({
          baseDir: serverConfig.stateDir,
          environmentId,
          threadId: event.threadId,
          status: event.payload.status,
          streaming: finalMessage.streaming,
          markdown: finalMessage.text,
        }),
      catch: (cause) => new ReportAutoArchiveError({ cause }),
    }).pipe(
      Effect.catchCause((cause) =>
        Effect.logWarning("whitefield auto-archive failed to persist report", {
          threadId: event.threadId,
          runId: event.payload.id,
          cause,
        }).pipe(Effect.as(null)),
      ),
    );

    if (outcome?.archived) {
      yield* Effect.logInfo("whitefield auto-archived validated report", {
        threadId: event.threadId,
        runId: event.payload.id,
        reportId: outcome.report.id,
        sceneId: outcome.report.sceneId,
        verdict: outcome.report.verdict,
      });
    }
  });

  const start: ReportAutoArchiveReactor["Service"]["start"] = Effect.fn(
    "ReportAutoArchiveReactor.start",
  )(function* () {
    yield* forkParked(
      Stream.runForEach(engine.streamDomainEvents, (event) => handle(event)).pipe(
        Effect.catchCause((cause) =>
          Effect.logWarning("whitefield auto-archive event stream failed", { cause }),
        ),
      ),
    );
  });

  return { start, handle } satisfies ReportAutoArchiveReactor["Service"];
});

export const layer = Layer.effect(ReportAutoArchiveReactor, make);
