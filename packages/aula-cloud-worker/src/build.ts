// The builds of the app: each commit that a push brings to a branch of a repository is built in a
// Container, and publish merges in one. Artifacts sends a push event to the Workflow `Build`, which
// asks the Durable Object `Builder` of the commit to build it. The Builder starts a Container
// (container/Dockerfile of @beff/aula-cloud) that runs the normal CLI: `npm ci`, then the step
// `player` gets the player of the CLI's aula version into R2 (`player()`), then `aula check` and
// `aula site`. The Worker stores the site with `storeSite` (upload.ts), writes the build of the
// commit in R2: the site and its videos, or the errors, and records the build in D1 (records.ts).
//
// The Container runs code that a chat wrote, so:
// - it starts with no Internet. Its requests go through the Worker, which lets through only reads
//   of registry.npmjs.org (for `npm ci`) and GET requests of aula's hosted files (`aula check`
//   narrates with the voice weights of aula's host, or of the app when the root's aula.json names
//   it as its `cloud`): each such URL ends in /<sha256>/<name>, and the Worker answers it from R2
//   only (`readHosted`; the first `player()` of an aula version fills it);
// - it gets the commit with git from http://source/, which the Worker answers with a read token of
//   the repository: the Container holds no token, and a push there is refused;
// - its output is user input: the site goes through the checks of `storeSite`, and the merge commit
//   of publish must have main and the commit as its parents, and the bytes of its id.

import {
  DurableObject,
  WorkerEntrypoint,
  WorkflowEntrypoint,
  type WorkflowEvent,
  type WorkflowStep,
} from "cloudflare:workers";

import type { Diff, Snapshot, StoredDiff } from "aula-cloud-core";

import { stopContainer } from "./container.ts";
import { type Env, settings } from "./env.ts";
import { Parsers } from "../cli/parsers.ts";
import { concat } from "./pkt.ts";
import { ownPlayer, PLAYER_MANIFEST, player, playerOrRefusal } from "./players.ts";
import {
  archivedRepository,
  buildEnded,
  buildStarted,
  buildId,
  deleteHead,
  deployed,
  type PublishVia,
  setHead,
  verdictOfCommit,
  verdictsOfPublishDeleted,
} from "./records.ts";
import {
  branches,
  descends,
  MAIN,
  mainOf,
  password,
  PUBLISH_SECONDS,
  repository as openRepository,
  setMain,
} from "./repos.ts";
import { randomId, storeSite } from "./upload.ts";

/** The time of one step of a build, in milliseconds. */
export interface StepTime {
  readonly step: string;
  readonly ms: number;
}

/** The build of a commit, in R2 at builds/<repository>/<commit>.json: the id of its site and the
 * folder of each video, or why it failed; and the time of each step (none in a build of an older
 * release). */
export type Built = ({ readonly site: string; readonly videos: readonly string[] } | { readonly errors: string }) & {
  readonly steps?: readonly StepTime[] | null | undefined;
};

/** A build that runs, in R2 at running/<repository>/<commit>.json: its step now, and the time of
 * the push (milliseconds since the epoch). */
export interface Running {
  readonly step: string;
  readonly started: number;
}

const buildKey = (repository: string, commit: string): string => `builds/${repository}/${commit}.json`;
const snapshotKey = (repository: string, commit: string): string => `builds/${repository}/${commit}.snapshot.json`;
const diffKey = (repository: string, commit: string): string => `builds/${repository}/${commit}.diff.json`;
const runningKey = (repository: string, commit: string): string => `running/${repository}/${commit}.json`;

/** The build of a commit, or null while it runs (or before it starts). */
export async function readBuild(
  bucket: R2Bucket,
  repository: string,
  commit: string,
): Promise<Built | null | undefined> {
  const object = await bucket.get(buildKey(repository, commit));
  // The app wrote it.
  return object == null ? null : object.json<Built>();
}

/** The snapshot of a build (`aula check --snapshot`), or null when it has none (a failed build
 * or an old one). */
async function readSnapshot(
  bucket: R2Bucket,
  repository: string,
  commit: string,
): Promise<Snapshot | null | undefined> {
  const object = await bucket.get(snapshotKey(repository, commit));
  // The app wrote it.
  return object == null ? null : object.json<Snapshot>();
}

/** The diff of a branch commit against main (`aula diff`), with its base commit, or null when it
 * has none (main, or a failed build). */
export async function readDiff(
  bucket: R2Bucket,
  repository: string,
  commit: string,
): Promise<StoredDiff | null | undefined> {
  const object = await bucket.get(diffKey(repository, commit));
  // The app wrote it.
  return object == null ? null : object.json<StoredDiff>();
}

/** The step of a build that runs, or null when it has not started or has ended. */
export async function readRunning(
  bucket: R2Bucket,
  repository: string,
  commit: string,
): Promise<Running | null | undefined> {
  const object = await bucket.get(runningKey(repository, commit));
  // The app wrote it.
  return object == null ? null : object.json<Running>();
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
/** The path of a hosted file: it ends in /<sha256>/<name>. */
const HOSTED_PATH = /\/([0-9a-f]{64})\/([^/]+)$/;

/** The hosted file that `path` ends with (`…/<sha256>/<name>`), from R2
 * (hosted/<sha256>/<name>): its SHA-256 and its object, null when R2 does not have it. Null when
 * the path names no hosted file. */
async function storedHosted(
  env: Env,
  path: string,
): Promise<{ sha256: string; object: R2ObjectBody | null | undefined } | null | undefined> {
  const match = HOSTED_PATH.exec(path);
  const sha256 = match?.[1];
  const name = match?.[2];
  if (sha256 == null || name == null) return null;
  return { sha256, object: await env.BUNDLES.get(`hosted/${sha256}/${name}`) };
}

/** The hosted file that `path` ends with, from R2. When R2 does not have it, the player of the
 * Worker's own version comes into R2 first (`ownPlayer`), and R2 is read again: a new install has
 * no hosted file before its first player. The app's own route (`/<sha256>/<name>`, for the CLI and
 * the players of a repository whose `cloud` is the app) reads it. The Container (`Hosted`) reads
 * R2 only, because the build's `player` step fills it before `aula check`. */
export async function readHosted(
  env: Env,
  path: string,
): Promise<{ sha256: string; object: R2ObjectBody | null | undefined } | null | undefined> {
  const stored = await storedHosted(env, path);
  if (stored == null || stored.object != null) return stored;
  await ownPlayer(env);
  return await storedHosted(env, path);
}
/** The host name of the repository's git in the Container. */
const SOURCE_HOST = "source";
/** The longest errors that a build keeps: the end of the output. */
export const ERRORS_LENGTH = 20_000;
const ZERO = "0".repeat(40);
const COMMIT = /^[0-9a-f]{40}$/;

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

/** The steps of a build, in the repository: each must pass. `player` runs in the Worker. */
const STEPS: readonly (readonly [string, string | null | undefined])[] = [
  ["npm ci", "npm ci"],
  ["player", null],
  ["aula check", `./node_modules/.bin/aula check --snapshot ${SNAPSHOT}`],
  ["aula site", `./node_modules/.bin/aula site ${OUT}`],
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
  end(): readonly StepTime[];
}

function recordSteps(
  log: JobLog,
  started: number,
  write: ((running: Running) => Promise<void>) | null | undefined,
): Steps {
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
  return {
    async next(name) {
      close();
      step = name;
      await write?.({ step, started });
    },
    end() {
      close();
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

/** What a command in the Container gave: its exit code and its output (stdout and stderr). */
interface Ran {
  readonly code: number;
  readonly output: string;
}

async function sh(container: Container, script: string, cwd: string): Promise<Ran> {
  const process = await container.exec(["sh", "-c", script], { cwd, env: ENV, stderr: "combined" });
  const { stdout, exitCode } = await process.output();
  return { code: exitCode, output: new TextDecoder().decode(stdout) };
}

const tail = (output: string): string =>
  output.length <= ERRORS_LENGTH ? output.trim() : `…${output.slice(-ERRORS_LENGTH).trim()}`;

/** The text of `path` in the Container, or the text of its error. */
async function containerCat(container: Container, path: string): Promise<Ran> {
  const process = await container.exec(["cat", path], { stderr: "ignore" });
  const { stdout, exitCode } = await process.output();
  if (exitCode !== 0) return { code: exitCode, output: `the Container has no ${path}` };
  return { code: 0, output: new TextDecoder().decode(stdout) };
}

/** The snapshot text after Beff checks its shape, or why it is refused. */
function parseSnapshot(text: string): Snapshot | string {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return "the snapshot is not JSON";
  }
  const parsed = Parsers.Snapshot.safeParse(value);
  return parsed.success ? parsed.data : "the snapshot has a bad shape";
}

/** The diff text after Beff checks its shape, or why it is refused. */
function parseDiff(text: string): Diff | string {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return "the diff is not JSON";
  }
  const parsed = Parsers.Diff.safeParse(value);
  return parsed.success ? parsed.data : "the diff has a bad shape";
}

/** The id of a git object: the SHA-1 of its header and its bytes. */
async function objectId(type: string, bytes: Uint8Array): Promise<string> {
  const header = new TextEncoder().encode(`${type} ${String(bytes.length)}\0`);
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-1", concat([header, bytes])));
  return Array.from(digest, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** The parents of a commit object, from its header lines. */
function parents(commit: string): string[] {
  const header = commit.slice(0, commit.indexOf("\n\n"));
  return header
    .split("\n")
    .filter((line) => line.startsWith("parent "))
    .map((line) => line.slice("parent ".length));
}

/** The merge commit of publish and the pack of its new objects. */
interface Merge {
  readonly oid: string;
  readonly pack: Uint8Array;
}

/** The files of a merge in conflict. */
interface Conflicts {
  readonly conflicts: readonly string[];
}

/** What a job gave: the files in conflict, or the build (the merge when it merged, and the step
 * that failed, if any). */
type Job =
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

/** What publish did: main is the commit now (merged: a merge of it), or why it refused; a refusal
 * for a missing approval carries the commit. */
export type Published =
  | { readonly main: string; readonly merged: boolean; readonly built: Built }
  | { readonly refused: string; readonly approval?: string | null | undefined };

/** The aula version of the CLI that `npm ci` installed in the Container, or null when the
 * repository has none (then `aula check` fails and says why). */
async function cliVersion(container: Container): Promise<string | null | undefined> {
  const cli = await sh(container, "cat node_modules/@beff/aula-cli/package.json", SOURCE);
  // The package.json of the CLI that npm installed: its version only.
  const version: unknown = cli.code === 0 ? Reflect.get(Object(JSON.parse(cli.output)), "version") : null;
  return typeof version === "string" ? version : null;
}

/** A Durable Object for each build (`build:<repository>:<commit>`) and for the publish of each
 * repository (`publish:<repository>`): each runs its jobs one at a time in its Container. */
export class Builder extends DurableObject<Env> {
  private readonly lock: Lock = { tail: Promise.resolve() };
  /** The SHA-256 of each hosted file that the Container of the job asked for and R2 does not have. */
  private missing: string[] = [];

  /** Hosted notes a hosted file that R2 does not have. */
  missed(sha256: string): void {
    this.missing.push(sha256);
  }

  /** Builds a commit of a repository and writes its build, if it has none. `branch` is the branch
   * of the push; `pushedAt` is its time, in milliseconds since the epoch. */
  async build(repository: string, commit: string, branch: string, pushedAt: number): Promise<void> {
    await locked(this.lock, async () => {
      if ((await readBuild(this.env.BUNDLES, repository, commit)) != null) return;
      await buildStarted(this.env.DB, { repository, branch, commit });
      const running = runningKey(repository, commit);
      const log = { repository, commit, main: null };
      const job = await this.job(
        repository,
        commit,
        null,
        branch,
        recordSteps(log, pushedAt, async (now) => {
          await this.env.BUNDLES.put(running, JSON.stringify(now));
        }),
        null,
      );
      if ("built" in job) {
        await this.env.BUNDLES.put(buildKey(repository, commit), JSON.stringify(job.built));
        if (!("errors" in job.built)) {
          if (job.snapshot != null) {
            await this.env.BUNDLES.put(snapshotKey(repository, commit), job.snapshot);
          }
          if (job.diff != null) {
            await this.env.BUNDLES.put(diffKey(repository, commit), JSON.stringify(job.diff));
          }
        }
        await buildEnded(this.env.DB, repository, commit, job.built, job.step);
        ended(log, job.built);
      }
      await this.env.BUNDLES.delete(running);
    });
  }

  /** Moves main of a repository to a commit whose build passed: a fast-forward, or a merge with main
   * that passes its build too. Writes the deployment row with its user and where it came from. */
  async publish(repository: string, commit: string, user: string, via: PublishVia): Promise<Published> {
    return locked(this.lock, () => this.publishNow(repository, commit, user, via));
  }

  private async publishNow(repository: string, commit: string, user: string, via: PublishVia): Promise<Published> {
    if ((await archivedRepository(this.env.DB, repository)) != null) {
      return { refused: `the repository ${repository} is archived` };
    }
    const verdict = await verdictOfCommit(this.env.DB, repository, commit);
    if (verdict?.verdict !== "approved") {
      return {
        refused: `${commit} is not approved: a person must approve the latest version on the branch page before publish`,
        approval: commit,
      };
    }
    const built = await readBuild(this.env.BUNDLES, repository, commit);
    if (built == null)
      return { refused: `the build of ${commit} has not ended: call list, and publish when it has links` };
    if ("errors" in built) {
      return {
        refused: `${commit} failed its build: fix the errors that list gives, push, and publish the new commit`,
      };
    }
    using repo = await openRepository(this.env.ARTIFACTS, repository);
    if (repo == null) return { refused: `there is no repository ${repository}: call remote, then push a branch` };
    const { remote: url } = await repo.info();
    const token = await repo.createToken("write", PUBLISH_SECONDS);
    await using revoke = {
      [Symbol.asyncDispose]: async () => {
        await repo.revokeToken(token.id);
      },
    };
    const auth = { username: "x", password: password(token) };
    const refs = await branches(repo, url);
    const main = refs.find(({ ref }) => ref === MAIN)?.oid;
    const publishedBranches = refs
      .filter(({ ref, oid }) => ref !== MAIN && oid === commit)
      .map(({ ref }) => ref.slice("refs/heads/".length));
    const published = async (newMain: string): Promise<void> => {
      await setHead(this.env.DB, { repository, branch: "main", commit: newMain });
      await verdictsOfPublishDeleted(this.env.DB, repository, commit, publishedBranches);
    };
    if (main === commit) {
      await published(commit);
      return { main, merged: false, built };
    }
    if (main == null || (await descends(url, auth, main, commit))) {
      const moved = await setMain(url, auth, main, commit, null);
      if ("refused" in moved) return moved;
      await deployed(this.env.DB, { repository, commit, build: buildId(repository, commit), user, via });
      await published(commit);
      return { main: commit, merged: false, built };
    }
    const log = { repository, commit, main };
    const job = await this.job(repository, commit, main, null, recordSteps(log, Date.now(), null), async (merge) => {
      await buildStarted(this.env.DB, { repository, branch: "main", commit: merge.oid });
    });
    if ("conflicts" in job) {
      return {
        refused: `${commit} conflicts with main (${main}) in ${job.conflicts.join(", ")}: pull main, merge it into the branch, fix these files, push and publish again`,
      };
    }
    if ("errors" in job.built) {
      if (job.merge != null) {
        await this.env.BUNDLES.put(buildKey(repository, job.merge.oid), JSON.stringify(job.built));
        await buildEnded(this.env.DB, repository, job.merge.oid, job.built, job.step);
        ended({ ...log, commit: job.merge.oid }, job.built);
      }
      return {
        refused: `the merge of ${commit} with main (${main}) failed its build: pull main, merge it into the branch, fix the errors, push and publish again\n${job.built.errors}`,
      };
    }
    if (job.merge == null) throw new Error("a job with main gave no merge commit");
    await this.env.BUNDLES.put(buildKey(repository, job.merge.oid), JSON.stringify(job.built));
    if (job.snapshot != null) {
      await this.env.BUNDLES.put(snapshotKey(repository, job.merge.oid), job.snapshot);
    }
    await buildEnded(this.env.DB, repository, job.merge.oid, job.built, job.step);
    ended({ ...log, commit: job.merge.oid }, job.built);
    const moved = await setMain(url, auth, main, job.merge.oid, job.merge.pack);
    if ("refused" in moved) return moved;
    await deployed(this.env.DB, {
      repository,
      commit: job.merge.oid,
      build: buildId(repository, job.merge.oid),
      user,
      via,
    });
    await published(job.merge.oid);
    return { main: job.merge.oid, merged: true, built: job.built };
  }

  /** Builds commit, or the merge of commit into main, in a new Container. `branch` is the branch of
   * a branch build (null for a merge of publish, or "main" for the build of a base commit of main).
   * `onMerge` is called with the merge commit as soon as it is made, before its steps run. */
  private async job(
    repository: string,
    commit: string,
    main: string | null | undefined,
    branch: string | null | undefined,
    steps: Steps,
    onMerge: ((merge: Merge) => Promise<void>) | null | undefined,
  ): Promise<Job> {
    await steps.next("Container start");
    await using box = await this.box(repository);
    const { container } = box;
    // The first command waits for the Container to run.
    await sh(container, "true", "/");
    await steps.next("git checkout");
    const fetched = await sh(
      container,
      [
        "set -e",
        `git init -q ${SOURCE}`,
        `cd ${SOURCE}`,
        `git fetch -q --no-tags http://${SOURCE_HOST}/${repository}.git ${commit} ${main ?? ""}`,
        `git checkout -q --detach ${main ?? commit}`,
      ].join("\n"),
      "/",
    );
    if (fetched.code !== 0)
      throw new Error(`the Container could not get ${commit} of ${repository}:\n${fetched.output}`);
    let merge: Merge | null | undefined = null;
    if (main != null) {
      await steps.next("merge");
      const merged = await mergeCommit(container, main, commit);
      if ("conflicts" in merged) {
        steps.end();
        return merged;
      }
      merge = merged;
      if (onMerge != null) await onMerge(merge);
    }
    for (const [name, script] of STEPS) {
      await steps.next(name);
      if (script == null) {
        // The player of the CLI's aula version, in R2 before `aula check` asks for its hosted files.
        const version = await cliVersion(container);
        const got = version == null ? null : await playerOrRefusal(this.env, version);
        if (got != null && "refused" in got) {
          return {
            built: { errors: `${name} failed:\n${got.refused.message}`, steps: steps.end() },
            merge,
            step: name,
          };
        }
        continue;
      }
      const ran = await sh(container, script, SOURCE);
      if (ran.code !== 0) {
        const language = await this.otherLanguage(container);
        return {
          built: { errors: `${language}${name} failed:\n${tail(ran.output)}`, steps: steps.end() },
          merge,
          step: name,
        };
      }
    }
    const failed = (step: string, output: string): Job => ({
      built: { errors: `${step} failed:\n${tail(output)}`, steps: steps.end() },
      merge,
      step,
    });
    const snapshotFile = await containerCat(container, SNAPSHOT);
    if (snapshotFile.code !== 0) return failed("aula check", snapshotFile.output);
    const snapshot = parseSnapshot(snapshotFile.output);
    if (typeof snapshot === "string") return failed("aula check", snapshot);
    let diff: StoredDiff | null | undefined;
    if (branch != null && branch !== "main") {
      await steps.next("merge base");
      const mainCommit = await mainOf(this.env.DB, repository);
      let base: string | null | undefined = null;
      if (mainCommit != null) {
        const got = await sh(
          container,
          [
            "set -e",
            `cd ${SOURCE}`,
            `git fetch -q --no-tags http://${SOURCE_HOST}/${repository}.git main`,
            "git merge-base HEAD FETCH_HEAD",
          ].join("\n"),
          SOURCE,
        );
        if (got.code !== 0) return failed("merge base", got.output);
        const found = got.output.trim().split("\n").at(-1)?.trim() ?? "";
        if (!COMMIT.test(found)) {
          return failed("merge base", `the merge base with main is not a commit id: ${got.output}`);
        }
        base = found;
      }
      await steps.next("base build");
      if (base != null && base !== commit) {
        let built = await readBuild(this.env.BUNDLES, repository, base);
        if (built == null) {
          await this.env.BUILDER.getByName(`build:${repository}:${base}`).build(repository, base, "main", Date.now());
          built = await readBuild(this.env.BUNDLES, repository, base);
        }
        if (built == null) return failed("base build", `the build of ${base} gave no result`);
        if ("errors" in built) return failed("base build", built.errors);
        if ((await readSnapshot(this.env.BUNDLES, repository, base)) == null) {
          return failed("base build", `the build of ${base} has no snapshot`);
        }
      }
      await steps.next("aula diff");
      if (base != null && base !== commit) {
        const url = `http://${SOURCE_HOST}/snapshot/${repository}/${base}.json`;
        const got = await sh(
          container,
          `node --input-type=commonjs -e 'const fs = require("node:fs"); fetch(${JSON.stringify(url)}).then(async (response) => { if (!response.ok) throw new Error("base snapshot: HTTP " + response.status); fs.writeFileSync(${JSON.stringify(BASE)}, Buffer.from(await response.arrayBuffer())); }).catch((error) => { console.error(error.message); process.exit(1); });'`,
          SOURCE,
        );
        if (got.code !== 0) return failed("aula diff", got.output);
      }
      const command =
        base == null
          ? `./node_modules/.bin/aula diff ${SNAPSHOT} > ${DIFF}`
          : base === commit
            ? `./node_modules/.bin/aula diff ${SNAPSHOT} ${SNAPSHOT} > ${DIFF}`
            : `./node_modules/.bin/aula diff ${BASE} ${SNAPSHOT} > ${DIFF}`;
      const ran = await sh(container, command, SOURCE);
      if (ran.code !== 0) return failed("aula diff", ran.output);
      const diffFile = await containerCat(container, DIFF);
      if (diffFile.code !== 0) return failed("aula diff", diffFile.output);
      const parsed = parseDiff(diffFile.output);
      if (typeof parsed === "string") return failed("aula diff", parsed);
      diff = { base, ...parsed };
    }
    await steps.next("store");
    const execStart = Date.now();
    const tar = await container.exec(["tar", "-C", OUT, "-c", "--exclude=./assets", "."], { stderr: "ignore" });
    // The time to start tar in the Container; storeSite logs the rest of the store.
    console.log(JSON.stringify({ message: "aula-cloud store exec", repository, commit, ms: Date.now() - execStart }));
    if (tar.stdout == null) throw new Error("the Container gave no output for the tar of the site");
    // The output of the Container is user input: the checks of storeSite.
    const stored = await storeSite(tar.stdout, this.env, settings(this.env), randomId());
    // A refusal can stop reading the tar early: its Container then goes with the job.
    if ("refused" in stored) {
      return {
        built: { errors: `the site of aula site is refused: ${stored.refused.message}`, steps: steps.end() },
        merge,
        step: "aula site",
      };
    }
    if ((await tar.exitCode) !== 0) throw new Error("the tar of the site failed in the Container");
    return {
      built: { site: stored.id, videos: stored.videos, steps: steps.end() },
      merge,
      step: null,
      snapshot: snapshotFile.output,
      diff,
    };
  }

  /** Why the build failed when its Container asked for hosted files that R2 does not have: the
   * repository is in another language than the app's. The player of the repository's aula version
   * (its aula-player.json, through `player()`) lists the hosted files of each language. "" when
   * nothing was missing. */
  private async otherLanguage(container: Container): Promise<string> {
    if (this.missing.length === 0) return "";
    const { language } = settings(this.env);
    const own = `this app builds repositories in ${language} (language ${language} of aula-cloud.jsonc), and R2 has only their hosted files`;
    const version = await cliVersion(container);
    let hosted: unknown = null;
    if (version != null) {
      const prefix = await player(this.env, version);
      const manifest = await this.env.BUNDLES.get(`${prefix}${PLAYER_MANIFEST}`);
      if (manifest != null) hosted = Reflect.get(Object(await manifest.json()), "hosted");
    }
    const repositoryLanguage = Object.entries(Object(hosted)).find(
      ([, files]) =>
        Array.isArray(files) && files.some((file) => this.missing.includes(Reflect.get(Object(file), "sha256"))),
    )?.[0];
    if (repositoryLanguage == null || repositoryLanguage === language)
      return `the repository needs hosted files that this app does not have: ${own}\n`;
    return `the repository is in ${repositoryLanguage}: ${own}\n`;
  }

  /** A new Container for a job on repository: no Internet, the repository's git at http://source/
   * (with a read token that only the Worker holds), and reads of npm and of aula's hosted files. */
  private async box(repository: string): Promise<Box> {
    const container = this.ctx.container;
    if (container == null)
      throw new Error(
        "the Builder has no Container: the Wrangler config must give it one (run npx aula-cloud wrangler)",
      );
    await stopContainer(container);
    const repo = await openRepository(this.env.ARTIFACTS, repository);
    if (repo == null) throw new Error(`there is no repository ${repository}`);
    const token = await repo.createToken("read", 3600);
    const { remote } = await repo.info();
    const source = this.ctx.exports.Source({ props: { remote, password: password(token), repository } });
    await container.interceptOutboundHttp(SOURCE_HOST, source);
    await container.interceptOutboundHttps(REGISTRY, this.ctx.exports.Registry);
    this.missing = [];
    const hosted = this.ctx.exports.Hosted({ props: { builder: this.ctx.id.toString() } });
    await container.interceptOutboundHttps(HOSTED_HOST, hosted);
    // A root whose `cloud` is this app gets its hosted files from the app. An app of `aula-cloud
    // dev` is on localhost, which the Container cannot reach.
    const { app } = settings(this.env);
    if (app.protocol === "https:") await container.interceptOutboundHttps(app.host, hosted);
    const image = container.images["base"];
    if (image == null)
      throw new Error(
        "the Builder has no image base: the Wrangler config must give it one (run npx aula-cloud wrangler)",
      );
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

/** Logs the end of a build: its result, and the time of each step. */
function ended(log: JobLog, built: Built): void {
  const total = (built.steps ?? []).reduce((sum, { ms }) => sum + ms, 0);
  const result = "errors" in built ? "failed" : "passed";
  console.log(JSON.stringify({ message: "aula-cloud build ended", ...log, result, total, steps: built.steps }));
}

/** Merges commit into main (checked out) with git, before any code of the repository runs: the merge
 * commit and the pack of its new objects, or the files in conflict. */
async function mergeCommit(container: Container, main: string, commit: string): Promise<Merge | Conflicts> {
  const ran = await sh(
    container,
    [
      `if ! git merge -q --no-ff --no-edit -m "Merge ${commit} into main" ${commit} > /dev/null 2>&1; then`,
      "  git diff --name-only --diff-filter=U",
      "  exit 3",
      "fi",
      "git rev-parse HEAD",
    ].join("\n"),
    SOURCE,
  );
  const lines = ran.output
    .trim()
    .split("\n")
    .filter((line) => line !== "");
  if (ran.code === 3) return { conflicts: lines };
  const oid = lines[0] ?? "";
  if (ran.code !== 0 || !COMMIT.test(oid)) throw new Error(`git merge failed in the Container:\n${ran.output}`);
  const raw = await container.exec(["git", "cat-file", "commit", oid], { cwd: SOURCE, stderr: "ignore" });
  const object = new Uint8Array((await raw.output()).stdout);
  // The merge commit must be the bytes of its id, with main and the commit as its parents.
  const text = new TextDecoder().decode(object);
  if ((await objectId("commit", object)) !== oid || parents(text).join(" ") !== `${main} ${commit}`) {
    throw new Error(`the Container gave a merge commit ${oid} that is not the merge of ${commit} into ${main}`);
  }
  const packed = await container.exec(
    ["sh", "-c", `printf '%s\\n' ${oid} ^${main} ^${commit} | git pack-objects --revs --stdout -q`],
    { cwd: SOURCE, env: ENV, stderr: "ignore" },
  );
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
      const object = await this.env.BUNDLES.get(snapshotKey(snapshot[1], snapshot[2]));
      if (object == null) return new Response("this build has no snapshot\n", { status: 404 });
      return new Response(object.body, { headers: { "Content-Type": "application/json" } });
    }
    const service = /^\/[^/]+\.git(\/info\/refs|\/git-upload-pack)$/.exec(url.pathname)?.[1];
    const read =
      (service === "/info/refs" && request.method === "GET" && url.searchParams.get("service") === "git-upload-pack") ||
      (service === "/git-upload-pack" && request.method === "POST");
    if (service == null || !read) return new Response("the Container may only fetch\n", { status: 403 });
    const headers = new Headers();
    for (const name of ["content-type", "content-encoding", "accept", "git-protocol"]) {
      const value = request.headers.get(name);
      if (value != null) headers.set(name, value);
    }
    headers.set("Authorization", `Basic ${btoa(`x:${this.ctx.props.password}`)}`);
    return fetch(this.ctx.props.remote + service + url.search, { method: request.method, headers, body: request.body });
  }
}

/** npm's registry for `npm ci` in the Container: GET and HEAD only, so that nothing is published. */
export class Registry extends WorkerEntrypoint<Env> {
  override async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (url.hostname !== REGISTRY || (request.method !== "GET" && request.method !== "HEAD")) {
      return new Response(`the Container may only read ${REGISTRY}\n`, { status: 403 });
    }
    return fetch(url, { method: request.method, headers: { accept: request.headers.get("accept") ?? "*/*" } });
  }
}

/** aula's hosted files for the Container: a GET of <path>/<sha256>/<name> of aula's host or of the
 * app, from R2 (`storedHosted`). Nothing else: a file that is not in R2 is 404, and the Worker
 * neither fills R2 nor calls aula's host. */
export class Hosted extends WorkerEntrypoint<Env, { builder: string }> {
  override async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const host = url.hostname === HOSTED_HOST || url.host === settings(this.env).app.host;
    const hosted = host && request.method === "GET" ? await storedHosted(this.env, url.pathname) : null;
    if (hosted == null) return new Response("the Container may only get aula's hosted files\n", { status: 403 });
    if (hosted.object == null) {
      await this.env.BUILDER.get(this.env.BUILDER.idFromString(this.ctx.props.builder)).missed(hosted.sha256);
      return new Response("this app does not have this hosted file\n", { status: 404 });
    }
    return new Response(hosted.object.body);
  }
}

/** The branch that a push event moves or deletes: `commit` is null when the push deletes it. */
interface PushEvent {
  readonly repository: string;
  readonly branch: string;
  readonly commit: string | null | undefined;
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
  if (after === ZERO) return { repository, branch, commit: null };
  if (!COMMIT.test(after)) return null;
  return { repository, branch, commit: after };
}

/** The Workflow of each push event of Artifacts (triggers.events of wrangler.base.jsonc): it writes
 * the head of the branch in D1, and builds the commit of a branch that is not main. */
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
    await step.do("head", { retries: { limit: 0, delay: 0 }, timeout: "1 minute" }, async () => {
      if (push.commit == null) await deleteHead(this.env.DB, push.repository, push.branch);
      else
        await setHead(this.env.DB, {
          repository: push.repository,
          branch: push.branch,
          commit: push.commit,
          pushed: event.timestamp.toISOString(),
        });
      return null;
    });
    const commit = push.commit;
    if (commit == null || push.branch === "main") return null;
    await step.do("build", { retries: { limit: 0, delay: 0 }, timeout: "30 minutes" }, async () => {
      await this.env.BUILDER.getByName(`build:${push.repository}:${commit}`).build(
        push.repository,
        commit,
        push.branch,
        event.timestamp.getTime(),
      );
      return null;
    });
    return null;
  }
}
