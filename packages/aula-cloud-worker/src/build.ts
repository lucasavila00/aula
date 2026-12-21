// The pipelines of the app: each commit that a push brings to a branch of a repository gets a `build`
// Pipeline in a Container, and publish merges in one. Artifacts sends a push event to the Workflow
// `Build`, which asks the Durable Object `Pipeline` of the first pipeline of the commit to accept it (the git
// proxy accepted it already when the push came through it) and to run it. The Pipeline owns its pipeline
// (pipeline.ts, ADR 39): its states, its deadlines and its row. The Pipeline starts a Container (container/Dockerfile of @beff/aula-cloud) that runs the
// normal CLI: `npm ci`, then `aula site dist --json-metadata
// aula-build.json --thumbnails /tmp/aula-thumbnails`, the build API of contract 1
// (docs/contracts/build-play.md). Before `aula site`, the Worker reads the version of
// the installed @beff/aula-cli: an aula older than the first of contract 1 cannot write a metadata
// file. Then it reads only the metadata file (metadata.ts). Before
// the build passes, R2 gets each CDN file of `cdn` of the metadata file (hosted.ts). The Worker
// stores the player (`aula-npm/` of `dist/`) one time for each `npm.id` (player-files.ts) and the
// files of `dist/` but `aula-npm/` and `aula-cdn/` with `storeSite` (upload.ts), with what the
// metadata file says of the site, and writes
// the pipeline in R2 at pipelines/<pipeline id>.json: the site and its videos, or the errors, its snapshot at
// pipelines/<pipeline id>.snapshot.json, each thumbnail at pipelines/<pipeline id>/<video>/thumbnail.png, and records
// the pipeline in D1 (records.ts). A commit has a list of `build` pipelines; the newest one that passed is
// its current pipeline, and its site is the link of the commit. The changes of a commit are made on
// demand from two snapshots (changes.ts, changes-for.ts); no diff is stored.
//
// The Container runs code that a chat wrote, so:
// - it starts with no Internet. Its requests go through the Worker, which lets through only reads
//   of registry.npmjs.org (for `npm ci`) and GET requests of aula's CDN files (`aula site`
//   narrates with the voice weights of aula's CDN at `/aula-cdn/<key>`, or of the app at
//   `/aula-cdn/<key>` when the root's aula.json names it as its `cloud`), which the Worker answers
//   from R2, which
//   gets a missing file from aula's CDN (`readCdn`);
// - it gets the commit with git from http://source/, which the Worker answers with a read token of
//   the repository: the Container holds no token, and a push there is refused;
// - its output is user input: the site goes through the checks of `storeSite`, and the squash
//   commit of a publish that merges must be the bytes that the Worker wrote (squash.ts).
//
// Publish adds one squash commit to main (ADR 31): its message is a `Version`. When the result has
// the tree of the draft commit, the Worker writes the commit and no Container runs: the build pipeline
// of the squash is a copy of the draft commit's current pipeline. Else the Container merges the draft
// into main with the merge base of `publishBase`, and builds the result as a new pipeline.

import type { Capabilities } from "@beff/diy";
import {
  DurableObject,
  WorkerEntrypoint,
  WorkflowEntrypoint,
  type WorkflowEvent,
  type WorkflowStep,
} from "cloudflare:workers";

import {
  type HostData,
  type BuildMetadata,
  type BuildBuilt,
  type MissingCue,
  type NarratorPick,
  cueHash,
  CDN_FOLDER,
  METADATA_FILE as METADATA,
  noMetadata,
  NPM_FOLDER,
  parseVersion,
  type Snapshot,
  type Version,
  versionMessage,
} from "aula-cloud-core";
import { parseJson, settled } from "aula-engine/errors";

import { type BindingsCapability, type WallClockCapability, create, isoTime, parseTime } from "./capabilities.ts";
import { type CommandResult, retryCommand, runCommand, stopContainer, TIMED_OUT } from "./container.ts";
import { type Env, settings } from "./env.ts";
import { archiveRef, gitRefs, refMoved, versionsAt, versionsKept } from "./cache.ts";
import { displayDraftName } from "./drafts.ts";
import { readVideoThumbnails, STEPS } from "./build-steps.ts";
import { buildSteps, errorsText, NO_CLI, parseMetadata, tooOldAula } from "./metadata.ts";
import { type HoldState, type Lock, locked } from "./hold.ts";
import { hostedHost, mirrorCdn, readCdn } from "./hosted.ts";
import { readPlayer, storePlayer } from "./player-files.ts";
import { cueKey, voices, getNarrators, preparedVoices, invalidPick } from "./narration.ts";
import { once } from "./r2.ts";
import { pipelineOwner, QUEUED_MS, RUNNING_MS, type Results } from "./pipeline.ts";
import {
  archivedRepository,
  currentPipeline,
  beginStage,
  stagesOf,
  type Stage,
  pipelineIdOf,
  pipelineIsActive,
  pipelineOf,
  pipelinesOf,
  newestPipeline,
  newPublishPipeline,
  setPipelineStep,
  type PipelineKind,
  type PipelineRecord,
  type PipelineStart,
} from "./records.ts";
import { historyOf, MAIN, password, PUBLISH_SECONDS, pushRefs, repository as openRepository } from "./repos.ts";
import { objectId, onePack, publishBase, squashBytes, squashedOf } from "./squash.ts";
import { keptSite, siteId, storeSite } from "./upload.ts";

/** The version of @beff/aula, which the build of the Worker writes in (scripts/build.ts). */
declare const AULA_VERSION: string;

/** The time of one step of a pipeline, in milliseconds. */
export interface StepTime {
  readonly step: string;
  readonly ms: number;
}

/** The result of a build pipeline, in R2 at pipelines/<pipeline id>.json: the id of its site and the folder of
 * each video, or its errors and its end state (`failed`: the video or the repository is wrong;
 * `refused`: over `buildsPerPersonPerHour`; `stopped`: the cause is the install); and the time of
 * each step. */
export type Built = (
  | ({
      readonly site: string;
      readonly videos: readonly string[];
      readonly initialVoice: "any" | "cloud";
    } & (
      | { readonly stage: "site"; readonly script: Pick<BuildBuilt, "aula" | "videos" | "cues"> }
      | {
          readonly stage: "narration";
          readonly preparedVoices: HostData["narration"]["narrators"];
          readonly narrators: Record<string, NarratorPick>;
        }
    ))
  | { readonly errors: string; readonly state: "failed" | "refused" | "stopped" }
) & {
  readonly steps?: readonly StepTime[] | null | undefined;
};

const pipelineKey = (pipelineId: string): string => `pipelines/${pipelineId}.json`;
const snapshotKey = (pipelineId: string): string => `pipelines/${pipelineId}.snapshot.json`;
/** The thumbnail of a video of a pipeline, in R2. */
const thumbnailKey = (pipelineId: string, video: string): string => `pipelines/${pipelineId}/${video}/thumbnail.png`;

/** The thumbnail PNG of a video of a pipeline, or null when R2 does not have it. */
export async function readThumbnail(
  capabilities: Capabilities<BindingsCapability>,
  pipelineId: string,
  video: string,
): Promise<R2ObjectBody | null | undefined> {
  return capabilities.bindings.BUNDLES.get(thumbnailKey(pipelineId, video));
}

/** The result of the pipeline `pipelineId`, or null while it runs (or before it starts). */
export async function readPipeline(
  capabilities: Capabilities<BindingsCapability>,
  pipelineId: string,
): Promise<Built | null | undefined> {
  const object = await capabilities.bindings.BUNDLES.get(pipelineKey(pipelineId));
  // The app wrote it.
  return object == null ? null : object.json<Built>();
}

/** The snapshot of the pipeline `pipelineId` (`snapshot` of the metadata file of `aula site`), or null
 * when it has none (a failed pipeline or an old one). */
export async function readSnapshot(
  capabilities: Capabilities<BindingsCapability>,
  pipelineId: string,
): Promise<Snapshot | null | undefined> {
  const object = await capabilities.bindings.BUNDLES.get(snapshotKey(pipelineId));
  // The app wrote it.
  return object == null ? null : object.json<Snapshot>();
}

/** What a retry did: the new pipeline, after it ran, or why the retry refused. */
export type Retried = { readonly pipeline: PipelineRecord } | { readonly refused: string };

/** Retries the pipeline `id` by hand: asks the Pipeline of the next pipeline of the same kind and input to start
 * it, when the newest pipeline of the input is ended, and runs it. The retrying person `by` counts as the
 * start of its kind for `buildsPerPersonPerHour`. There are no automatic retries. */
export async function retryPipeline(
  capabilities: Capabilities<BindingsCapability>,
  id: string,
  by: string,
  from?: Stage | null | undefined,
  change?: (NarratorPick & { video: string }) | null | undefined,
): Promise<Retried> {
  const previous = await pipelineOf(capabilities, id);
  if (previous == null) return { refused: `there is no pipeline ${id}` };
  if ((await archivedRepository(capabilities, previous.repository)) != null) {
    return { refused: `the repository ${previous.repository} is archived` };
  }
  const newest = (await newestPipeline(capabilities, previous)) ?? previous;
  const busy = (): Retried => ({
    refused: `the ${previous.kind} of ${previous.repository}@${previous.commit} has a pipeline that is not ended (${newest.kind} ${String(newest.n)} is ${newest.state}): retry it when it ends`,
  });
  if (pipelineIsActive(newest)) return busy();
  const stages = await stagesOf(capabilities, previous.id);
  const retry = from ?? stages.find((stage) => stage.state !== "passed")?.name ?? "site";
  if (retry === "narration" && !stages.some((stage) => stage.name === "site" && stage.state === "passed")) {
    return { refused: "the site step must pass before retrying narration" };
  }
  const prior = await readPipeline(capabilities, previous.id);
  let overrides = await getNarrators(capabilities.bindings, previous.id);
  if (change != null) {
    const current = await currentPipeline(capabilities, "build", previous.repository, previous.commit);
    if (current?.id !== previous.id || prior == null || "errors" in prior || prior.stage !== "narration")
      return { refused: "select the current passed pipeline" };
    if (!prior.videos.includes(change.video)) return { refused: "the site has no such video" };
    const { narrator, preNarrators } = change;
    const refused = invalidPick(change.video, change, prior.initialVoice, await voices(capabilities.bindings));
    if (refused != null) return { refused };
    overrides = { ...prior.narrators, [change.video]: { narrator, preNarrators: [...new Set(preNarrators)] } };
  }
  const input: PipelineStart = {
    kind: previous.kind,
    repository: previous.repository,
    branch: previous.branch,
    commit: previous.commit,
    video: previous.video,
    pushedBy: by,
  };
  const next = pipelineIdOf(input, newest.n + 1);
  if (
    !(await capabilities.bindings.PIPELINE.getByName(next).start(
      input,
      newest.n + 1,
      retry === "narration" ? previous.id : null,
      overrides,
    ))
  ) {
    return {
      refused: `the ${previous.kind} of ${previous.repository}@${previous.commit} has a newer pipeline: call list, and retry its newest pipeline`,
    };
  }
  const made = await pipelineOf(capabilities, next);
  if (made == null) throw new Error(`the retry made no pipeline ${next}`);
  return { pipeline: made };
}

/** The folder in the Container where the repository is, and where `aula site` writes its site
 * (`dist/` of the repository). */
const SOURCE = "/work/repository";
const OUT = `${SOURCE}/dist`;
const METADATA_FILE = `${SOURCE}/${METADATA}`;
const CA = "/etc/cloudflare/certs/cloudflare-containers-ca.crt";
const REGISTRY = "registry.npmjs.org";
/** The host name of the repository's git in the Container. */
const SOURCE_HOST = "source";
/** The host name of the narration of the voice of aula-cloud in the Container (narration-worker.ts). */
const NARRATION_HOST = "narration";

/** The longest errors that a build keeps: the end of the output. */
export const ERRORS_LENGTH = 20_000;
const ZERO = "0".repeat(40);
const COMMIT = /^[0-9a-f]{40}$/;

/** The longest a command in a build Container may take, in milliseconds. */
const COMMAND_TIMEOUT_MS = 90_000;
/** The longest `aula site` may take: each new cue waits for Cloudflare AI. */
const BUILD_TIMEOUT_MS = 900_000;
/** The longest a git fetch from http://source/ may take. A healthy fetch takes under 5 s; one
 * that stalls is killed and retried, never left to hold the step open forever. */
const GIT_TIMEOUT_MS = 45_000;
/** The longest a fetch of the Source entrypoint to Artifacts may take, or an npm registry read. */
const SOURCE_TIMEOUT_MS = 30_000;
const REGISTRY_TIMEOUT_MS = 60_000;
/** How many times a command whose failure can be transient (git checkout, npm ci) runs. */
const TRANSIENT_ATTEMPTS = 2;

const ENV: Record<string, string> = {
  HOME: "/root",
  NODE_EXTRA_CA_CERTS: CA,
  GIT_TERMINAL_PROMPT: "0",
  GIT_AUTHOR_NAME: "aula-cloud",
  GIT_AUTHOR_EMAIL: "aula-cloud@localhost",
  GIT_COMMITTER_NAME: "aula-cloud",
  GIT_COMMITTER_EMAIL: "aula-cloud@localhost",
  npm_config_audit: "false",
  npm_config_fund: "false",
  npm_config_update_notifier: "false",
};

/** The Container of one pipeline, with a read token of the repository in the Worker. Dispose of it. */
interface Box extends AsyncDisposable {
  readonly container: Container;
}

/** What a pipeline logs on each line: the build it is. */
interface PipelineLog {
  readonly repository: string;
  readonly commit: string;
  readonly main: string | null | undefined;
}

/** The steps of a pipeline. `next` ends the step now and starts the next one; `end` ends the last one.
 * Each end logs a JSON line (in `wrangler tail`, the Workers logs and the output of `aula-cloud
 * dev`), and each start writes the step where list reads it (`write`). */
interface Steps {
  next(step: string): Promise<void>;
  end(): readonly StepTime[];
}

function recordSteps(
  capabilities: Capabilities<WallClockCapability>,
  log: PipelineLog,
  started: number,
  write: ((step: string) => Promise<void>) | null | undefined,
): Steps {
  const times: StepTime[] = [];
  // From the push (or the call of publish) to the start of the pipeline.
  let step = "wait";
  let at = started;
  const close = (): void => {
    const now = capabilities.clock.wall();
    times.push({ step, ms: now - at });
    console.log(JSON.stringify({ message: "aula-cloud build step", ...log, step, ms: now - at, since: now - started }));
    at = now;
  };
  let finished = false;
  return {
    async next(name) {
      close();
      step = name;
      await write?.(step);
    },
    end() {
      if (!finished) {
        finished = true;
        close();
      }
      return times;
    },
  };
}

const seconds = (ms: number): string => `${String(Math.round(ms / 1000))} s`;

/** The steps of a build as one line of list: `npm ci 31 s · aula check 6 s (total 37 s)`. */
export function stepLine(times: readonly StepTime[]): string {
  const total = times.reduce((sum, { ms }) => sum + ms, 0);
  return `${times.map(({ step, ms }) => `${step} ${seconds(ms)}`).join(" · ")} (total ${seconds(total)})`;
}

/** Runs `cmd` in the Container with the build's environment and a deadline. */
function run(container: Container, cmd: readonly string[], cwd: string, timeoutMs: number): Promise<CommandResult> {
  return runCommand(container, cmd, { cwd, env: ENV, stderr: "combined", timeoutMs });
}

/** The last part of a command's output, for a log line. */
const brief = (output: string): string => (output.length <= 1000 ? output.trim() : output.slice(-1000).trim());

const tail = (output: string): string =>
  output.length <= ERRORS_LENGTH ? output.trim() : `…${output.slice(-ERRORS_LENGTH).trim()}`;

/** The text of `path` in the Container, or the text of its error. */
async function containerCat(container: Container, path: string): Promise<CommandResult> {
  const result = await runCommand(container, ["cat", path], {
    env: ENV,
    stderr: "ignore",
    timeoutMs: COMMAND_TIMEOUT_MS,
  });
  if (result.code === TIMED_OUT) return result;
  if (result.code !== 0) return { code: result.code, output: `the Container has no ${path}` };
  return { code: 0, output: result.output };
}

/** The bytes of `path` in the Container, or null when the Container does not have the file. */
async function containerBytes(container: Container, path: string): Promise<Uint8Array | null | undefined> {
  const process = await container.exec(["cat", path], { stderr: "ignore" });
  const { stdout, exitCode } = await process.output();
  if (exitCode !== 0 || stdout == null) return null;
  return stdout instanceof Uint8Array ? stdout : new Uint8Array(stdout);
}

/** The squash commit of a publish that merges and the pack of its new objects. */
interface Merge {
  readonly oid: string;
  readonly pack: Uint8Array;
}

/** What a publish that merges gives the pipeline: main, the merge base (null: git's own), and the
 * bytes of the squash commit of a tree. */
interface MergeInto {
  readonly main: string;
  readonly base: string | null | undefined;
  readonly bytes: (tree: string) => Uint8Array;
}

/** The files of a merge in conflict. */
interface Conflicts {
  readonly conflicts: readonly string[];
}

/** What an attempt gave: the files in conflict, or the build (the merge when it merged, and the
 * step that failed, if any). */
type Attempt =
  | Conflicts
  | {
      readonly built: Built;
      readonly merge: Merge | null | undefined;
      readonly step: string | null | undefined;
      /** The snapshot JSON of the built tree when the build passed. */
      readonly snapshot?: string | null | undefined;
    };

/** One kind of pipeline: its run. */
interface Kind {
  readonly run: (pipeline: Pipeline, row: PipelineRecord, steps: Steps) => Promise<Attempt>;
}

/** What publish did: the new version (merged: its tree is a merge with main), or why it refused. */
export type Published =
  | { readonly version: Version; readonly merged: boolean; readonly built: Built }
  | { readonly refused: string };

/** The version of the installed aula CLI of the repository (`version` of
 * node_modules/@beff/aula-cli/package.json), or null when the Container has none: the one fact that
 * the Worker reads out of the metadata file, as an aula that is too old writes none. */
async function containerAulaVersion(container: Container): Promise<string | null | undefined> {
  const file = await containerCat(container, `${SOURCE}/node_modules/@beff/aula-cli/package.json`);
  if (file.code !== 0) return null;
  const parsed = parseJson(file.output);
  if (parsed._tag === "Left") return null;
  const version: unknown = Reflect.get(Object(parsed.right), "version");
  return typeof version === "string" && version !== "" ? version : null;
}

/** The step times of list, with the phases of the metadata file (`check`, `narration`, `site`) in
 * place of the time of the whole `aula site` command. */
function withMetadataTimes(times: readonly StepTime[], metadata: BuildMetadata): readonly StepTime[] {
  const phases = buildSteps(metadata);
  return times.flatMap((entry) => (entry.step === "aula site" ? phases : [entry]));
}

/** Waits for a slot of the build gate for the merge of a publish `key`; closing the slot releases
 * it. Null when the key left the queue with no slot: the alarm of its Pipeline ended its hold. The gate
 * is a Durable Object: its stub gives no disposable over RPC, so the Worker makes it here. */
async function gateSlot(
  capabilities: Capabilities<BindingsCapability>,
  key: string,
): Promise<AsyncDisposable | null | undefined> {
  const gate = capabilities.bindings.BUILD_GATE.getByName("gate");
  if (!(await gate.acquire(key))) return null;
  return { [Symbol.asyncDispose]: () => gate.release(key) };
}

/** The results of the pipelines in R2 (`Results` of pipeline.ts): the result JSON, and on a pass its
 * snapshot, each at a key of the pipeline (ADR 33: written once). A write gives the result that R2 has
 * after it: when R2 had one, the first write wins. */
const resultsIn = (capabilities: Capabilities<BindingsCapability>): Results => ({
  read: async (pipeline) => await readPipeline(capabilities, pipeline),
  snapshot: async (pipeline) => {
    const object = await capabilities.bindings.BUNDLES.get(snapshotKey(pipeline));
    return await object?.text();
  },
  write: async (pipeline, built, snapshot) => {
    // A successful result commits the snapshot. A retry can supply it even if the result already exists.
    if (!("errors" in built) && snapshot != null) {
      await capabilities.bindings.BUNDLES.put(snapshotKey(pipeline), snapshot, once());
    }
    if ((await capabilities.bindings.BUNDLES.put(pipelineKey(pipeline), JSON.stringify(built), once())) == null) {
      const stored = await readPipeline(capabilities, pipeline);
      if (stored == null) throw new Error(`R2 refused the result of ${pipeline} and has none`);
      return stored;
    }
    return built;
  },
});

/** The key of the hold of a Pipeline in its storage (hold.ts). */
const HOLD_KEY = "hold";
/** How often the alarm of a Pipeline checks the hold of its pipeline. */
const HOLD_CHECK_MS = 60_000;

/** One Durable Object per pipeline, named by its pipeline id: it owns its pipeline (pipeline.ts, ADR 39), runs the kind
 * of the pipeline in its Container, and records its state, step, site and error in D1. The narration
 * service also asks it for the progress of its build. */
export class Pipeline extends DurableObject<Env> {
  private readonly capabilities = create(this.env);
  private readonly lock: Lock = { tail: Promise.resolve() };
  /** The owner of the pipeline of this Durable Object, with its hold of 2 or 60 minutes. The slot key of
   * the gate is the name of this Durable Object. */
  private readonly owner = pipelineOwner(this.capabilities, {
    name: this.ctx.id.name ?? "",
    results: resultsIn(this.capabilities),
    gate: {
      acquire: async (key) => await this.capabilities.bindings.BUILD_GATE.getByName("gate").acquire(key),
      release: async (key) => {
        await this.capabilities.bindings.BUILD_GATE.getByName("gate").release(key);
      },
    },
    store: {
      read: async () => await this.ctx.storage.get<HoldState>(HOLD_KEY),
      // The two writes have no other I/O between them: the Durable Object commits them as one.
      write: async (hold) => {
        void this.ctx.storage.put(HOLD_KEY, hold);
        await this.ctx.storage.setAlarm(this.capabilities.clock.wall() + HOLD_CHECK_MS);
      },
      clear: async () => {
        void this.ctx.storage.delete(HOLD_KEY);
        await this.ctx.storage.deleteAlarm();
      },
      wake: async () => {
        await this.ctx.storage.setAlarm(this.capabilities.clock.wall() + HOLD_CHECK_MS);
      },
    },
    stopContainer: async () => {
      if (this.ctx.container != null) await stopContainer(this.ctx.container);
    },
  });

  override async alarm(): Promise<void> {
    await this.owner.hold.alarm();
  }

  /** The name of this Durable Object: the pipeline id for a pipeline, or the name that publish gave its
   * helper. */
  private doName(): string {
    const name = this.ctx.id.name;
    if (name == null || name === "") throw new Error("a pipeline runs in the Durable Object of its pipeline id");
    return name;
  }

  /** Accepts the first pipeline of a commit (`n` = 1), from the push or its push event: `accepted`, with
   * a deadline of 2 minutes. A commit that has a pipeline does not change. */
  async accept(input: PipelineStart, createdAt: string): Promise<void> {
    await this.owner.accept(input, createdAt);
  }

  /** Starts the pipeline `n` of a Retry and runs it: false when the newest pipeline of the input is not
   * ended or a row has this `n`. */
  async start(
    input: PipelineStart,
    n: number,
    copy: string | null | undefined,
    overrides: Record<string, NarratorPick>,
  ): Promise<boolean> {
    if (!(await this.owner.start(input, n))) return false;
    if (Object.keys(overrides).length > 0)
      await this.env.BUNDLES.put(`pipelines/${this.doName()}/picks.json`, JSON.stringify(overrides), once());
    await this.run(copy);
    return true;
  }

  /** Runs the `accepted` pipeline whose id is this object's name. A pipeline in another state does nothing:
   * a push event that Artifacts sends twice, or late, runs no pipeline. A pipeline over
   * `buildsPerPersonPerHour` is `refused` and starts no Container. A pipeline waits `queued` in the gate
   * for a free slot when `buildsAtOnce` pipelines run. */
  async run(copy?: string | null | undefined): Promise<void> {
    await locked(this.lock, async () => {
      const id = this.doName();
      await this.owner.run(
        async (row) => {
          const kind = KINDS[row.kind];
          if (kind == null) throw new Error(`there is no kind ${row.kind} of pipeline ${id}`);
          const createdAt = parseTime(row.created_at);
          const started = Number.isNaN(createdAt) ? this.capabilities.clock.wall() : createdAt;
          const log: PipelineLog = { repository: row.repository, commit: row.commit, main: null };
          const steps = recordSteps(this.capabilities, log, started, async (step) => {
            await setPipelineStep(this.capabilities, id, `site: ${step}`);
          });
          let attempt: Attempt;
          try {
            if (copy != null) return await this.copySite(copy, id);
            attempt = await kind.run(this, row, steps);
          } catch (error) {
            // A thrown Container or install error ends the pipeline as stopped, so list never leaves it
            // running.
            const message = error instanceof Error ? error.message : String(error);
            attempt = {
              built: { errors: `the build stopped:\n${message}`, state: "stopped", steps: steps.end() },
              merge: null,
              step: null,
            };
          }
          if ("conflicts" in attempt) throw new Error("a build pipeline of a commit does not merge");
          ended(log, attempt.built);
          return { built: attempt.built, step: attempt.step, snapshot: attempt.snapshot };
        },
        (site) => this.narrate(id, site),
        copy,
      );
    });
  }

  /** Only the site result has the script. Retries reuse it without running the repository. */
  private async narrate(id: string, site: Extract<Built, { stage: "site" }>): Promise<Built> {
    const result = await settled(this.finishNarration(id, site));
    if (result._tag === "Right") return result.right;
    const message = result.left instanceof Error ? result.left.message : String(result.left);
    return { state: "stopped", errors: `the narration stopped:\n${message}`, steps: site.steps };
  }

  private async finishNarration(id: string, site: Extract<Built, { stage: "site" }>): Promise<Built> {
    const started = this.capabilities.clock.wall();
    const steps = () => [...(site.steps ?? []), { step: "narration", ms: this.capabilities.clock.wall() - started }];
    const fail = (errors: string): Built => ({ state: "failed", errors, steps: steps() });
    const { script } = site;
    const { language } = settings(this.env);
    if (language !== "en" && language !== "es" && language !== "pt-BR") return fail(`unknown language ${language}`);
    const offered = await voices(this.env);
    const overrides = await getNarrators(this.env, id);
    const picks = new Map<string, NarratorPick>();
    for (const video of script.videos) {
      const { narrator, preNarrators } = Object.hasOwn(overrides, video.id) ? (overrides[video.id] ?? video) : video;
      const problem = invalidPick(video.id, { narrator, preNarrators }, site.initialVoice, offered);
      if (problem != null) return fail(problem);
      picks.set(video.id, { narrator, preNarrators });
    }
    const entries = new Map<string, MissingCue>();
    for (const { video, key } of script.cues) {
      const pick = picks.get(video);
      if (pick == null || key.language !== language.toLowerCase()) return fail(`invalid cue of ${video}`);
      for (const voice of pick.preNarrators) {
        const hash = await cueHash(voice, key);
        entries.set(hash, { hash, key, voice });
      }
    }
    const bucket = this.env.BUNDLES;
    const missing: MissingCue[] = [];
    for (const entry of entries.values()) if ((await bucket.head(cueKey(entry.hash))) == null) missing.push(entry);
    if (missing.length > 0) {
      const voicesNeeded = Array.from(
        new Set(missing.map((entry) => entry.voice).filter((voice) => voice.startsWith("cloud-"))),
      );
      await using box = await this.box(voicesNeeded);
      const { container } = box;
      const folder = "/tmp";
      const tarball = `https://${REGISTRY}/@beff/aula-cli/-/aula-cli-${script.aula}.tgz`;
      const install = await run(
        container,
        ["npm", "install", "--ignore-scripts", "--no-save", tarball],
        folder,
        COMMAND_TIMEOUT_MS,
      );
      if (install.code !== 0)
        return fail(`install of aula ${script.aula} failed:
${tail(install.output)}`);
      const wrote = await runCommand(container, ["tee", "missing.json"], {
        cwd: folder,
        timeoutMs: COMMAND_TIMEOUT_MS,
        stdin: new Response(JSON.stringify(missing)).body,
      });
      if (wrote.code !== 0) return fail("cannot write missing.json");
      const made = await run(
        container,
        ["./node_modules/.bin/aula", "narrate", "missing.json", "out", "--narrator-url", `http://${NARRATION_HOST}`],
        folder,
        BUILD_TIMEOUT_MS,
      );
      if (made.code !== 0)
        return fail(`aula narrate failed:
${tail(made.output)}`);
      for (const { hash } of missing) {
        const data = await containerBytes(container, `${folder}/out/${hash}`);
        if (data == null || data.length === 0) return fail(`missing narration cue ${hash}`);
        await bucket.put(cueKey(hash), data, once());
        if ((await bucket.head(cueKey(hash))) == null) return fail(`missing narration cue ${hash}`);
      }
    }
    const narrators = Object.fromEntries(picks);
    return {
      site: site.site,
      videos: site.videos,
      stage: "narration",
      initialVoice: site.initialVoice,
      narrators,
      preparedVoices: preparedVoices(narrators, offered),
      steps: steps(),
    };
  }

  private async copySite(source: string, id: string) {
    const built = await readPipeline(this.capabilities, source + "/site");
    if (built == null || "errors" in built || built.stage !== "site") throw new Error("the site result is missing");
    const bucket = this.capabilities.bindings.BUNDLES;
    const snapshot = await bucket.get(snapshotKey(source + "/site"));
    if (snapshot == null) throw new Error("the site snapshot is missing: retry from site");
    for (const video of built.videos) {
      const thumbnail = await bucket.get(thumbnailKey(source, video));
      if (thumbnail != null)
        await bucket.put(thumbnailKey(id, video), thumbnail.body, {
          httpMetadata: { contentType: "image/png" },
          ...once(),
        });
    }
    return { built, step: "site", snapshot: await snapshot.text() };
  }

  async publishCopy(input: PipelineStart, source: string): Promise<void> {
    const id = this.doName();
    if (pipelineIdOf(input, 1) !== id) throw new Error("incorrect publish pipeline");
    const site = await this.copySite(source, id);
    const narration = await readPipeline(this.capabilities, source + "/narration");
    if (narration == null || "errors" in narration || narration.stage !== "narration")
      throw new Error("the narration result is missing");
    const results = resultsIn(this.capabilities);
    await this.env.BUNDLES.put(`pipelines/${id}/picks.json`, JSON.stringify(narration.narrators), once());
    await results.write(id + "/site", site.built, site.snapshot);
    await results.write(id + "/narration", narration, null);
    await results.write(id, narration, site.snapshot);
    await newPublishPipeline(this.capabilities, input, isoTime(this.capabilities.clock.wall()), {
      state: "passed",
      site: site.built.site,
      source,
    });
  }

  /** The build of the commit of the pipeline `row`, in the ones of its kind: a new Container for each
   * run. */
  async buildAttempt(row: PipelineRecord, steps: Steps): Promise<Attempt> {
    return await this.pipeline(row.repository, row.commit, null, steps, null, () => row.id);
  }

  /** Runs the merge and build of a publish: merges the draft into main in a Container, makes the
   * squash commit and its pack with the bytes the Worker wrote, and builds it as a new `build` pipeline
   * of the squash commit. Returns the files in conflict, or the merge and its pipeline. */
  async publishMerge(request: {
    readonly repository: string;
    readonly commit: string;
    readonly main: string;
    readonly base: string | null | undefined;
    readonly user: string;
    readonly app: string;
    readonly seconds: number;
    readonly message: string;
  }): Promise<
    | { readonly conflicts: readonly string[] }
    | { readonly merge: Merge; readonly pipelineId: string; readonly built: Built }
  > {
    return await locked(this.lock, async () => {
      const { hold } = this.owner;
      // A hold that a publish of this Durable Object left (it stopped) ends first.
      await hold.endLeft();
      const name = this.doName();
      await hold.set({ pipeline: "", until: this.capabilities.clock.wall() + QUEUED_MS, taken: true });
      return await hold.run(async () => {
        const log: PipelineLog = { repository: request.repository, commit: request.commit, main: request.main };
        const created: { id: string | null | undefined } = { id: null };
        const steps = recordSteps(this.capabilities, log, this.capabilities.clock.wall(), async (step) => {
          if (created.id != null) await setPipelineStep(this.capabilities, created.id, `site: ${step}`);
        });
        const into: MergeInto = {
          main: request.main,
          base: request.base,
          bytes: (tree) =>
            squashBytes({
              tree,
              main: request.main,
              user: request.user,
              app: new URL(request.app),
              seconds: request.seconds,
              message: request.message,
            }),
        };
        let attempt: Attempt;
        {
          await using slot = await gateSlot(this.capabilities, name);
          if (slot == null)
            throw new Error("the merge of the publish waited 60 minutes for a free slot: publish again");
          const until = this.capabilities.clock.wall() + RUNNING_MS;
          await hold.set({ pipeline: "", until, taken: true });
          try {
            attempt = await this.pipeline(
              request.repository,
              request.commit,
              into,
              steps,
              async (merge) => {
                // The hold has the pipeline id before its row exists: its run has the slot and the
                // Container, so the row starts `running`.
                const id = pipelineIdOf({ kind: "build", repository: request.repository, commit: merge.oid }, 1);
                await hold.set({ pipeline: id, until, taken: true });
                created.id = id;
                await newPublishPipeline(
                  this.capabilities,
                  { kind: "build", repository: request.repository, branch: "main", commit: merge.oid, pushedBy: null },
                  isoTime(this.capabilities.clock.wall()),
                  { state: "running" },
                );
                await beginStage(this.capabilities, id, "site", null);
              },
              () => {
                if (created.id == null) throw new Error("the merge of publish has no build pipeline");
                return created.id;
              },
            );
          } catch (error) {
            if (created.id != null) {
              const message = error instanceof Error ? error.message : String(error);
              await this.owner.finish(
                created.id,
                {
                  built: { errors: `the build stopped:\n${message}`, state: "stopped", steps: steps.end() },
                  step: "site",
                },
                (site) => this.narrate(created.id ?? this.doName(), site),
              );
            }
            throw error;
          }
          if ("conflicts" in attempt) {
            await hold.clear();
            return attempt;
          }
          if (created.id == null || attempt.merge == null) throw new Error("the merge gave no pipeline");
          const built = await this.owner.finish(created.id, attempt, (site) =>
            this.narrate(created.id ?? this.doName(), site),
          );
          await hold.clear();
          ended({ ...log, commit: attempt.merge.oid }, built);
          return { merge: attempt.merge, pipelineId: created.id, built };
        }
      });
    });
  }

  /** Builds commit, or the squash of its merge into main (`into`), in a new Container. `onMerge`
   * is called with the squash commit as soon as it is made, before its steps run. `siteOf` gives
   * what makes the site: the id of its pipeline, whose hash is the site id (ADR 33). */
  private async pipeline(
    repository: string,
    commit: string,
    into: MergeInto | null | undefined,
    steps: Steps,
    onMerge: ((merge: Merge) => Promise<void>) | null | undefined,
    siteOf: () => string,
  ): Promise<Attempt> {
    await steps.next("Container start");
    await using box = await this.box(repository);
    const { container } = box;
    // The first command waits for the Container to run.
    const ready = await run(container, ["true"], "/", COMMAND_TIMEOUT_MS);
    if (ready.code !== 0) {
      return {
        built: { errors: `the Container did not start:\n${tail(ready.output)}`, state: "stopped", steps: steps.end() },
        merge: null,
        step: "Container start",
      };
    }
    await steps.next("git checkout");
    const sourceUrl = `http://${SOURCE_HOST}/${repository}.git`;
    const checkoutOnce = async (): Promise<CommandResult> => {
      const reset = await run(container, ["rm", "-rf", SOURCE], "/", COMMAND_TIMEOUT_MS);
      if (reset.code !== 0) return reset;
      const init = await run(container, ["git", "init", "-q", SOURCE], "/", COMMAND_TIMEOUT_MS);
      if (init.code !== 0) return init;
      // http.lowSpeedTime ends a stalled transfer before the command deadline.
      const fetch = await run(
        container,
        [
          "git",
          "-c",
          "http.lowSpeedLimit=1",
          "-c",
          "http.lowSpeedTime=15",
          "fetch",
          "-q",
          "--no-tags",
          sourceUrl,
          commit,
          ...(into?.main == null ? [] : [into.main]),
        ],
        SOURCE,
        GIT_TIMEOUT_MS,
      );
      if (fetch.code !== 0) return fetch;
      return await run(container, ["git", "checkout", "-q", "--detach", commit], SOURCE, COMMAND_TIMEOUT_MS);
    };
    const fetched = await retryCommand(checkoutOnce, {
      attempts: TRANSIENT_ATTEMPTS,
      retry: (result) => result.code !== 0,
      onRetry: (result, next) => {
        console.log(
          JSON.stringify({
            message: "aula-cloud build retry",
            repository,
            commit,
            step: "git checkout",
            next,
            code: result.code,
            output: brief(result.output),
          }),
        );
      },
    });
    if (fetched.code !== 0) {
      return {
        built: {
          errors: `git checkout failed: the Container could not get ${commit} of ${repository}:\n${tail(fetched.output)}`,
          state: "stopped",
          steps: steps.end(),
        },
        merge: null,
        step: "git checkout",
      };
    }
    let merge: Merge | null | undefined = null;
    if (into != null) {
      await steps.next("merge");
      const merged = await squashMerge(container, into, commit);
      if ("conflicts" in merged) {
        steps.end();
        return merged;
      }
      merge = merged;
      if (onMerge != null) await onMerge(merge);
    }
    let initialVoice: "any" | "cloud" = "any";
    let aulaVersion: string | null | undefined = null;
    for (const [name, command] of STEPS) {
      await steps.next(name);
      if (name === "aula site") {
        aulaVersion = await containerAulaVersion(container);
        const refused = aulaVersion == null ? NO_CLI : tooOldAula(aulaVersion, AULA_VERSION);
        if (refused != null)
          return { built: { errors: refused, state: "failed", steps: steps.end() }, merge, step: name };
        const file = await containerCat(container, `${SOURCE}/aula.json`);
        const config = parseJson(file.output);
        initialVoice =
          config._tag === "Right" && typeof Reflect.get(Object(config.right), "cloud") === "string" ? "cloud" : "any";
        const language: unknown = config._tag === "Right" ? Reflect.get(Object(config.right), "language") : null;
        const expected = settings(this.env).language;
        if (typeof language === "string" && language !== expected)
          return {
            built: {
              errors: `the repository is in ${language}: this install builds repositories in ${expected}`,
              state: "failed",
              steps: steps.end(),
            },
            merge,
            step: name,
          };
      }
      const timeout = name === "aula site" ? BUILD_TIMEOUT_MS : COMMAND_TIMEOUT_MS;
      const ran = await retryCommand(() => run(container, command, SOURCE, timeout), {
        attempts: TRANSIENT_ATTEMPTS,
        // npm ci is network-bound (a transient registry or hosted file error retries); the other
        // steps retry only when a command ran past its deadline.
        retry: (result) => result.code !== 0 && (name === "npm ci" || result.code === TIMED_OUT),
        onRetry: (result, next) => {
          console.log(
            JSON.stringify({
              message: "aula-cloud build retry",
              repository,
              commit,
              step: name,
              next,
              code: result.code,
              output: brief(result.output),
            }),
          );
        },
      });
      if (ran.code !== 0) {
        return {
          built: { errors: `${name} failed:\n${tail(ran.output)}`, state: "failed", steps: steps.end() },
          merge,
          step: name,
        };
      }
    }
    if (aulaVersion == null) throw new Error("the step aula site ran with no aula");
    const metadataFile = await containerCat(container, METADATA_FILE);
    const parsed =
      metadataFile.code === 0
        ? parseMetadata(metadataFile.output, aulaVersion)
        : { refused: noMetadata(metadataFile.output) };
    if ("refused" in parsed)
      return { built: { errors: parsed.refused, state: "failed", steps: steps.end() }, merge, step: "aula site" };
    const metadata = parsed.value;
    const timedSteps = (): readonly StepTime[] => withMetadataTimes(steps.end(), metadata);
    if (metadata.result === "failed") {
      return {
        built: { errors: `aula site failed:\n${errorsText(metadata.errors)}`, state: "failed", steps: timedSteps() },
        merge,
        step: "aula site",
      };
    }
    const refuse = (check: string): Attempt => ({
      built: { errors: `the site of aula site is refused: ${check}`, state: "failed", steps: timedSteps() },
      merge,
      step: "aula site",
    });
    if (metadata.aula !== aulaVersion || !/^\d+\.\d+\.\d+(-[a-zA-Z0-9.-]+)?$/.test(metadata.aula))
      return refuse("invalid aula version");
    const script = { aula: metadata.aula, videos: metadata.videos, cues: metadata.cues };
    const pipelineId = siteOf();
    const thumbnails = await readVideoThumbnails(metadata.videos, (file) => containerBytes(container, file));
    if ("refused" in thumbnails) return refuse(thumbnails.refused);
    for (const { id, png } of thumbnails.files) {
      await this.capabilities.bindings.BUNDLES.put(thumbnailKey(pipelineId, id), png, {
        httpMetadata: { contentType: "image/png" },
        ...once(),
      });
    }
    await steps.next("hosted files");
    // Each CDN file of the site is in R2 with the SHA-256 of its row before the build passes: a
    // viewer never waits for aula's CDN.
    for (const file of metadata.cdn) {
      const got = await mirrorCdn(this.capabilities, file.key, file.sha256);
      if ("refused" in got) {
        return {
          built: { errors: `hosted files failed:\n${got.refused.message}`, state: "failed", steps: timedSteps() },
          merge,
          step: "hosted files",
        };
      }
    }
    await steps.next("store");
    // The player: one copy of each file in R2, by the SHA-256 of its bytes. The Container sends
    // `aula-npm/` only when R2 does not have the player `npm.id`.
    const player = metadata.npm.id;
    if ((await readPlayer(this.capabilities, player)) == null) {
      const files = await container.exec(["tar", "-C", `${OUT}/${NPM_FOLDER}`, "-c", "."], { stderr: "ignore" });
      if (files.stdout == null) throw new Error("the Container gave no output for the tar of aula-npm/");
      const stored = await storePlayer(this.capabilities, files.stdout, player);
      if (stored._tag === "Left") return refuse(stored.left.message);
      if ((await files.exitCode) !== 0) return refuse(`the tar of ${NPM_FOLDER} failed in the Container`);
    }
    const npm = await readPlayer(this.capabilities, player);
    if (npm == null || !Object.hasOwn(npm, metadata.npm.lite)) {
      return refuse(`its lite page ${metadata.npm.lite} is not a file of ${NPM_FOLDER}`);
    }
    // The site of the pipeline (ADR 33): a key that R2 has is not written again.
    const id = await siteId(siteOf());
    const kept = await keptSite(this.capabilities, id);
    if (kept != null) {
      return {
        built: { site: kept.id, videos: kept.videos, stage: "site", initialVoice, script, steps: timedSteps() },
        merge,
        step: null,
        snapshot: `${JSON.stringify(metadata.snapshot)}\n`,
      };
    }
    const execStart = this.capabilities.clock.wall();
    const tar = await container.exec(
      [
        "tar",
        "-C",
        OUT,
        "-c",
        // The tar of the Container is BusyBox's: it has no --anchored, and an --exclude of `./path`
        // matches only that path from OUT, with the files in it.
        `--exclude=./${NPM_FOLDER.slice(0, -1)}`,
        `--exclude=./${CDN_FOLDER.slice(0, -1)}`,
        ".",
      ],
      { stderr: "ignore" },
    );
    // The time to start tar in the Container; storeSite logs the rest of the store.
    console.log(
      JSON.stringify({
        message: "aula-cloud store exec",
        repository,
        commit,
        ms: this.capabilities.clock.wall() - execStart,
      }),
    );
    if (tar.stdout == null) throw new Error("the Container gave no output for the tar of the site");
    // The output of the Container is user input: the checks of storeSite.
    const stored = await storeSite(this.capabilities, tar.stdout, id, metadata, player);
    // A refusal can stop reading the tar early: its Container then goes with the pipeline.
    if (stored._tag === "Left") return refuse(stored.left.message);
    if ((await tar.exitCode) !== 0) throw new Error("the tar of the site failed in the Container");
    return {
      built: {
        site: stored.right.id,
        videos: stored.right.videos,
        stage: "site",
        initialVoice,
        script,
        steps: timedSteps(),
      },
      merge,
      step: null,
      snapshot: `${JSON.stringify(metadata.snapshot)}\n`,
    };
  }

  /** A new Container for a pipeline on repository: no Internet, the repository's git at http://source/
   * (with a read token that only the Worker holds), and reads of npm and of aula's hosted files. */
  private async box(input: string | string[]): Promise<Box> {
    const container = this.ctx.container;
    if (container == null)
      throw new Error(
        "the Pipeline has no Container: the Wrangler config must give it one (run npx aula-cloud wrangler)",
      );
    await stopContainer(container);
    let cleanup: (() => Promise<void>) | null | undefined;
    if (typeof input === "string") {
      const repository = input;
      const repo = await openRepository(this.capabilities, repository);
      if (repo == null) throw new Error(`there is no repository ${repository}`);
      const token = await repo.createToken("read", 3600);
      cleanup = async () => {
        using _close = repo;
        await repo.revokeToken(token.id);
      };
      const { remote } = await repo.info();
      const source = this.ctx.exports.Source({ props: { remote, password: password(token), repository } });
      await container.interceptOutboundHttp(SOURCE_HOST, source);
    } else {
      const narration = this.ctx.exports.Narration({ props: { voices: input } });
      await container.interceptOutboundHttp(NARRATION_HOST, narration);
    }
    await container.interceptOutboundHttps(REGISTRY, this.ctx.exports.Registry);
    const hosted = this.ctx.exports.Hosted;
    await container.interceptOutboundHttps(await hostedHost(), hosted);
    // A root whose `cloud` is this app gets its hosted files from the app. An app of `aula-cloud
    // dev` is on localhost, which the Container cannot reach.
    const { app } = settings(this.capabilities.bindings);
    if (app.protocol === "https:") await container.interceptOutboundHttps(app.host, hosted);
    const image = container.images["base"];
    if (image == null)
      throw new Error(
        "the Pipeline has no image base: the Wrangler config must give it one (run npx aula-cloud wrangler)",
      );
    // The alarm ended the pipeline of this run (its deadline passed) and stopped its Container: start no
    // new one.
    if (this.owner.hold.ended()) throw new Error("the pipeline passed its deadline");
    container.start({ image, enableInternet: false, instance: "standard-2", env: ENV });
    return {
      container,
      [Symbol.asyncDispose]: async () => {
        await using _revoke = {
          [Symbol.asyncDispose]: async () => {
            await cleanup?.();
          },
        };
        await stopContainer(container);
      },
    };
  }
}

const KINDS: Readonly<Record<PipelineKind, Kind>> = {
  build: {
    run: async (pipeline, row, steps) => await pipeline.buildAttempt(row, steps),
  },
};

/** The Durable Object of the publish lock of a repository (`publish:<repository>`): one publish
 * at a time in the repository. It keeps no Container of its own: the merge and build runs as a
 * Pipeline of the squash commit, and the merge bytes are made by the Pipeline's Container. */
export class Publisher extends DurableObject<Env> {
  private readonly capabilities = create(this.env);
  private readonly lock: Lock = { tail: Promise.resolve() };

  /** Publishes the head commit of a draft whose build passed: one squash commit on main, and the
   * archive ref `refs/archive/<draft>/published-<version>` at the commit. The title of the version
   * is the name of the draft; `user` publishes it, and so accepts it. */
  async publish(repository: string, draft: string, commit: string, user: string): Promise<Published> {
    return locked(this.lock, () => this.publishNow(repository, draft, commit, user));
  }

  private async publishNow(repository: string, draft: string, commit: string, user: string): Promise<Published> {
    if (draft === "main") return { refused: "main is the published history: publish a draft" };
    if ((await archivedRepository(this.capabilities, repository)) != null) {
      return { refused: `the repository ${repository} is archived` };
    }
    const draftPipeline = await currentPipeline(this.capabilities, "build", repository, commit);
    if (draftPipeline == null) {
      const newest = (await pipelinesOf(this.capabilities, repository, commit)).find((row) => row.kind === "build");
      if (newest == null || pipelineIsActive(newest)) {
        return { refused: `the build of ${commit} has not ended: call list, and publish when it has links` };
      }
      const stored = await readPipeline(this.capabilities, newest.id);
      const errors = stored != null && "errors" in stored ? stored.errors : (newest.error ?? "");
      if (newest.state === "refused") return { refused: `${commit} was refused its build: ${errors}` };
      if (newest.state === "stopped") {
        return {
          refused: `the build of ${commit} stopped: retry the pipeline ${newest.id}, and publish when it has links`,
        };
      }
      return {
        refused: `${commit} failed its build: fix the errors that list gives, push, and publish the new commit`,
      };
    }
    const built = await readPipeline(this.capabilities, draftPipeline.id);
    if (built == null)
      return { refused: `the build of ${commit} has not ended: call list, and publish when it has links` };
    if ("errors" in built) {
      return {
        refused:
          built.state === "refused"
            ? `${commit} was refused its build: ${built.errors}`
            : `${commit} failed its build: fix the errors that list gives, push, and publish the new commit`,
      };
    }
    const snapshot = await readSnapshot(this.capabilities, draftPipeline.id);
    if (snapshot == null) return { refused: `the build of ${commit} has no snapshot: push a new commit` };
    using repo = await openRepository(this.capabilities, repository);
    if (repo == null) return { refused: `there is no repository ${repository}: call remote, then push a draft` };
    const { remote: url } = await repo.info();
    const token = await repo.createToken("write", PUBLISH_SECONDS);
    await using _revoke = {
      [Symbol.asyncDispose]: async () => {
        await repo.revokeToken(token.id);
      },
    };
    const auth = { username: "x", password: password(token) };
    const refs = await gitRefs(repo);
    const head = refs.find(({ ref }) => ref === `refs/heads/${draft}`)?.oid;
    if (head == null) return { refused: `${repository} has no draft ${draft}: push it first` };
    if (head !== commit) {
      return { refused: `the draft ${draft} is at ${head}, not ${commit}: review its newest commit, then publish it` };
    }
    const main = refs.find(({ ref }) => ref === MAIN)?.oid;
    const versions = await versionsAt(this.capabilities, repository, main);
    const history = await historyOf(repo, commit);
    const base = publishBase(versions, history);
    const squashed = squashedOf(history, base?.commit, versions);
    if (squashed.length === 0) {
      return {
        refused: `${commit} has nothing new to publish${base == null ? "" : `: version ${String(base.version.number)} has it`}`,
      };
    }
    const number = versions.length + 1;
    const message = versionMessage({
      title: await displayDraftName(this.capabilities, repository, draft),
      draft,
      source: commit,
      publishedBy: user,
      aula: snapshot.aula,
      squashed,
    });
    const at = Math.floor(this.capabilities.clock.wall() / 1000);
    const { app } = settings(this.capabilities.bindings);
    const bytes = (tree: string): Uint8Array => squashBytes({ tree, main, user, app, seconds: at, message });
    const treeOf = async (oid: string): Promise<string> => {
      const read = await repo.readCommit(oid);
      if (read == null) throw new Error(`${repository} has no commit ${oid}`);
      return read.treeHash;
    };
    // The merge base: main when the draft has it, else the base of the version.
    const mergeBase = main != null && history.has(main) ? main : base?.commit;
    if (main != null && mergeBase == null) {
      return {
        refused: `the draft ${draft} has no commit of main: make the draft from main (git switch -c <name> origin/main), or merge main into it`,
      };
    }
    const sameTree =
      main == null || mergeBase === main || (mergeBase != null && (await treeOf(main)) === (await treeOf(mergeBase)));
    let squash: string;
    let pack: Uint8Array;
    let result: Built;
    if (sameTree) {
      const object = bytes(await treeOf(commit));
      squash = await objectId("commit", object);
      pack = await onePack("commit", object);
      result = built;
    } else {
      const merged = await this.capabilities.bindings.PIPELINE.getByName(
        `publish:${repository}:${commit}:merge`,
      ).publishMerge({
        repository,
        commit,
        main,
        base: mergeBase,
        user,
        app: app.href,
        seconds: at,
        message,
      });
      if ("conflicts" in merged) {
        return {
          refused: `${commit} conflicts with main (${main}) in ${merged.conflicts.join(", ")}: pull main, merge it into the draft (never rebase), fix these files, push and publish again`,
        };
      }
      if ("errors" in merged.built) {
        return {
          refused: `the merge of ${commit} with main (${main}) failed its build: pull main, merge it into the draft (never rebase), fix the errors, push and publish again\n${merged.built.errors}`,
        };
      }
      squash = merged.merge.oid;
      pack = merged.merge.pack;
      result = merged.built;
    }
    const archive = archiveRef(draft, "published", number);
    const refused = await pushRefs(
      this.capabilities,
      url,
      auth,
      [
        { ref: MAIN, old: main, next: squash },
        { ref: archive, old: null, next: commit },
      ],
      pack,
    );
    if (refused.includes(MAIN)) return { refused: "main moved during publish: publish again" };
    if (refused.length > 0) throw new Error(`Artifacts refused ${refused.join(", ")} of the publish of ${commit}`);
    if (sameTree) {
      // The pipeline of the squash is a copy of the draft commit's current pipeline: the same tree, no
      // Container. It has its own id, so its result and snapshot are new objects. Its row is made
      // `passed` in one statement, after its result is in R2.
      const input: PipelineStart = { kind: "build", repository, branch: "main", commit: squash, pushedBy: null };
      const copy = pipelineIdOf(input, 1);
      await this.capabilities.bindings.PIPELINE.getByName(copy).publishCopy(input, draftPipeline.id);
    }
    const now = isoTime(at * 1000);
    await refMoved(this.capabilities, repository, MAIN, squash, now);
    await refMoved(this.capabilities, repository, archive, commit, now);
    const version = parseVersion({ hash: squash, message, date: now }, number);
    if ("refused" in version) throw new Error(version.refused);
    await versionsKept(this.capabilities, repository, squash, [version, ...versions]);
    return { version, merged: !sameTree, built: result };
  }
}

/** Logs the end of a build: its result, and the time of each step. */
function ended(log: PipelineLog, built: Built): void {
  const total = (built.steps ?? []).reduce((sum, { ms }) => sum + ms, 0);
  const result = "errors" in built ? "failed" : "passed";
  console.log(JSON.stringify({ message: "aula-cloud build ended", ...log, result, total, steps: built.steps }));
}

/** Merges commit into main with git, before any code of the repository runs, with the merge base
 * of `into` (git's own when it is null), and stores the squash commit of the result: the bytes that
 * the Worker wrote, with one parent, main. Checks it out. The squash commit and the pack of its new
 * objects, or the files in conflict. */
async function squashMerge(container: Container, into: MergeInto, commit: string): Promise<Merge | Conflicts> {
  const merged = await run(
    container,
    [
      "git",
      "merge-tree",
      "--write-tree",
      "--name-only",
      "--no-messages",
      ...(into.base == null ? [] : [`--merge-base=${into.base}`]),
      into.main,
      commit,
    ],
    SOURCE,
    COMMAND_TIMEOUT_MS,
  );
  const lines = merged.output
    .trim()
    .split("\n")
    .filter((line) => line !== "");
  if (merged.code === 1) return { conflicts: lines.slice(1) };
  const tree = lines[0] ?? "";
  if (merged.code !== 0 || !COMMIT.test(tree))
    throw new Error(`git merge-tree failed in the Container:\n${merged.output}`);
  const object = into.bytes(tree);
  const oid = await objectId("commit", object);
  const stored = await runCommand(container, ["git", "hash-object", "-t", "commit", "-w", "--stdin"], {
    cwd: SOURCE,
    env: ENV,
    stderr: "combined",
    timeoutMs: COMMAND_TIMEOUT_MS,
    stdin: new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(object);
        controller.close();
      },
    }),
  });
  // The Container must store the bytes that the Worker wrote.
  if (stored.code !== 0 || stored.output.trim() !== oid) {
    throw new Error(`the Container did not store the squash commit ${oid}: ${stored.output}`);
  }
  const checkout = await run(container, ["git", "checkout", "-q", "--detach", oid], SOURCE, COMMAND_TIMEOUT_MS);
  if (checkout.code !== 0) throw new Error(`git checkout of the squash commit failed:\n${checkout.output}`);
  // `--revs` reads one revision per line: the squash commit, then the two commits that the
  // repository already has.
  const input = `${oid}\n^${into.main}\n^${commit}\n`;
  const packed = await container.exec(["git", "pack-objects", "--revs", "--stdout", "-q"], {
    cwd: SOURCE,
    env: ENV,
    stderr: "ignore",
    signal: AbortSignal.timeout(COMMAND_TIMEOUT_MS),
    stdin: new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode(input));
        controller.close();
      },
    }),
  });
  const { stdout, exitCode } = await packed.output();
  if (exitCode !== 0) throw new Error("git pack-objects failed in the Container");
  return { oid, pack: new Uint8Array(stdout) };
}

/** The repository's git for the Container (http://source/<repository>.git): git's smart HTTP to
 * Artifacts with the read token of the pipeline, for a fetch only. */
export class Source extends WorkerEntrypoint<Env, { remote: string; password: string; repository: string }> {
  private readonly capabilities = create(this.env);

  override async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const service = /^\/[^/]+\.git(\/info\/refs|\/git-upload-pack)$/.exec(url.pathname)?.[1];
    const read =
      (service === "/info/refs" && request.method === "GET" && url.searchParams.get("service") === "git-upload-pack") ||
      (service === "/git-upload-pack" && request.method === "POST");
    if (service == null || !read) return new Response("the Container may only fetch\n", { status: 403 });
    const headers = new Headers();
    for (const name of ["content-type", "content-encoding", "content-length", "accept", "git-protocol"]) {
      const value = request.headers.get(name);
      if (value != null) headers.set(name, value);
    }
    headers.set("Authorization", `Basic ${btoa(`x:${this.ctx.props.password}`)}`);
    return this.capabilities.http(this.ctx.props.remote + service + url.search, {
      method: request.method,
      headers,
      body: request.body,
      redirect: "manual",
      signal: AbortSignal.timeout(SOURCE_TIMEOUT_MS),
    });
  }
}

/** npm's registry for `npm ci` in the Container: GET and HEAD only, so that nothing is published. */
export class Registry extends WorkerEntrypoint<Env> {
  private readonly capabilities = create(this.env);

  override async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (url.hostname !== REGISTRY || (request.method !== "GET" && request.method !== "HEAD")) {
      return new Response(`the Container may only read ${REGISTRY}\n`, { status: 403 });
    }
    // Local development can exercise an unpublished CLI from the same packed checkout as the site.
    if (settings(this.env).app.hostname === "localhost" && url.pathname.startsWith("/@beff/aula-cli/-/")) {
      const packed = await this.env.BUNDLES.get("dev" + url.pathname);
      if (packed != null) return new Response(packed.body);
    }
    return this.capabilities.http(url, {
      method: request.method,
      headers: { accept: request.headers.get("accept") ?? "*/*" },
      signal: AbortSignal.timeout(REGISTRY_TIMEOUT_MS),
    });
  }
}

/** aula's CDN files for the Container: a GET of `/aula-cdn/<key>` of aula's CDN or of the app,
 * from R2, which gets a missing file from aula's CDN (`readCdn`). Nothing else. */
export class Hosted extends WorkerEntrypoint<Env> {
  private readonly capabilities = create(this.env);

  override async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const host = url.hostname === (await hostedHost()) || url.host === settings(this.capabilities.bindings).app.host;
    const key = host && url.pathname.startsWith(`/${CDN_FOLDER}`) ? url.pathname.slice(CDN_FOLDER.length + 1) : null;
    const hosted = key != null && request.method === "GET" ? await readCdn(this.capabilities, key) : null;
    if (hosted == null) return new Response("the Container may only get aula's hosted files\n", { status: 403 });
    if ("refused" in hosted) return new Response(`${hosted.refused.message}\n`, { status: 404 });
    return new Response(hosted.object.body);
  }
}

/** The branch that a push event moves or deletes: `commit` is null when the push deletes it;
 * `pusher` is the email of its committer (the person of the push). */
interface PushEvent {
  readonly repository: string;
  readonly branch: string;
  readonly commit: string | null | undefined;
  readonly pusher: string | null | undefined;
}

/** The committer email of the commit `commit` in the commits of the push `payload`, or null. */
function pusherOf(payload: unknown, commit: string): string | null | undefined {
  const commits: unknown = Reflect.get(Object(payload), "commits");
  if (!Array.isArray(commits)) return null;
  for (const entry of commits) {
    if (Reflect.get(Object(entry), "id") !== commit) continue;
    const committer: unknown = Reflect.get(Object(entry), "committer");
    const email: unknown = Reflect.get(Object(committer), "email");
    if (typeof email === "string" && email !== "") return email;
  }
  return null;
}

/** The branch and commit that a push event brings, or null for another event. */
function pushed(event: unknown): PushEvent | null | undefined {
  const source: unknown = Reflect.get(Object(event), "source");
  const payload: unknown = Reflect.get(Object(event), "payload");
  const repository: unknown = Reflect.get(Object(source), "repoName");
  const ref: unknown = Reflect.get(Object(payload), "ref");
  const after: unknown = Reflect.get(Object(payload), "after");
  if (Reflect.get(Object(event), "type") !== "cf.artifacts.repo.pushed") return null;
  if (typeof repository !== "string" || typeof ref !== "string" || typeof after !== "string") return null;
  if (!ref.startsWith("refs/heads/")) return null;
  const branch = ref.slice("refs/heads/".length);
  if (branch === "") return null;
  if (after === ZERO) return { repository, branch, commit: null, pusher: null };
  if (!COMMIT.test(after)) return null;
  return { repository, branch, commit: after, pusher: pusherOf(payload, after) };
}

/** The Workflow of each push event of Artifacts (triggers.events of wrangler.base.jsonc): it writes
 * the head of the branch in the cache, and builds the commit of a branch that is not main. */
export class Build extends WorkflowEntrypoint<Env> {
  private readonly capabilities = create(this.env);

  override async run(event: Readonly<WorkflowEvent<unknown>>, step: WorkflowStep): Promise<null> {
    const push = pushed(event.payload);
    if (push == null) return null;
    const archived = await step.do(
      "archived",
      { retries: { limit: 0, delay: 0 }, timeout: "1 minute" },
      async () => (await archivedRepository(this.capabilities, push.repository)) != null,
    );
    if (archived) return null;
    const pusher = await step.do("head", { retries: { limit: 0, delay: 0 }, timeout: "1 minute" }, async () => {
      await refMoved(
        this.capabilities,
        push.repository,
        `refs/heads/${push.branch}`,
        push.commit,
        event.timestamp.toISOString(),
      );
      if (push.pusher != null || push.commit == null) return push.pusher == null ? null : push.pusher;
      using repo = await openRepository(this.capabilities, push.repository);
      const read = repo == null ? null : await repo.readCommit(push.commit);
      const email = read?.committer.email;
      return email == null ? null : email;
    });
    const commit = push.commit;
    if (commit == null || push.branch === "main") return null;
    // The step waits for the run of the pipeline: longer than its three deadlines (2 + 60 + 60
    // minutes). The deadlines end the pipeline, not this step.
    await step.do("build", { retries: { limit: 0, delay: 0 }, timeout: "185 minutes" }, async () => {
      const input: PipelineStart = {
        kind: "build",
        repository: push.repository,
        branch: push.branch,
        commit,
        pushedBy: pusher,
      };
      const pipeline = this.capabilities.bindings.PIPELINE.getByName(pipelineIdOf(input, 1));
      await pipeline.accept(input, event.timestamp.toISOString());
      await pipeline.run();
      return null;
    });
    return null;
  }
}
