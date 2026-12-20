// The jobs of the app: each commit that a push brings to a branch of a repository gets a `build`
// Job in a Container, and publish merges in one. Artifacts sends a push event to the Workflow
// `Build`, which asks the Durable Object `Job` of the first job of the commit to accept it (the git
// proxy accepted it already when the push came through it) and to run it. The Job owns its job
// (job.ts, ADR 39): its states, its deadlines and its row. The Job starts a Container (container/Dockerfile of @beff/aula-cloud) that runs the
// normal CLI: `npm ci`, then `aula build --json-metadata aula-build.json --narration
// http://narration`, the build API of contract 1 (reference/build.md of @beff/aula-method). After
// `aula build` the job draws the thumbnail of each video (`aula preview <out> thumbnail --video
// <id>`) and stores each PNG in R2 with the job. Before
// `aula build`, the Worker reads the version of the installed @beff/aula-cli: an aula older than the
// first of contract 1 cannot write a metadata file. Then it reads only the metadata file
// (metadata.ts). `POST /start` of the narration service refuses another contract or language in one
// line, which becomes the error of the build. Before the build passes, R2 gets each hosted file of
// `hosted` of the metadata file (hosted.ts). The Worker stores the files of `player.files` one time
// each (player-files.ts) and the other files of `dist/` with `storeSite` (upload.ts), with what the
// metadata file says of the site, and writes the job in R2 at jobs/<job id>.json:
// the site and its videos, or the errors, its snapshot at jobs/<job id>.snapshot.json, each
// thumbnail at jobs/<job id>/<video>/thumbnail.png, and records the job in D1 (records.ts). A
// commit has a list of `build` jobs; the newest one that passed is its current job, and its site
// is the link of the commit. The changes of a commit are made on demand from two snapshots
// (changes.ts, changes-for.ts); no diff is stored.
//
// The Container runs code that a chat wrote, so:
// - it starts with no Internet. Its requests go through the Worker, which lets through only reads
//   of registry.npmjs.org (for `npm ci`) and GET requests of aula's hosted files (`aula build`
//   narrates with the voice weights of aula's host, or of the app when the root's aula.json names
//   it as its `cloud`): each such URL ends in /<sha256>/<name>, and the Worker answers it from R2,
//   which gets a missing file from aula's host (`readHosted`);
// - it asks the Worker for the speech of Cloudflare AI at http://narration/ (narration-worker.ts), and
//   gives it each finished cue there;
// - it gets the commit with git from http://source/, which the Worker answers with a read token of
//   the repository: the Container holds no token, and a push there is refused;
// - its output is user input: the site goes through the checks of `storeSite`, and the squash
//   commit of a publish that merges must be the bytes that the Worker wrote (squash.ts).
//
// Publish adds one squash commit to main (ADR 31): its message is a `Version`. When the result has
// the tree of the draft commit, the Worker writes the commit and no Container runs: the build job
// of the squash is a copy of the draft commit's current job. Else the Container merges the draft
// into main with the merge base of `publishBase`, and builds the result as a new job.

import type { Capabilities } from "@beff/diy";
import {
  DurableObject,
  WorkerEntrypoint,
  WorkflowEntrypoint,
  type WorkflowEvent,
  type WorkflowStep,
} from "cloudflare:workers";

import {
  type BuildMetadata,
  METADATA_FILE as METADATA,
  noMetadata,
  parseVersion,
  type Snapshot,
  type Version,
  versionMessage,
} from "aula-cloud-core";
import { parseJson } from "aula-engine/errors";

import { type WallClockCapability, create, isoTime, parseTime } from "./capabilities.ts";
import { type CommandResult, retryCommand, runCommand, stopContainer, TIMED_OUT } from "./container.ts";
import { type Env, settings } from "./env.ts";
import { archiveRef, gitRefs, refMoved, versionsAt, versionsKept } from "./cache.ts";
import { buildSteps, errorsText, NO_CLI, parseMetadata, tooOldAula } from "./metadata.ts";
import { type HoldState, type Lock, locked } from "./hold.ts";
import { HOSTED_PATH, hostedHost, mirrorHosted, readHosted } from "./hosted.ts";
import { hasPlayer, playerId, storePlayer } from "./player-files.ts";
import { once } from "./r2.ts";
import { jobOwner, QUEUED_MS, RUNNING_MS, type Results } from "./job.ts";
import {
  archivedRepository,
  currentJob,
  jobEnded,
  jobIdOf,
  jobIsActive,
  jobOf,
  jobsOf,
  newestJob,
  newPublishJob,
  setJobStep,
  type JobKind,
  type JobRecord,
  type JobStart,
} from "./records.ts";
import { historyOf, MAIN, password, PUBLISH_SECONDS, pushRefs, repository as openRepository } from "./repos.ts";
import { objectId, onePack, publishBase, squashBytes, squashedOf } from "./squash.ts";
import { keptSite, siteId, storeSite } from "./upload.ts";

/** The version of @beff/aula, which the build of the Worker writes in (scripts/build.ts). */
declare const AULA_VERSION: string;

/** The time of one step of a job, in milliseconds. */
export interface StepTime {
  readonly step: string;
  readonly ms: number;
}

/** The result of a build job, in R2 at jobs/<job id>.json: the id of its site and the folder of
 * each video, or its errors and its end state (`failed`: the video or the repository is wrong;
 * `refused`: over `buildsPerPersonPerHour`; `stopped`: the cause is the install); and the time of
 * each step. */
export type Built = (
  | { readonly site: string; readonly videos: readonly string[] }
  | { readonly errors: string; readonly state: "failed" | "refused" | "stopped" }
) & {
  readonly steps?: readonly StepTime[] | null | undefined;
};

const jobKey = (jobId: string): string => `jobs/${jobId}.json`;
const snapshotKey = (jobId: string): string => `jobs/${jobId}.snapshot.json`;
/** The thumbnail of a video of a job, in R2. */
const thumbnailKey = (jobId: string, video: string): string => `jobs/${jobId}/${video}/thumbnail.png`;

/** The thumbnail PNG of a video of a job, or null when R2 does not have it. */
export async function readThumbnail(
  bucket: R2Bucket,
  jobId: string,
  video: string,
): Promise<R2ObjectBody | null | undefined> {
  return bucket.get(thumbnailKey(jobId, video));
}

/** The result of the job `jobId`, or null while it runs (or before it starts). */
export async function readJob(bucket: R2Bucket, jobId: string): Promise<Built | null | undefined> {
  const object = await bucket.get(jobKey(jobId));
  // The app wrote it.
  return object == null ? null : object.json<Built>();
}

/** The snapshot of the job `jobId` (`snapshot` of the metadata file of `aula build`), or null
 * when it has none (a failed job or an old one). */
export async function readSnapshot(bucket: R2Bucket, jobId: string): Promise<Snapshot | null | undefined> {
  const object = await bucket.get(snapshotKey(jobId));
  // The app wrote it.
  return object == null ? null : object.json<Snapshot>();
}

/** What a retry did: the new job, after it ran, or why the retry refused. */
export type Retried = { readonly job: JobRecord } | { readonly refused: string };

/** Retries the job `id` by hand: asks the Job of the next job of the same kind and input to start
 * it, when the newest job of the input is ended, and runs it. The retrying person `by` counts as the
 * start of its kind for `buildsPerPersonPerHour`. There are no automatic retries. */
export async function retryJob(env: Env, id: string, by: string): Promise<Retried> {
  const previous = await jobOf(env.DB, id);
  if (previous == null) return { refused: `there is no job ${id}` };
  if ((await archivedRepository(env.DB, previous.project)) != null) {
    return { refused: `the repository ${previous.project} is archived` };
  }
  const newest = (await newestJob(env.DB, previous)) ?? previous;
  const busy = (): Retried => ({
    refused: `the ${previous.kind} of ${previous.project}@${previous.commit} has a job that is not ended (${newest.kind} ${String(newest.n)} is ${newest.state}): retry it when it ends`,
  });
  if (jobIsActive(newest)) return busy();
  const input: JobStart = {
    kind: previous.kind,
    project: previous.project,
    branch: previous.branch,
    commit: previous.commit,
    video: previous.video,
    pushedBy: by,
  };
  const next = jobIdOf(input, newest.n + 1);
  if (!(await env.JOB.getByName(next).start(input, newest.n + 1))) {
    return {
      refused: `the ${previous.kind} of ${previous.project}@${previous.commit} has a newer job: call list, and retry its newest job`,
    };
  }
  const made = await jobOf(env.DB, next);
  if (made == null) throw new Error(`the retry made no job ${next}`);
  return { job: made };
}

/** The folder in the Container where the repository is, and where `aula build` writes its site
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
/** The longest `aula build` may take: each new cue waits for Cloudflare AI. */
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

/** The steps of a build, in the repository: each must pass. */
const STEPS: readonly (readonly [string, readonly string[]])[] = [
  ["npm ci", ["npm", "ci"]],
  [
    "aula build",
    ["./node_modules/.bin/aula", "build", "--json-metadata", METADATA, "--narration", `http://${NARRATION_HOST}`],
  ],
];

/** The Container of one job, with a read token of the repository in the Worker. Dispose of it. */
interface Box extends AsyncDisposable {
  readonly container: Container;
}

/** What a job logs on each line: the build it is. */
interface JobLog {
  readonly repository: string;
  readonly commit: string;
  readonly main: string | null | undefined;
}

/** The steps of a job. `next` ends the step now and starts the next one; `end` ends the last one.
 * Each end logs a JSON line (in `wrangler tail`, the Workers logs and the output of `aula-cloud
 * dev`), and each start writes the step where list reads it (`write`). */
interface Steps {
  next(step: string): Promise<void>;
  /** Shows `step` in list in place of the step now, with no new step: the progress of a step. */
  show(step: string): Promise<void>;
  end(): readonly StepTime[];
}

function recordSteps(
  capabilities: Capabilities<WallClockCapability>,
  log: JobLog,
  started: number,
  write: ((step: string) => Promise<void>) | null | undefined,
): Steps {
  const times: StepTime[] = [];
  // From the push (or the call of publish) to the start of the job.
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
    async show(name) {
      await write?.(name);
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

/** What a publish that merges gives the job: main, the merge base (null: git's own), and the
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

/** One kind of job: its run. */
interface Kind {
  readonly run: (job: Job, row: JobRecord, steps: Steps) => Promise<Attempt>;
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
 * place of the time of the whole `aula build` command. */
function withMetadataTimes(times: readonly StepTime[], metadata: BuildMetadata): readonly StepTime[] {
  const phases = buildSteps(metadata);
  return times.flatMap((entry) => (entry.step === "aula build" ? phases : [entry]));
}

/** Waits for a slot of the build gate for the merge of a publish `key`; closing the slot releases
 * it. Null when the key left the queue with no slot: the alarm of its Job ended its hold. The gate
 * is a Durable Object: its stub gives no disposable over RPC, so the Worker makes it here. */
async function gateSlot(env: Env, key: string): Promise<AsyncDisposable | null | undefined> {
  const gate = env.BUILD_GATE.getByName("gate");
  if (!(await gate.acquire(key))) return null;
  return { [Symbol.asyncDispose]: () => gate.release(key) };
}

/** The results of the jobs in R2 (`Results` of job.ts): the result JSON, and on a pass its
 * snapshot, each at a key of the job (ADR 33: written once). A write gives the result that R2 has
 * after it: when R2 had one, the first write wins. */
const resultsIn = (bucket: R2Bucket): Results => ({
  read: async (job) => await readJob(bucket, job),
  write: async (job, built, snapshot) => {
    if ((await bucket.put(jobKey(job), JSON.stringify(built), once())) == null) {
      const stored = await readJob(bucket, job);
      if (stored == null) throw new Error(`R2 refused the result of ${job} and has none`);
      return stored;
    }
    if (!("errors" in built) && snapshot != null) await bucket.put(snapshotKey(job), snapshot, once());
    return built;
  },
});

/** The key of the hold of a Job in its storage (hold.ts). */
const HOLD_KEY = "hold";
/** How often the alarm of a Job checks the hold of its job. */
const HOLD_CHECK_MS = 60_000;

/** One Durable Object per job, named by its job id: it owns its job (job.ts, ADR 39), runs the kind
 * of the job in its Container, and records its state, step, site and error in D1. The narration
 * service also asks it for the progress of its build. */
export class Job extends DurableObject<Env> {
  private readonly capabilities = create();
  private readonly lock: Lock = { tail: Promise.resolve() };
  /** The owner of the job of this Durable Object, with its hold of 2 or 60 minutes. The slot key of
   * the gate is the name of this Durable Object. */
  private readonly owner = jobOwner(this.capabilities, {
    name: this.ctx.id.name ?? "",
    db: this.env.DB,
    results: resultsIn(this.env.BUNDLES),
    gate: {
      acquire: async (key) => await this.env.BUILD_GATE.getByName("gate").acquire(key),
      release: async (key) => {
        await this.env.BUILD_GATE.getByName("gate").release(key);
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
    buildsPerPersonPerHour: settings(this.env).limits.buildsPerPersonPerHour,
  });

  override async alarm(): Promise<void> {
    await this.owner.hold.alarm();
  }

  /** The narration of the job: its steps, the refusal of `POST /start` (one line), the hashes of
   * the cues of `POST /cues`, the cues that R2 did not have and the cues that the Container gave.
   * Null before the step `aula build`. */
  private narration:
    | {
        steps: Steps;
        refused: string | null | undefined;
        cues: readonly string[] | null | undefined;
        total: number;
        made: Set<string>;
        asked: Set<string>;
      }
    | null
    | undefined = null;

  /** `POST /start` refused the build with `line`: the error of the build. */
  async narrationRefused(line: string): Promise<void> {
    if (this.narration != null) this.narration.refused = line;
  }

  /** The Container asked for the cues `cues`, and R2 does not have `missing`: they are the cues
   * that it can give. */
  async narrationCues(cues: readonly string[], missing: readonly string[]): Promise<void> {
    const narration = this.narration;
    if (narration == null) throw new Error("the Container asked for cues outside the step aula build");
    narration.cues = cues;
    narration.total = cues.length;
    narration.asked = new Set(missing);
    narration.made = new Set();
    await this.showNarration();
  }

  /** Whether the Container may give the cue `hash`: the build asked for it. */
  async expectsCue(hash: string): Promise<boolean> {
    return this.narration?.asked.has(hash) ?? false;
  }

  /** The Container gave the cue `hash`. */
  async narratedCue(hash: string): Promise<void> {
    this.narration?.made.add(hash);
    await this.showNarration();
  }

  /** The step of list: `aula build, 12/40 cues`, or `aula build` when the cues are done. */
  private async showNarration(): Promise<void> {
    const narration = this.narration;
    if (narration == null) return;
    const done = narration.total - narration.asked.size + narration.made.size;
    const step = done >= narration.total ? "aula build" : `aula build, ${String(done)}/${String(narration.total)} cues`;
    await narration.steps.show(step);
  }

  /** The name of this Durable Object: the job id for a job, or the name that publish gave its
   * helper. */
  private doName(): string {
    const name = this.ctx.id.name;
    if (name == null || name === "") throw new Error("a job runs in the Durable Object of its job id");
    return name;
  }

  /** Accepts the first job of a commit (`n` = 1), from the push or its push event: `accepted`, with
   * a deadline of 2 minutes. A commit that has a job does not change. */
  async accept(input: JobStart, createdAt: string): Promise<void> {
    await this.owner.accept(input, createdAt);
  }

  /** Starts the job `n` of a Retry and runs it: false when the newest job of the input is not
   * ended or a row has this `n`. */
  async start(input: JobStart, n: number): Promise<boolean> {
    if (!(await this.owner.start(input, n))) return false;
    await this.run();
    return true;
  }

  /** Runs the `accepted` job whose id is this object's name. A job in another state does nothing:
   * a push event that Artifacts sends twice, or late, runs no job. A job over
   * `buildsPerPersonPerHour` is `refused` and starts no Container. A job waits `queued` in the gate
   * for a free slot when `buildsAtOnce` jobs run. */
  async run(): Promise<void> {
    await locked(this.lock, async () => {
      const id = this.doName();
      await this.owner.run(async (row) => {
        const kind = KINDS[row.kind];
        if (kind == null) throw new Error(`there is no kind ${row.kind} of job ${id}`);
        const createdAt = parseTime(row.created_at);
        const started = Number.isNaN(createdAt) ? this.capabilities.clock.wall() : createdAt;
        const log: JobLog = { repository: row.project, commit: row.commit, main: null };
        const steps = recordSteps(this.capabilities, log, started, async (step) => {
          await setJobStep(this.env.DB, id, step);
        });
        let attempt: Attempt;
        try {
          attempt = await kind.run(this, row, steps);
        } catch (error) {
          // A thrown Container or install error ends the job as stopped, so list never leaves it
          // running.
          const message = error instanceof Error ? error.message : String(error);
          attempt = {
            built: { errors: `the build stopped:\n${message}`, state: "stopped", steps: steps.end() },
            merge: null,
            step: null,
          };
        }
        if ("conflicts" in attempt) throw new Error("a build job of a commit does not merge");
        ended(log, attempt.built);
        return { built: attempt.built, step: attempt.step, snapshot: attempt.snapshot };
      });
    });
  }

  /** The build of the commit of the job `row`, in the ones of its kind: a new Container for each
   * run. */
  async buildAttempt(row: JobRecord, steps: Steps): Promise<Attempt> {
    return await this.pipeline(row.project, row.commit, null, steps, null, () => row.id);
  }

  /** Runs the merge and build of a publish: merges the draft into main in a Container, makes the
   * squash commit and its pack with the bytes the Worker wrote, and builds it as a new `build` job
   * of the squash commit. Returns the files in conflict, or the merge and its job. */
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
    { readonly conflicts: readonly string[] } | { readonly merge: Merge; readonly jobId: string; readonly built: Built }
  > {
    return await locked(this.lock, async () => {
      const { hold } = this.owner;
      // A hold that a publish of this Durable Object left (it stopped) ends first.
      await hold.endLeft();
      const name = this.doName();
      await hold.set({ job: "", until: this.capabilities.clock.wall() + QUEUED_MS, taken: true });
      return await hold.run(async () => {
        const log: JobLog = { repository: request.repository, commit: request.commit, main: request.main };
        const created: { id: string | null | undefined } = { id: null };
        const steps = recordSteps(this.capabilities, log, this.capabilities.clock.wall(), async (step) => {
          if (created.id != null) await setJobStep(this.env.DB, created.id, step);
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
        const results = resultsIn(this.env.BUNDLES);
        let attempt: Attempt;
        {
          await using slot = await gateSlot(this.env, name);
          if (slot == null)
            throw new Error("the merge of the publish waited 60 minutes for a free slot: publish again");
          const until = this.capabilities.clock.wall() + RUNNING_MS;
          await hold.set({ job: "", until, taken: true });
          try {
            attempt = await this.pipeline(
              request.repository,
              request.commit,
              into,
              steps,
              async (merge) => {
                // The hold has the job id before its row exists: its run has the slot and the
                // Container, so the row starts `running`.
                const id = jobIdOf({ kind: "build", project: request.repository, commit: merge.oid }, 1);
                await hold.set({ job: id, until, taken: true });
                created.id = id;
                await newPublishJob(
                  this.env.DB,
                  { kind: "build", project: request.repository, branch: "main", commit: merge.oid, pushedBy: null },
                  isoTime(this.capabilities.clock.wall()),
                  { state: "running" },
                );
              },
              () => {
                if (created.id == null) throw new Error("the merge of publish has no build job");
                return created.id;
              },
            );
          } catch (error) {
            if (created.id != null) {
              const message = error instanceof Error ? error.message : String(error);
              const built = await results.write(
                created.id,
                { errors: `the build stopped:\n${message}`, state: "stopped", steps: steps.end() },
                null,
              );
              await jobEnded(this.capabilities, this.env.DB, created.id, built, null);
            }
            throw error;
          }
        }
        if ("conflicts" in attempt) {
          await hold.clear();
          return attempt;
        }
        if (created.id == null || attempt.merge == null) {
          throw new Error("the merge of publish gave no build job or squash commit");
        }
        const built = await results.write(created.id, attempt.built, attempt.snapshot);
        await jobEnded(this.capabilities, this.env.DB, created.id, built, attempt.step);
        await hold.clear();
        ended({ ...log, commit: attempt.merge.oid }, built);
        return { merge: attempt.merge, jobId: created.id, built };
      });
    });
  }

  /** Builds commit, or the squash of its merge into main (`into`), in a new Container. `onMerge`
   * is called with the squash commit as soon as it is made, before its steps run. `siteOf` gives
   * what makes the site: the id of its job, whose hash is the site id (ADR 33). */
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
    this.narration = null;
    let aulaVersion: string | null | undefined = null;
    for (const [name, command] of STEPS) {
      await steps.next(name);
      if (name === "aula build") {
        aulaVersion = await containerAulaVersion(container);
        const refused = aulaVersion == null ? NO_CLI : tooOldAula(aulaVersion, AULA_VERSION);
        if (refused != null)
          return { built: { errors: refused, state: "failed", steps: steps.end() }, merge, step: name };
        this.narration = { steps, refused: null, cues: null, total: 0, made: new Set(), asked: new Set() };
      }
      const timeout = name === "aula build" ? BUILD_TIMEOUT_MS : COMMAND_TIMEOUT_MS;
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
        // A refusal of `POST /start` is the error of the build, in its one line.
        const refused = name === "aula build" ? this.narration?.refused : null;
        return {
          built: { errors: refused ?? `${name} failed:\n${tail(ran.output)}`, state: "failed", steps: steps.end() },
          merge,
          step: name,
        };
      }
    }
    if (aulaVersion == null) throw new Error("the step aula build ran with no aula");
    const metadataFile = await containerCat(container, METADATA_FILE);
    const parsed =
      metadataFile.code === 0
        ? parseMetadata(metadataFile.output, aulaVersion)
        : { refused: noMetadata(metadataFile.output) };
    if ("refused" in parsed)
      return { built: { errors: parsed.refused, state: "failed", steps: steps.end() }, merge, step: "aula build" };
    const metadata = parsed.value;
    const timedSteps = (): readonly StepTime[] => withMetadataTimes(steps.end(), metadata);
    if (metadata.result === "failed") {
      return {
        built: { errors: `aula build failed:\n${errorsText(metadata.errors)}`, state: "failed", steps: timedSteps() },
        merge,
        step: "aula build",
      };
    }
    const refuse = (check: string): Attempt => ({
      built: { errors: `the site of aula build is refused: ${check}`, state: "failed", steps: timedSteps() },
      merge,
      step: "aula build",
    });
    await steps.next("thumbnails");
    const jobId = siteOf();
    for (const video of metadata.videos) {
      const out = `/tmp/aula-thumbnail-${video.id}`;
      const drawn = await run(
        container,
        ["./node_modules/.bin/aula", "preview", out, "thumbnail", "--video", video.id],
        SOURCE,
        COMMAND_TIMEOUT_MS,
      );
      if (drawn.code !== 0) {
        return {
          built: { errors: `thumbnails failed:\n${tail(drawn.output)}`, state: "failed", steps: timedSteps() },
          merge,
          step: "thumbnails",
        };
      }
      const png = await containerBytes(container, `${out}/thumbnail.png`);
      if (png == null) {
        return {
          built: {
            errors: `thumbnails failed: the Container has no thumbnail of ${video.id}`,
            state: "failed",
            steps: timedSteps(),
          },
          merge,
          step: "thumbnails",
        };
      }
      await this.env.BUNDLES.put(thumbnailKey(jobId, video.id), png, {
        httpMetadata: { contentType: "image/png" },
        ...once(),
      });
    }
    // The cloud voice: the cues of `POST /cues` of this build, each in R2 (R2 had the others then).
    const narration = this.narration;
    const cues = metadata.narration.cueHashes;
    if (narration?.cues == null || narration.cues.join() !== cues.join()) {
      return refuse("its cueHashes are not the cues that it asked for with POST /cues");
    }
    if ([...narration.asked].some((hash) => !narration.made.has(hash))) {
      return refuse("it did not give each missing cue with PUT /cue/<hash>");
    }
    if (!metadata.player.files.some((file) => file.path === metadata.player.lite)) {
      return refuse(`its lite page ${metadata.player.lite} is not a file of its player`);
    }
    await steps.next("hosted files");
    // Each hosted file of the site is in R2 before the build passes: a viewer never waits for
    // aula's host.
    for (const file of metadata.hosted) {
      if (HOSTED_PATH.exec(`/${file.key}`)?.[1] !== file.sha256) {
        return refuse(`the hosted file ${file.key} is not a key of aula's host with its SHA-256`);
      }
      const got = await mirrorHosted(this.capabilities, this.env, `/${file.key}`);
      if (got != null && "refused" in got) {
        return {
          built: { errors: `hosted files failed:\n${got.refused.message}`, state: "failed", steps: timedSteps() },
          merge,
          step: "hosted files",
        };
      }
    }
    await steps.next("store");
    // The player files: one copy of each in R2, by the SHA-256 of its bytes. The Worker sends for
    // them only when R2 does not have the player, and checks each against the metadata file.
    const player = await playerId(metadata.player.files);
    if (!(await hasPlayer(this.env.BUNDLES, player))) {
      const files = await container.exec(
        ["tar", "-C", OUT, "-c", "--", ...metadata.player.files.map((file) => `./${file.path}`)],
        { stderr: "ignore" },
      );
      if (files.stdout == null) throw new Error("the Container gave no output for the tar of the player files");
      const stored = await storePlayer(this.env.BUNDLES, files.stdout, metadata.player.files, player);
      if (stored._tag === "Left") return refuse(stored.left.message);
      if ((await files.exitCode) !== 0) return refuse("the tar of its player files failed in the Container");
    }
    // The site of the job (ADR 33): a key that R2 has is not written again.
    const id = await siteId(siteOf());
    const kept = await keptSite(this.env.BUNDLES, id);
    if (kept != null) {
      return {
        built: { site: kept.id, videos: kept.videos, steps: timedSteps() },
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
        // matches only that path from OUT.
        ...metadata.player.files.map((file) => `--exclude=./${file.path}`),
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
    const stored = await storeSite(this.capabilities, tar.stdout, this.env, settings(this.env), id, metadata, player);
    // A refusal can stop reading the tar early: its Container then goes with the job.
    if (stored._tag === "Left") return refuse(stored.left.message);
    if ((await tar.exitCode) !== 0) throw new Error("the tar of the site failed in the Container");
    return {
      built: { site: stored.right.id, videos: stored.right.videos, steps: timedSteps() },
      merge,
      step: null,
      snapshot: `${JSON.stringify(metadata.snapshot)}\n`,
    };
  }

  /** A new Container for a job on repository: no Internet, the repository's git at http://source/
   * (with a read token that only the Worker holds), and reads of npm and of aula's hosted files. */
  private async box(repository: string): Promise<Box> {
    const container = this.ctx.container;
    if (container == null)
      throw new Error("the Job has no Container: the Wrangler config must give it one (run npx aula-cloud wrangler)");
    await stopContainer(container);
    const repo = await openRepository(this.env.ARTIFACTS, repository);
    if (repo == null) throw new Error(`there is no repository ${repository}`);
    const token = await repo.createToken("read", 3600);
    const { remote } = await repo.info();
    const source = this.ctx.exports.Source({ props: { remote, password: password(token), repository } });
    await container.interceptOutboundHttp(SOURCE_HOST, source);
    const narration = this.ctx.exports.Narration({ props: { job: this.doName() } });
    await container.interceptOutboundHttp(NARRATION_HOST, narration);
    await container.interceptOutboundHttps(REGISTRY, this.ctx.exports.Registry);
    const hosted = this.ctx.exports.Hosted;
    await container.interceptOutboundHttps(await hostedHost(), hosted);
    // A root whose `cloud` is this app gets its hosted files from the app. An app of `aula-cloud
    // dev` is on localhost, which the Container cannot reach.
    const { app } = settings(this.env);
    if (app.protocol === "https:") await container.interceptOutboundHttps(app.host, hosted);
    const image = container.images["base"];
    if (image == null)
      throw new Error("the Job has no image base: the Wrangler config must give it one (run npx aula-cloud wrangler)");
    // The alarm ended the job of this run (its deadline passed) and stopped its Container: start no
    // new one.
    if (this.owner.hold.ended()) throw new Error("the job passed its deadline");
    container.start({ image, enableInternet: false, instance: "standard-2", env: ENV });
    return {
      container,
      [Symbol.asyncDispose]: async () => {
        using close = {
          [Symbol.dispose]: () => {
            repo[Symbol.dispose]();
          },
        };
        await using revoke = {
          [Symbol.asyncDispose]: async () => {
            await repo.revokeToken(token.id);
          },
        };
        await stopContainer(container);
      },
    };
  }
}

const KINDS: Readonly<Record<JobKind, Kind>> = {
  build: {
    run: async (job, row, steps) => await job.buildAttempt(row, steps),
  },
};

/** The Durable Object of the publish lock of a repository (`publish:<repository>`): one publish
 * at a time in the repository. It keeps no Container of its own: the merge and build runs as a
 * Job of the squash commit, and the merge bytes are made by the Job's Container. */
export class Publisher extends DurableObject<Env> {
  private readonly capabilities = create();
  private readonly lock: Lock = { tail: Promise.resolve() };

  /** Publishes the head commit of a draft whose build passed: one squash commit on main, and the
   * archive ref `refs/archive/<draft>/published-<version>` at the commit. `title` is the title of
   * the version (null: the subject of the commit); `user` publishes it, and so accepts it. */
  async publish(
    repository: string,
    draft: string,
    commit: string,
    title: string | null | undefined,
    user: string,
  ): Promise<Published> {
    return locked(this.lock, () => this.publishNow(repository, draft, commit, title, user));
  }

  private async publishNow(
    repository: string,
    draft: string,
    commit: string,
    title: string | null | undefined,
    user: string,
  ): Promise<Published> {
    if (draft === "main") return { refused: "main is the published history: publish a draft" };
    if ((await archivedRepository(this.env.DB, repository)) != null) {
      return { refused: `the repository ${repository} is archived` };
    }
    const draftJob = await currentJob(this.env.DB, "build", repository, commit);
    if (draftJob == null) {
      const newest = (await jobsOf(this.env.DB, repository, commit)).find((row) => row.kind === "build");
      if (newest == null || jobIsActive(newest)) {
        return { refused: `the build of ${commit} has not ended: call list, and publish when it has links` };
      }
      const stored = await readJob(this.env.BUNDLES, newest.id);
      const errors = stored != null && "errors" in stored ? stored.errors : (newest.error ?? "");
      if (newest.state === "refused") return { refused: `${commit} was refused its build: ${errors}` };
      if (newest.state === "stopped") {
        return { refused: `the build of ${commit} stopped: retry the job ${newest.id}, and publish when it has links` };
      }
      return {
        refused: `${commit} failed its build: fix the errors that list gives, push, and publish the new commit`,
      };
    }
    const built = await readJob(this.env.BUNDLES, draftJob.id);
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
    const snapshot = await readSnapshot(this.env.BUNDLES, draftJob.id);
    if (snapshot == null) return { refused: `the build of ${commit} has no snapshot: push a new commit` };
    using repo = await openRepository(this.env.ARTIFACTS, repository);
    if (repo == null) return { refused: `there is no repository ${repository}: call remote, then push a draft` };
    const { remote: url } = await repo.info();
    const token = await repo.createToken("write", PUBLISH_SECONDS);
    await using revoke = {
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
    const versions = await versionsAt(this.env, repository, main);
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
      title: title?.trim() || (history.get(commit)?.subject ?? draft),
      draft,
      source: commit,
      publishedBy: user,
      aula: snapshot.aula,
      squashed,
    });
    const at = Math.floor(this.capabilities.clock.wall() / 1000);
    const { app } = settings(this.env);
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
      const merged = await this.env.JOB.getByName(`publish:${repository}:${commit}:merge`).publishMerge({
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
      // The job of the squash is a copy of the draft commit's current job: the same tree, no
      // Container. It has its own id, so its result and snapshot are new objects. Its row is made
      // `passed` in one statement, after its result is in R2.
      const input: JobStart = { kind: "build", project: repository, branch: "main", commit: squash, pushedBy: null };
      const copy = jobIdOf(input, 1);
      await this.env.BUNDLES.put(jobKey(copy), JSON.stringify(built), once());
      const stored = await this.env.BUNDLES.get(snapshotKey(draftJob.id));
      if (stored != null) await this.env.BUNDLES.put(snapshotKey(copy), await stored.text(), once());
      if (!("errors" in built)) {
        for (const video of built.videos) {
          const thumbnail = await this.env.BUNDLES.get(thumbnailKey(draftJob.id, video));
          if (thumbnail != null) {
            await this.env.BUNDLES.put(thumbnailKey(copy, video), await thumbnail.arrayBuffer(), {
              httpMetadata: { contentType: "image/png" },
              ...once(),
            });
          }
        }
      }
      await newPublishJob(this.env.DB, input, isoTime(this.capabilities.clock.wall()), {
        state: "passed",
        site: built.site,
      });
    }
    const now = isoTime(at * 1000);
    await refMoved(this.env, repository, MAIN, squash, now);
    await refMoved(this.env, repository, archive, commit, now);
    const version = parseVersion({ hash: squash, message, date: now }, number);
    if ("refused" in version) throw new Error(version.refused);
    await versionsKept(this.env, repository, squash, [version, ...versions]);
    return { version, merged: !sameTree, built: result };
  }
}

/** Logs the end of a build: its result, and the time of each step. */
function ended(log: JobLog, built: Built): void {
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
 * Artifacts with the read token of the job, for a fetch only. */
export class Source extends WorkerEntrypoint<Env, { remote: string; password: string; repository: string }> {
  private readonly capabilities = create();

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
  private readonly capabilities = create();

  override async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (url.hostname !== REGISTRY || (request.method !== "GET" && request.method !== "HEAD")) {
      return new Response(`the Container may only read ${REGISTRY}\n`, { status: 403 });
    }
    return this.capabilities.http(url, {
      method: request.method,
      headers: { accept: request.headers.get("accept") ?? "*/*" },
      signal: AbortSignal.timeout(REGISTRY_TIMEOUT_MS),
    });
  }
}

/** aula's hosted files for the Container: a GET of <path>/<sha256>/<name> of aula's host or of the
 * app, from R2, which gets a missing file from aula's host (`readHosted`). Nothing else. */
export class Hosted extends WorkerEntrypoint<Env> {
  private readonly capabilities = create();

  override async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const host = url.hostname === (await hostedHost()) || url.host === settings(this.env).app.host;
    const hosted =
      host && request.method === "GET" ? await readHosted(this.capabilities, this.env, url.pathname) : null;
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
  override async run(event: Readonly<WorkflowEvent<unknown>>, step: WorkflowStep): Promise<null> {
    const push = pushed(event.payload);
    if (push == null) return null;
    const archived = await step.do(
      "archived",
      { retries: { limit: 0, delay: 0 }, timeout: "1 minute" },
      async () => (await archivedRepository(this.env.DB, push.repository)) != null,
    );
    if (archived) return null;
    const pusher = await step.do("head", { retries: { limit: 0, delay: 0 }, timeout: "1 minute" }, async () => {
      await refMoved(
        this.env,
        push.repository,
        `refs/heads/${push.branch}`,
        push.commit,
        event.timestamp.toISOString(),
      );
      if (push.pusher != null || push.commit == null) return push.pusher == null ? null : push.pusher;
      using repo = await openRepository(this.env.ARTIFACTS, push.repository);
      const read = repo == null ? null : await repo.readCommit(push.commit);
      const email = read?.committer.email;
      return email == null ? null : email;
    });
    const commit = push.commit;
    if (commit == null || push.branch === "main") return null;
    // The step waits for the run of the job: longer than its three deadlines (2 + 60 + 60
    // minutes). The deadlines end the job, not this step.
    await step.do("build", { retries: { limit: 0, delay: 0 }, timeout: "125 minutes" }, async () => {
      const input: JobStart = {
        kind: "build",
        project: push.repository,
        branch: push.branch,
        commit,
        pushedBy: pusher,
      };
      const job = this.env.JOB.getByName(jobIdOf(input, 1));
      await job.accept(input, event.timestamp.toISOString());
      await job.run();
      return null;
    });
    return null;
  }
}
