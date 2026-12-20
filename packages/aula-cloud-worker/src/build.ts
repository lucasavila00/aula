// The jobs of the app: each commit that a push brings to a branch of a repository gets a `build`
// Job in a Container, and publish merges in one. Artifacts sends a push event to the Workflow
// `Build`, which makes one job for the commit (`newJobOnce`) and asks its Durable Object `Job` to
// run it. The Job starts a Container (container/Dockerfile of @beff/aula-cloud) that runs the
// normal CLI: `npm ci`, then `aula check` (after a check of the `language` of aula.json), the step
// `narration` (`aula narrate`: the finished cues of `cloud/voice` that R2 does not have,
// narration.ts, narration-worker.ts) and `aula site`. Before the build passes, R2 gets each hosted
// file that the site names for the voices of `bundle.voices` when aula.json lists them, else each
// one (hosted.ts). The Worker stores the player files of the site one time each (player-files.ts)
// and the rest of the site with `storeSite` (upload.ts), writes the job in R2 at
// jobs/<job id>.json: the site and its videos, or the errors, and records the job in D1
// (records.ts). A commit has a list of `build` jobs; the newest one that passed is its current job,
// and its site is the link of the commit.
//
// The Container runs code that a chat wrote, so:
// - it starts with no Internet. Its requests go through the Worker, which lets through only reads
//   of registry.npmjs.org (for `npm ci`) and GET requests of aula's hosted files (`aula check`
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

import {
  DurableObject,
  WorkerEntrypoint,
  WorkflowEntrypoint,
  type WorkflowEvent,
  type WorkflowStep,
} from "cloudflare:workers";

import {
  type CloudVoiceJson,
  type Diff,
  parseVersion,
  type Snapshot,
  type StoredDiff,
  type Version,
  versionMessage,
} from "aula-cloud-core";
import { parseJson } from "aula-engine/errors";

import { type CommandResult, retryCommand, runCommand, stopContainer, TIMED_OUT } from "./container.ts";
import { type Env, settings } from "./env.ts";
import { Parsers, type RepositoryAulaJson } from "../cli/parsers.ts";
import { archiveRef, gitRefs, refMoved, versionsAt, versionsKept, versionsOfRepository } from "./cache.ts";
import { cueVoice } from "./narration.ts";
import { hostedUrls, mirrorHosted, readHosted } from "./hosted.ts";
import { hasPlayer, PLAYER_ID, storePlayer } from "./player-files.ts";
import { once } from "./r2.ts";
import {
  archivedRepository,
  buildsSince,
  claimJobStart,
  currentJob,
  jobEnded,
  jobIsActive,
  jobOf,
  jobsOf,
  newJob,
  newJobOnce,
  newestJob,
  newRetryJob,
  setJobStep,
  type JobKind,
  type JobRecord,
  type JobStart,
} from "./records.ts";
import { buildLimitReachedMessage, clockOf, HOUR_MS } from "./limits.ts";
import { historyOf, MAIN, password, PUBLISH_SECONDS, pushRefs, repository as openRepository } from "./repos.ts";
import { objectId, onePack, publishBase, squashBytes, squashedOf } from "./squash.ts";
import { keptSite, PLAYER_FILES, siteId, storeSite } from "./upload.ts";

/** The time of one step of a job, in milliseconds. */
export interface StepTime {
  readonly step: string;
  readonly ms: number;
}

/** The result of a build job, in R2 at jobs/<job id>.json: the id of its site and the folder of
 * each video, or why it failed; a refused job has `errors` and `refused: true`; and the time of
 * each step. */
export type Built = (
  | { readonly site: string; readonly videos: readonly string[] }
  | { readonly errors: string; readonly refused?: true | null | undefined }
) & {
  readonly steps?: readonly StepTime[] | null | undefined;
};

const jobKey = (jobId: string): string => `jobs/${jobId}.json`;
const snapshotKey = (jobId: string): string => `jobs/${jobId}.snapshot.json`;
const diffKey = (jobId: string): string => `jobs/${jobId}.diff.json`;

/** The result of the job `jobId`, or null while it runs (or before it starts). */
export async function readJob(bucket: R2Bucket, jobId: string): Promise<Built | null | undefined> {
  const object = await bucket.get(jobKey(jobId));
  // The app wrote it.
  return object == null ? null : object.json<Built>();
}

/** The snapshot of the job `jobId` (`aula check --snapshot`), or null when it has none (a failed
 * job or a base job). */
export async function readSnapshot(bucket: R2Bucket, jobId: string): Promise<Snapshot | null | undefined> {
  const object = await bucket.get(snapshotKey(jobId));
  // The app wrote it.
  return object == null ? null : object.json<Snapshot>();
}

/** The diff of the job `jobId` (`aula diff`) against its base commit. Null when it has none (a
 * failed job, or a base job). */
export async function readDiff(bucket: R2Bucket, jobId: string): Promise<StoredDiff | null | undefined> {
  const object = await bucket.get(diffKey(jobId));
  // The app wrote it.
  return object == null ? null : object.json<StoredDiff>();
}

/** What a retry did: the new job, after it ran, or why the retry refused. */
export type Retried = { readonly job: JobRecord } | { readonly refused: string };

/** Retries the job `id` by hand: starts a new job of the same kind and input, when the newest job
 * of the input is not waiting or running, and runs it. The retrying person `by` counts as the
 * start of its kind for `buildsPerPersonPerHour`. There are no automatic retries. */
export async function retryJob(env: Env, id: string, by: string): Promise<Retried> {
  const previous = await jobOf(env.DB, id);
  if (previous == null) return { refused: `there is no job ${id}` };
  if ((await archivedRepository(env.DB, previous.project)) != null) {
    return { refused: `the repository ${previous.project} is archived` };
  }
  const made = await newRetryJob(env.DB, {
    kind: previous.kind,
    project: previous.project,
    branch: previous.branch,
    commit: previous.commit,
    video: previous.video,
    pushedBy: by,
    startedAt: new Date().toISOString(),
  });
  if (made == null) {
    const newest = await newestJob(env.DB, previous);
    const state =
      newest != null && jobIsActive(newest) ? ` (${newest.kind} ${String(newest.n)} is ${newest.state})` : "";
    return {
      refused: `the ${previous.kind} of ${previous.project}@${previous.commit} has a job that is waiting or running${state}: retry it when it ends`,
    };
  }
  await env.JOB.getByName(made.id).run();
  return { job: (await jobOf(env.DB, made.id)) ?? made };
}

/** The folder in the Container where the repository is, and where aula site writes. */
const SOURCE = "/work/repository";
const OUT = "/work/out";
/** The files in the Container of the snapshot of the build, the snapshot of its base, and the
 * diff of a branch. */
const SNAPSHOT = "/work/snapshot.json";
const BASE = "/work/base.json";
const DIFF = "/work/diff.json";
const CA = "/etc/cloudflare/certs/cloudflare-containers-ca.crt";
const REGISTRY = "registry.npmjs.org";
/** The host of aula's hosted files (the voice weights that `aula check` narrates with). */
const HOSTED_HOST = "aula.lucasavila.com";
/** The host name of the repository's git in the Container. */
const SOURCE_HOST = "source";
/** The host name of the narration of `cloud/voice` in the Container (narration-worker.ts). */
const NARRATION_HOST = "narration";
/** The longest errors that a build keeps: the end of the output. */
export const ERRORS_LENGTH = 20_000;
const ZERO = "0".repeat(40);
const COMMIT = /^[0-9a-f]{40}$/;

/** The longest a command in a build Container may take, in milliseconds. */
const COMMAND_TIMEOUT_MS = 90_000;
/** The longest the step `narration` may take: each new cue waits for Cloudflare AI. */
const NARRATION_TIMEOUT_MS = 900_000;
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
  ["aula check", ["./node_modules/.bin/aula", "check", "--snapshot", SNAPSHOT]],
  ["narration", ["./node_modules/.bin/aula", "narrate", `http://${NARRATION_HOST}`]],
  ["aula site", ["./node_modules/.bin/aula", "site", OUT]],
];

/** The Container of one job, with a read token of the repository in the Worker. Dispose of it. */
interface Box extends AsyncDisposable {
  readonly container: Container;
}

/** One holder at a time: the publish of a repository. */
interface Lock {
  tail: Promise<void>;
}

async function locked<T>(lock: Lock, task: () => Promise<T>): Promise<T> {
  const previous = lock.tail;
  const { promise, resolve } = Promise.withResolvers<void>();
  lock.tail = promise;
  await previous;
  using held = { [Symbol.dispose]: resolve };
  return await task();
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

function recordSteps(log: JobLog, started: number, write: ((step: string) => Promise<void>) | null | undefined): Steps {
  const times: StepTime[] = [];
  // From the push (or the call of publish) to the start of the job.
  let step = "wait";
  let at = started;
  const close = (): void => {
    const now = Date.now();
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

/** The snapshot text after Beff checks its shape, or why it is refused. */
function parseSnapshot(text: string): Snapshot | string {
  const json = parseJson(text);
  if (json._tag === "Left") return "the snapshot is not JSON";
  const parsed = Parsers.Snapshot.safeParse(json.right);
  return parsed.success ? parsed.data : "the snapshot has a bad shape";
}

/** The diff text after Beff checks its shape, or why it is refused. */
function parseDiff(text: string): Diff | string {
  const json = parseJson(text);
  if (json._tag === "Left") return "the diff is not JSON";
  const parsed = Parsers.Diff.safeParse(json.right);
  return parsed.success ? parsed.data : "the diff has a bad shape";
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
      /** The diff of a branch commit against main when the build passed. */
      readonly diff?: StoredDiff | null | undefined;
    };

/** The options of one run of a job. A base build of a running job holds its parent's gate slot. */
interface RunOptions {
  readonly holdsSlot?: boolean | null | undefined;
}

/** One kind of job: its run, and the jobs that it starts when it passes. */
interface Kind {
  readonly run: (job: Job, row: JobRecord, steps: Steps, options: RunOptions) => Promise<Attempt>;
  readonly after: (row: JobRecord, built: Built) => readonly JobStart[];
}

/** What publish did: the new version (merged: its tree is a merge with main), or why it refused. */
export type Published =
  | { readonly version: Version; readonly merged: boolean; readonly built: Built }
  | { readonly refused: string };

/** The aula.json of the repository, or null when the Worker cannot read it. */
async function repositoryAulaJson(container: Container): Promise<RepositoryAulaJson | null | undefined> {
  const file = await run(container, ["cat", "aula.json"], SOURCE, COMMAND_TIMEOUT_MS);
  if (file.code !== 0) return null;
  const json = parseJson(file.output);
  if (json._tag === "Left") return null;
  const parsed = Parsers.RepositoryAulaJson.safeParse(json.right);
  return parsed.success ? parsed.data : null;
}

/** The `language` of the aula.json of the repository, or null when it has none that the Worker
 * reads (then `aula check` fails and says why). */
async function repositoryLanguage(container: Container): Promise<string | null | undefined> {
  return (await repositoryAulaJson(container))?.language;
}

/** The `bundle.voices` list of the aula.json of the repository, or null when it names every voice
 * (none, or `"all"`), or undefined when the Worker cannot read it. */
async function repositoryBundledVoices(container: Container): Promise<readonly string[] | null | undefined> {
  const aulaJson = await repositoryAulaJson(container);
  if (aulaJson == null) return undefined;
  const voices = aulaJson.bundle?.voices;
  return voices === "all" ? null : voices;
}

/** The URL of each hosted file that the site list `text` (`site-<build>.json` of `aula site`)
 * names for the bundled `voices`, or why it is not a site list. */
function siteHostedUrls(text: string, bundled: readonly string[] | null | undefined): readonly string[] | string {
  const json = parseJson(text);
  if (json._tag === "Left") return "the site has no site list (site-<build>.json) that the app reads";
  const list = Parsers.SiteListHosted.safeParse(json.right);
  if (!list.success) return "the site list (site-<build>.json) has no hosted files";
  const { paths, catalog } = list.data.right;
  if (bundled == null) return hostedUrls(paths.hosted, [], bundled);
  if (catalog == null) return "the site list (site-<build>.json) has no voices";
  return hostedUrls(paths.hosted, catalog.voices, bundled);
}

/** Waits for a slot of the build gate for the job `key`; closing the slot releases it. The gate is
 * a Durable Object: its stub gives no disposable over RPC, so the Worker makes it here. */
async function gateSlot(env: Env, key: string): Promise<AsyncDisposable> {
  const gate = env.BUILD_GATE.getByName("gate");
  await gate.acquire(key);
  return { [Symbol.asyncDispose]: () => gate.release(key) };
}

/** The command that gives the player id of the site in OUT: the SHA-256 of the output of
 * `sha256sum` of its player files, sorted by path (`playerId` of player-files.ts). */
const PLAYER_ID_COMMAND = `cd ${OUT} && test -d assets && test -f isolation.js && test -f lite.html && find assets isolation.js lite.html -type f -print0 | LC_ALL=C sort -z | xargs -0 sha256sum | sha256sum`;

/** Writes the result of the job `jobId` in R2: its result JSON, and on a pass its snapshot and
 * diff, each at a key of the job (ADR 33: written once). */
async function putJobResult(
  bucket: R2Bucket,
  jobId: string,
  built: Built,
  snapshot: string | null | undefined,
  diff: StoredDiff | null | undefined,
): Promise<void> {
  await bucket.put(jobKey(jobId), JSON.stringify(built), once());
  if (!("errors" in built)) {
    if (snapshot != null) await bucket.put(snapshotKey(jobId), snapshot, once());
    if (diff != null) await bucket.put(diffKey(jobId), JSON.stringify(diff), once());
  }
}

/** One Durable Object per job, named by its job id: it runs the kind of the job in its Container
 * and records its state, step, site and error in D1. The narration service also asks it for the
 * progress of its build. */
export class Job extends DurableObject<Env> {
  private readonly lock: Lock = { tail: Promise.resolve() };

  /** The narration of the job: its steps, the build of aula of its cues (`aula narrate`), the
   * hashes of the cues that it makes, and the number of cues that R2 has. Null before the step
   * `narration`. */
  private narration:
    | {
        steps: Steps;
        build: string | null | undefined;
        cues: readonly string[];
        total: number;
        made: Set<string>;
        asked: Set<string>;
      }
    | null
    | undefined = null;

  /** The Container asked for `total` cues of the build of aula `build`, and R2 does not have
   * `missing`: they are the cues that it can give. */
  async narrationCues(build: string, cues: readonly string[], missing: readonly string[]): Promise<void> {
    const narration = this.narration;
    if (narration == null) throw new Error("the Container asked for cues outside the step narration");
    narration.build = build;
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

  /** The step of list: `narration, 12/40 cues`. */
  private async showNarration(): Promise<void> {
    const narration = this.narration;
    if (narration == null) return;
    const done = narration.total - narration.asked.size + narration.made.size;
    await narration.steps.show(`narration, ${String(done)}/${String(narration.total)} cues`);
  }

  /** The name of this Durable Object: the job id for a job, or the name that publish gave its
   * helper. */
  private doName(): string {
    const name = this.ctx.id.name;
    if (name == null || name === "") throw new Error("a job runs in the Durable Object of its job id");
    return name;
  }

  /** Runs the job in `waiting` state whose id is this object's name. A job already started or
   * ended does nothing: a push event that Artifacts sends twice runs one job. A push over
   * `buildsPerPersonPerHour` is written as `refused` and starts no Container. A job waits in the
   * gate for a free slot when `buildsAtOnce` jobs run; a base build of a running job holds its
   * parent's slot (`holdsSlot`). */
  async run(options?: RunOptions | null | undefined): Promise<void> {
    await locked(this.lock, async () => {
      const id = this.doName();
      const row = await jobOf(this.env.DB, id);
      if (row == null) throw new Error(`there is no job ${id}`);
      if (row.state !== "waiting") return;
      const kind = KINDS[row.kind];
      if (kind == null) throw new Error(`there is no kind ${row.kind} of job ${id}`);
      const limits = settings(this.env).limits;
      const since = new Date(Date.now() - HOUR_MS).toISOString();
      const person = row.pushed_by == null || row.pushed_by === "" ? null : row.pushed_by;
      const claimed = await claimJobStart(
        this.env.DB,
        id,
        person == null ? null : { pushedBy: person, since, perHour: limits.buildsPerPersonPerHour },
      );
      if (!claimed) {
        const current = await jobOf(this.env.DB, id);
        if (current == null || current.state !== "waiting") return;
        if (person != null) {
          const stats = await buildsSince(this.env.DB, person, since, id);
          const oldest = stats.oldest == null ? Number.NaN : Date.parse(stats.oldest);
          const after = clockOf((Number.isNaN(oldest) ? Date.now() : oldest) + HOUR_MS);
          const message = buildLimitReachedMessage({
            limit: limits.buildsPerPersonPerHour,
            email: person,
            commit: row.commit,
            after,
          });
          await this.env.BUNDLES.put(jobKey(id), JSON.stringify({ errors: message, refused: true }), once());
          await jobEnded(this.env.DB, id, { errors: message, refused: true }, null);
          console.log(
            JSON.stringify({
              message: "aula-cloud build refused",
              repository: row.project,
              commit: row.commit,
              pushedBy: person,
            }),
          );
        }
        return;
      }
      await using slot = options?.holdsSlot === true ? null : await gateSlot(this.env, id);
      const startedAt = Date.parse(row.started_at);
      const started = Number.isNaN(startedAt) ? Date.now() : startedAt;
      const log: JobLog = { repository: row.project, commit: row.commit, main: null };
      const steps = recordSteps(log, started, async (step) => {
        await setJobStep(this.env.DB, id, step);
      });
      let attempt: Attempt;
      let stopped = false;
      try {
        attempt = await kind.run(this, row, steps, options ?? {});
      } catch (error) {
        // A thrown Container or infrastructure error still ends the job, so list never leaves it
        // waiting or running forever.
        const message = error instanceof Error ? error.message : String(error);
        attempt = { built: { errors: `the build failed:\n${message}`, steps: steps.end() }, merge: null, step: null };
        stopped = true;
      }
      if ("conflicts" in attempt) throw new Error("a build job of a commit does not merge");
      await putJobResult(this.env.BUNDLES, id, attempt.built, attempt.snapshot, attempt.diff);
      await jobEnded(this.env.DB, id, attempt.built, attempt.step, stopped);
      ended(log, attempt.built);
      if (!("errors" in attempt.built)) {
        for (const next of kind.after(row, attempt.built)) {
          const made = await newJob(this.env.DB, next);
          await this.env.JOB.getByName(made.id).run();
        }
      }
    });
  }

  /** The build of the commit of the job `row`, in the ones of its kind: a new Container for each
   * run. */
  async buildAttempt(row: JobRecord, steps: Steps, _options: RunOptions): Promise<Attempt> {
    return await this.pipeline(row.project, row.commit, null, row.branch, steps, null, null, () => row.id);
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
      const log: JobLog = { repository: request.repository, commit: request.commit, main: request.main };
      const created: { id: string | null | undefined } = { id: null };
      const steps = recordSteps(log, Date.now(), async (step) => {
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
      let attempt: Attempt;
      {
        await using slot = await gateSlot(this.env, `publish:${request.repository}:${request.commit}:merge`);
        try {
          attempt = await this.pipeline(
            request.repository,
            request.commit,
            into,
            null,
            steps,
            async (merge) => {
              const row = await newJob(this.env.DB, {
                kind: "build",
                project: request.repository,
                branch: "main",
                commit: merge.oid,
                pushedBy: null,
                startedAt: new Date().toISOString(),
              });
              created.id = row.id;
              await claimJobStart(this.env.DB, row.id, null);
            },
            null,
            () => {
              if (created.id == null) throw new Error("the merge of publish has no build job");
              return created.id;
            },
          );
        } catch (error) {
          if (created.id != null) {
            const message = error instanceof Error ? error.message : String(error);
            const built: Built = { errors: `the build failed:\n${message}`, steps: steps.end() };
            await putJobResult(this.env.BUNDLES, created.id, built, null, null);
            await jobEnded(this.env.DB, created.id, built, null, true);
          }
          throw error;
        }
      }
      if ("conflicts" in attempt) return attempt;
      if (created.id == null || attempt.merge == null) {
        throw new Error("the merge of publish gave no build job or squash commit");
      }
      await putJobResult(this.env.BUNDLES, created.id, attempt.built, attempt.snapshot, attempt.diff);
      await jobEnded(this.env.DB, created.id, attempt.built, attempt.step);
      ended({ ...log, commit: attempt.merge.oid }, attempt.built);
      return { merge: attempt.merge, jobId: created.id, built: attempt.built };
    });
  }

  /** The diff of the squash commit `commit` against `main`, in a Container: a publish whose tree
   * is the draft's uses it when the draft's own diff does not fit. */
  async diffOf(request: {
    readonly repository: string;
    readonly commit: string;
    readonly main: string | null | undefined;
  }): Promise<StoredDiff | null | undefined> {
    return await locked(this.lock, async () => {
      const slotKey = `publish:${request.repository}:${request.commit}:diff`;
      await using slot = await gateSlot(this.env, slotKey);
      const log: JobLog = { repository: request.repository, commit: request.commit, main: request.main };
      const attempt = await this.pipeline(
        request.repository,
        request.commit,
        null,
        "main",
        recordSteps(log, Date.now(), null),
        null,
        { base: request.main },
        () => slotKey,
      );
      if ("conflicts" in attempt) return null;
      return attempt.diff;
    });
  }

  /** Builds commit, or the squash of its merge into main (`into`), in a new Container. `branch` is
   * the branch of a branch build (null for a merge of publish, or "main" for the build of a base
   * commit). `onMerge` is called with the squash commit as soon as it is made, before its steps
   * run. `siteOf` gives what makes the site: the id of its job (or the diff of a publish), whose
   * hash is the site id (ADR 33). */
  private async pipeline(
    repository: string,
    commit: string,
    into: MergeInto | null | undefined,
    branch: string | null | undefined,
    steps: Steps,
    onMerge: ((merge: Merge) => Promise<void>) | null | undefined,
    against: { readonly base: string | null | undefined } | null | undefined,
    siteOf: () => string,
  ): Promise<Attempt> {
    await steps.next("Container start");
    await using box = await this.box(repository);
    const { container } = box;
    // The first command waits for the Container to run.
    const ready = await run(container, ["true"], "/", COMMAND_TIMEOUT_MS);
    if (ready.code !== 0) {
      return {
        built: { errors: `the Container did not start:\n${tail(ready.output)}`, steps: steps.end() },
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
    for (const [name, command] of STEPS) {
      await steps.next(name);
      if (name === "narration")
        this.narration = { steps, build: null, cues: [], total: 0, made: new Set(), asked: new Set() };
      if (name === "aula check") {
        // R2 has the hosted files of the language of the app only.
        const language = await repositoryLanguage(container);
        const own = settings(this.env).language;
        if (language != null && language !== own) {
          return {
            built: {
              errors: `the repository is in ${language}: this app builds repositories in ${own} (language ${own} of aula-cloud.jsonc)`,
              steps: steps.end(),
            },
            merge,
            step: name,
          };
        }
      }
      const timeout = name === "narration" ? NARRATION_TIMEOUT_MS : COMMAND_TIMEOUT_MS;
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
          built: { errors: `${name} failed:\n${tail(ran.output)}`, steps: steps.end() },
          merge,
          step: name,
        };
      }
    }
    const failed = (step: string, output: string): Attempt => ({
      built: { errors: `${step} failed:\n${tail(output)}`, steps: steps.end() },
      merge,
      step,
    });
    const snapshotFile = await containerCat(container, SNAPSHOT);
    if (snapshotFile.code !== 0) return failed("aula check", snapshotFile.output);
    const snapshot = parseSnapshot(snapshotFile.output);
    if (typeof snapshot === "string") return failed("aula check", snapshot);
    let diff: StoredDiff | null | undefined;
    // The base of the diff: the version before a squash, the given one, or for a draft the newest
    // version that it has (below).
    let compare: { base: string | null | undefined } | null | undefined = into != null ? { base: into.main } : against;
    if (compare == null && branch != null && branch !== "main") {
      await steps.next("merge base");
      // The base: the newest version whose commit of main or whose source the commit has, as for
      // publish (publishBase), so that the diff shows only what is new since the last publish.
      const versions = await versionsOfRepository(this.env, repository);
      let base: string | null | undefined = null;
      const newest = versions[0];
      if (newest != null) {
        const candidates = versions.flatMap(({ commit: main, source }) => [main, source]);
        const mainFetched = await retryCommand(
          () =>
            run(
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
                newest.commit,
              ],
              SOURCE,
              GIT_TIMEOUT_MS,
            ),
          {
            attempts: TRANSIENT_ATTEMPTS,
            retry: (result) => result.code !== 0,
            onRetry: (result, next) => {
              console.log(
                JSON.stringify({
                  message: "aula-cloud build retry",
                  repository,
                  commit,
                  step: "merge base",
                  next,
                  code: result.code,
                  output: brief(result.output),
                }),
              );
            },
          },
        );
        if (mainFetched.code !== 0) return failed("merge base", mainFetched.output);
        let found = "";
        for (const candidate of candidates) {
          const ancestor = await run(
            container,
            ["git", "merge-base", "--is-ancestor", candidate, "HEAD"],
            SOURCE,
            COMMAND_TIMEOUT_MS,
          );
          if (ancestor.code === 0) {
            found = candidate;
            break;
          }
          if (ancestor.code === TIMED_OUT) return failed("merge base", ancestor.output);
        }
        if (found !== "" && !COMMIT.test(found)) {
          return failed("merge base", `the merge base is not a commit id: ${found}`);
        }
        base = found === "" ? null : found;
      }
      compare = { base };
    }
    if (compare != null) {
      const { base } = compare;
      await steps.next("base build");
      if (base != null && base !== commit) {
        let baseJob = await currentJob(this.env.DB, "build", repository, base);
        if (baseJob == null) {
          const made = await newJob(this.env.DB, {
            kind: "build",
            project: repository,
            branch: "main",
            commit: base,
            pushedBy: null,
            startedAt: new Date().toISOString(),
          });
          await this.env.JOB.getByName(made.id).run({ holdsSlot: true });
          baseJob = await currentJob(this.env.DB, "build", repository, base);
        }
        if (baseJob == null) return failed("base build", `the build of ${base} gave no result`);
        const baseBuilt = await readJob(this.env.BUNDLES, baseJob.id);
        if (baseBuilt == null) return failed("base build", `the build of ${base} gave no result`);
        if ("errors" in baseBuilt) return failed("base build", baseBuilt.errors);
        if ((await readSnapshot(this.env.BUNDLES, baseJob.id)) == null) {
          return failed("base build", `the build of ${base} has no snapshot`);
        }
      }
      await steps.next("aula diff");
      if (base != null && base !== commit) {
        const url = `http://${SOURCE_HOST}/snapshot/${repository}/${base}.json`;
        const got = await retryCommand(
          () =>
            run(
              container,
              [
                "node",
                "--input-type=commonjs",
                "-e",
                `const fs = require("node:fs"); fetch(${JSON.stringify(url)}).then(async (response) => { if (!response.ok) throw new Error("base snapshot: HTTP " + response.status); fs.writeFileSync(${JSON.stringify(BASE)}, Buffer.from(await response.arrayBuffer())); }).catch((error) => { console.error(error.message); process.exit(1); });`,
              ],
              SOURCE,
              COMMAND_TIMEOUT_MS,
            ),
          {
            attempts: TRANSIENT_ATTEMPTS,
            retry: (result) => result.code !== 0,
            onRetry: (result, next) => {
              console.log(
                JSON.stringify({
                  message: "aula-cloud build retry",
                  repository,
                  commit,
                  step: "aula diff",
                  next,
                  code: result.code,
                  output: brief(result.output),
                }),
              );
            },
          },
        );
        if (got.code !== 0) return failed("aula diff", got.output);
      }
      const command =
        base == null
          ? `exec ./node_modules/.bin/aula diff ${SNAPSHOT} > ${DIFF}`
          : base === commit
            ? `exec ./node_modules/.bin/aula diff ${SNAPSHOT} ${SNAPSHOT} > ${DIFF}`
            : `exec ./node_modules/.bin/aula diff ${BASE} ${SNAPSHOT} > ${DIFF}`;
      const ran = await run(container, ["sh", "-c", command], SOURCE, COMMAND_TIMEOUT_MS);
      if (ran.code !== 0) return failed("aula diff", ran.output);
      const diffFile = await containerCat(container, DIFF);
      if (diffFile.code !== 0) return failed("aula diff", diffFile.output);
      const parsed = parseDiff(diffFile.output);
      if (typeof parsed === "string") return failed("aula diff", parsed);
      diff = { base, ...parsed };
    }
    await steps.next("hosted files");
    // Each hosted file that the site names for the bundled voices is in R2 before the build
    // passes: a viewer never waits for aula's host.
    const list = await run(container, ["sh", "-c", `cat ${OUT}/site-*.json`], SOURCE, COMMAND_TIMEOUT_MS);
    if (list.code !== 0) return failed("aula site", "the site has no site list (site-<build>.json)");
    const bundled = await repositoryBundledVoices(container);
    const urls = siteHostedUrls(list.output, bundled);
    if (typeof urls === "string") return failed("aula site", urls);
    for (const url of urls) {
      const got = await mirrorHosted(this.env, new URL(url).pathname);
      if (got != null && "refused" in got) return failed("hosted files", got.refused.message);
    }
    await steps.next("store");
    // The player files: one copy of each in R2, by the SHA-256 of its bytes. The Container gives
    // only the player id; the Worker hashes each file that it stores.
    const hashed = await run(container, ["sh", "-c", PLAYER_ID_COMMAND], "/", COMMAND_TIMEOUT_MS);
    const player = /^([0-9a-f]{64})\s/.exec(hashed.output)?.[1];
    if (hashed.code !== 0 || player == null || !PLAYER_ID.test(player)) {
      return failed("aula site", "the site has no player files (assets/, isolation.js, lite.html)");
    }
    if (!(await hasPlayer(this.env.BUNDLES, player))) {
      const files = await container.exec(["tar", "-C", OUT, "-c", "./assets", "./isolation.js", "./lite.html"], {
        stderr: "ignore",
      });
      if (files.stdout == null) throw new Error("the Container gave no output for the tar of the player files");
      const stored = await storePlayer(this.env.BUNDLES, files.stdout, player, (path) => PLAYER_FILES.test(path));
      if (stored._tag === "Left")
        return failed("aula site", `the site of aula site is refused: ${stored.left.message}`);
      if ((await files.exitCode) !== 0) throw new Error("the tar of the player files failed in the Container");
    }
    // The site of the job (ADR 33): a key that R2 has is not written again.
    const id = await siteId(siteOf());
    const kept = await keptSite(this.env.BUNDLES, id);
    if (kept != null) {
      return {
        built: { site: kept.id, videos: kept.videos, steps: steps.end() },
        merge,
        step: null,
        snapshot: snapshotFile.output,
        diff,
      };
    }
    const execStart = Date.now();
    const tar = await container.exec(
      ["tar", "-C", OUT, "-c", "--exclude=./assets", "--exclude=./isolation.js", "--exclude=./lite.html", "."],
      { stderr: "ignore" },
    );
    // The time to start tar in the Container; storeSite logs the rest of the store.
    console.log(JSON.stringify({ message: "aula-cloud store exec", repository, commit, ms: Date.now() - execStart }));
    if (tar.stdout == null) throw new Error("the Container gave no output for the tar of the site");
    // The output of the Container is user input: the checks of storeSite.
    // The finished cues of the site: the build of aula that `aula narrate` gave.
    const narration = this.narration;
    const build = narration?.build;
    const cloud: CloudVoiceJson | null | undefined =
      build == null ? null : { voice: cueVoice(this.env), build, cues: narration?.cues ?? [] };
    const stored = await storeSite(tar.stdout, this.env, settings(this.env), id, cloud, player);
    // A refusal can stop reading the tar early: its Container then goes with the job.
    if (stored._tag === "Left") {
      return {
        built: { errors: `the site of aula site is refused: ${stored.left.message}`, steps: steps.end() },
        merge,
        step: "aula site",
      };
    }
    if ((await tar.exitCode) !== 0) throw new Error("the tar of the site failed in the Container");
    return {
      built: { site: stored.right.id, videos: stored.right.videos, steps: steps.end() },
      merge,
      step: null,
      snapshot: snapshotFile.output,
      diff,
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
    await container.interceptOutboundHttps(HOSTED_HOST, hosted);
    // A root whose `cloud` is this app gets its hosted files from the app. An app of `aula-cloud
    // dev` is on localhost, which the Container cannot reach.
    const { app } = settings(this.env);
    if (app.protocol === "https:") await container.interceptOutboundHttps(app.host, hosted);
    const image = container.images["base"];
    if (image == null)
      throw new Error("the Job has no image base: the Wrangler config must give it one (run npx aula-cloud wrangler)");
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
    run: async (job, row, steps, options) => await job.buildAttempt(row, steps, options),
    after: () => [],
  },
};

/** The Durable Object of the publish lock of a repository (`publish:<repository>`): one publish
 * at a time in the repository. It keeps no Container of its own: the merge and build runs as a
 * Job of the squash commit, and the merge bytes are made by the Job's Container. */
export class Publisher extends DurableObject<Env> {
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
      if (newest == null || newest.state === "waiting" || newest.state === "running") {
        return { refused: `the build of ${commit} has not ended: call list, and publish when it has links` };
      }
      const stored = await readJob(this.env.BUNDLES, newest.id);
      const errors = stored != null && "errors" in stored ? stored.errors : (newest.error ?? "");
      if (newest.state === "refused") return { refused: `${commit} was refused its build: ${errors}` };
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
          built.refused === true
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
    const at = Math.floor(Date.now() / 1000);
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
      // Container. It has its own id, so its result, snapshot and diff are new objects.
      const copy = await newJob(this.env.DB, {
        kind: "build",
        project: repository,
        branch: "main",
        commit: squash,
        pushedBy: null,
        startedAt: new Date().toISOString(),
      });
      await this.env.BUNDLES.put(jobKey(copy.id), JSON.stringify(built), once());
      const stored = await this.env.BUNDLES.get(snapshotKey(draftJob.id));
      if (stored != null) await this.env.BUNDLES.put(snapshotKey(copy.id), await stored.text(), once());
      await jobEnded(this.env.DB, copy.id, built, null);
      // What the version changes from the version before it: the diff of the draft job when its
      // base has the tree of main, else a build of the squash that diffs.
      const own = await readDiff(this.env.BUNDLES, draftJob.id);
      const fits =
        own != null &&
        (own.base == null
          ? main == null
          : main != null && (own.base === main || (await treeOf(own.base)) === (await treeOf(main))));
      if (own != null && fits) {
        await this.env.BUNDLES.put(diffKey(copy.id), JSON.stringify({ ...own, base: main }), once());
      } else {
        const diff = await this.env.JOB.getByName(`publish:${repository}:${squash}:diff`).diffOf({
          repository,
          commit: squash,
          main,
        });
        if (diff != null) await this.env.BUNDLES.put(diffKey(copy.id), JSON.stringify(diff), once());
      }
    }
    const now = new Date(at * 1000).toISOString();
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
  override async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const snapshot = /^\/snapshot\/([^/]+)\/([0-9a-f]{40})\.json$/.exec(url.pathname);
    if (snapshot?.[1] != null && snapshot[2] != null) {
      if (request.method !== "GET") return new Response("the Container may only get a snapshot\n", { status: 403 });
      if (snapshot[1] !== this.ctx.props.repository) {
        return new Response("the Container may only get a snapshot of its repository\n", { status: 403 });
      }
      const job = await currentJob(this.env.DB, "build", snapshot[1], snapshot[2]);
      const object = job == null ? null : await this.env.BUNDLES.get(snapshotKey(job.id));
      if (object == null) return new Response("this build has no snapshot\n", { status: 404 });
      return new Response(object.body, { headers: { "Content-Type": "application/json" } });
    }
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
    return fetch(this.ctx.props.remote + service + url.search, {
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
  override async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (url.hostname !== REGISTRY || (request.method !== "GET" && request.method !== "HEAD")) {
      return new Response(`the Container may only read ${REGISTRY}\n`, { status: 403 });
    }
    return fetch(url, {
      method: request.method,
      headers: { accept: request.headers.get("accept") ?? "*/*" },
      signal: AbortSignal.timeout(REGISTRY_TIMEOUT_MS),
    });
  }
}

/** aula's hosted files for the Container: a GET of <path>/<sha256>/<name> of aula's host or of the
 * app, from R2, which gets a missing file from aula's host (`readHosted`). Nothing else. */
export class Hosted extends WorkerEntrypoint<Env> {
  override async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const host = url.hostname === HOSTED_HOST || url.host === settings(this.env).app.host;
    const hosted = host && request.method === "GET" ? await readHosted(this.env, url.pathname) : null;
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
    await step.do("build", { retries: { limit: 0, delay: 0 }, timeout: "30 minutes" }, async () => {
      const job = await newJobOnce(this.env.DB, {
        kind: "build",
        project: push.repository,
        branch: push.branch,
        commit,
        pushedBy: pusher,
        startedAt: event.timestamp.toISOString(),
      });
      await this.env.JOB.getByName(job.id).run();
      return null;
    });
    return null;
  }
}
