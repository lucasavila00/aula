// The builds of the app: each commit that a push brings to a branch of a repository gets one, and one
// Container makes it. Artifacts sends a push event to the Workflow `Build`, which asks the Durable
// Object `Builder` of the first build of the commit to accept it (the git proxy accepted it already
// when the push came through it) and to run it. The Builder owns its build (build-owner.ts, ADR 39):
// its states, its deadlines, its row and its result.
//
// The build is one function (`Builder.build`), with one Container (container/Dockerfile of
// @beff/aula-cloud) that runs the normal CLI:
//
// 1. The site: `npm ci`, then `aula build dist --json-metadata aula-build.json --thumbnails
//    /tmp/aula-thumbnails`, the build API of contract 1 (docs/contracts/build-play.md). Before
//    `aula build`, the Worker reads the version of the installed @beff/aula-cli: an aula older than the
//    first of contract 1 cannot write a metadata file. Then it reads only the metadata file
//    (metadata.ts). R2 gets each CDN file of `cdn` of the metadata file (hosted.ts), each thumbnail at
//    stills/<repository>/<video>-<hash>.png, the player (`aula-npm/` of `dist/`) one time for each
//    `npm.id` (player-files.ts), and the other files of `dist/` with `storeSite` (upload.ts).
// 2. The audio: `aula narrate` for the cues that R2 does not have.
// 3. Passed: the result goes to builds/<build id>.json (results.ts), and the row in D1 follows
//    (records.ts).
//
// A Retry is a new build, from the start: it makes only the cues, the player and the hosted files that
// R2 does not have. The newest build that passed is the current build of its commit, and its site is the
// link of the commit. The changes of a commit are made on demand from the snapshots of two results
// (changes.ts, changes-for.ts); no diff is stored.
//
// The Container runs code that a chat wrote, so:
// - it starts with no Internet. Its requests go through the Worker, which lets through only reads
//   of registry.npmjs.org (for `npm ci`) and GET requests of aula's CDN files (`aula build`
//   narrates with the voice weights of aula's CDN at `/aula-cdn/<key>`, or of the app at
//   `/aula-cdn/<key>` when the root's aula.json names it as its `cloud`), which the Worker answers
//   from R2, which
//   gets a missing file from aula's CDN (`readCdn`);
// - it gets the commit with git from http://source/, which the Worker answers with a read token of
//   the repository: the Container holds no token, and a push there is refused;
// - it gets http://narration/ only after its site is in R2, and only for the sentences of the
//   missing cues of the build (narration-service.ts, ADR 32);
// - its output is user input: the site goes through the checks of `storeSite`.
//
// Publish writes a squash commit on main with the reviewed tree and copies the result of its passed
// build: it starts no Container.

import type { Capabilities } from "@beff/diy";
import {
  DurableObject,
  WorkerEntrypoint,
  WorkflowEntrypoint,
  type WorkflowEvent,
  type WorkflowStep,
} from "cloudflare:workers";

import {
  type BuildBuilt,
  type MissingCue,
  type BuildStep,
  type NarratorPick,
  cueHash,
  CDN_FOLDER,
  METADATA_FILE as METADATA,
  noMetadata,
  NPM_FOLDER,
  parseVersion,
  type Version,
  versionMessage,
} from "aula-cloud-core";
import { parseJson, settled } from "aula-engine/errors";

import { type BindingsCapability, type WallClockCapability, create, isoTime, parseTime } from "./capabilities.ts";
import { type CommandResult, retryCommand, runCommand, stopContainer, TIMED_OUT } from "./container.ts";
import { type Env, settings } from "./env.ts";
import { archiveRef, gitRefs, refMoved, versionsAt, versionsKept } from "./cache.ts";
import { displayDraftName } from "./drafts.ts";
import { COMMANDS, readVideoThumbnails } from "./build-steps.ts";
import { buildSteps, errorsText, NO_CLI, parseMetadata, tooOldAula } from "./metadata.ts";
import { type HoldState, type Lock, locked } from "./hold.ts";
import { hostedHost, mirrorCdn, readCdn } from "./hosted.ts";
import { readPlayer, storePlayer } from "./player-files.ts";
import { sentencesOf, takeSentence } from "./narration-service.ts";
import { cueKey, voices, preparedVoices, invalidPick } from "./narration.ts";
import { ifAbsent } from "./r2.ts";
import { buildOwner } from "./build-owner.ts";
import {
  archivedRepository,
  buildIdOf,
  buildIsActive,
  buildOf,
  buildsOf,
  currentOf,
  insertPublished,
  newestBuild,
  stepStarted,
  type BuildInput,
  type BuildRecord,
} from "./records.ts";
import { type Failure, type Outcome, type Passed, readResult, writeResult } from "./results.ts";
import { historyOf, MAIN, password, PUBLISH_SECONDS, pushRefs, repository as openRepository } from "./repos.ts";
import { objectId, onePack, publishBase, squashBytes, squashedOf } from "./squash.ts";
import { siteId, type StoredSite, storeSite } from "./upload.ts";

/** The version of @beff/aula, which the build of the Worker writes in (scripts/build.ts). */
declare const AULA_VERSION: string;

/** The narrators of a site whose cues are in R2. */
type Narration = Pick<Passed, "narrators" | "preparedVoices">;

const failure = (errors: string): Failure => ({ state: "failed", errors });

/** The key of the thumbnail `name` of a repository in R2. The name has a hash of the bytes
 * (`readVideoThumbnails`), so the builds of a repository with the same picture share one object. */
const thumbnailKey = (repository: string, name: string): string => `stills/${repository}/${name}`;

/** The thumbnail PNG `name` of a repository, or null when R2 does not have it. */
export async function readThumbnail(
  capabilities: Capabilities<BindingsCapability>,
  repository: string,
  name: string,
): Promise<R2ObjectBody | null | undefined> {
  return capabilities.bindings.BUNDLES.get(thumbnailKey(repository, name));
}

/** What a retry did: the new build, after it ran, or why the retry refused. */
export type Retried = { readonly build: BuildRecord } | { readonly refused: string };

/** Retries the build `id` by hand: makes and runs the next build of the same commit, from the start, when
 * the newest build of the commit is ended. The retrying person `by` counts as its start for
 * `buildsPerPersonPerHour`. There are no automatic retries. */
export async function retryBuild(
  capabilities: Capabilities<BindingsCapability | WallClockCapability>,
  id: string,
  by: string,
): Promise<Retried> {
  const previous = await buildOf(capabilities, id);
  if (previous == null) return { refused: `there is no build ${id}` };
  const { repository, branch, commit } = previous;
  if ((await archivedRepository(capabilities, repository)) != null) {
    return { refused: `the repository ${repository} is archived` };
  }
  const newest = (await newestBuild(capabilities, repository, commit)) ?? previous;
  if (buildIsActive(newest)) {
    return {
      refused: `${repository}@${commit} has a build that is not ended (build ${String(newest.n)} is ${newest.state}): retry it when it ends`,
    };
  }
  const input: BuildInput = { repository, branch, commit, pushedBy: by };
  const n = newest.n + 1;
  const next = buildIdOf(input, n);
  const builder = capabilities.bindings.BUILDER.getByName(next);
  if (!(await builder.accept(input, n, isoTime(capabilities.clock.wall())))) {
    return { refused: `${repository}@${commit} has a newer build: call list, and retry its newest build` };
  }
  await builder.run();
  const made = await buildOf(capabilities, next);
  if (made == null) throw new Error(`the retry made no build ${next}`);
  return { build: made };
}

/** The folder in the Container where the repository is, and where `aula build` writes its site
 * (`dist/` of the repository). */
const SOURCE = "/work/repository";
const OUT = `${SOURCE}/dist`;
const METADATA_FILE = `${SOURCE}/${METADATA}`;
/** The list of the cues that `aula narrate` makes, and the folder where it writes them. */
const MISSING_FILE = "/tmp/aula-missing.json";
const CUES = "/tmp/aula-cues";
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

/** What a build logs on each line. */
type BuildLog = Pick<BuildRecord, "repository" | "commit">;

/** The steps of a build, for a person who reads how long each took. */
interface Steps {
  /** Ends the step now and starts the step `step`: the row shows it. */
  next(step: string): Promise<void>;
  /** The phases that `aula build` gives, in place of the time of the whole command. */
  phases(phases: readonly BuildStep[]): void;
  /** Ends the last step, and gives the time of each. */
  end(): readonly BuildStep[];
}

/** Records the steps of the build `row`. Each end logs a JSON line (in `wrangler tail`, the Workers logs
 * and the output of `aula-cloud dev`). */
function recordSteps(
  capabilities: Capabilities<WallClockCapability | BindingsCapability>,
  { id, repository, commit, created_at }: BuildRecord,
): Steps {
  const times: BuildStep[] = [];
  const created = parseTime(created_at);
  const started = Number.isNaN(created) ? capabilities.clock.wall() : created;
  // From the push (or the retry) to the start of the build.
  let step = "wait";
  let at = started;
  let inside: readonly BuildStep[] | null | undefined = null;
  const close = (): void => {
    const now = capabilities.clock.wall();
    const ms = now - at;
    times.push({ step, ms });
    console.log(
      JSON.stringify({ message: "aula-cloud build step", repository, commit, step, ms, since: now - started }),
    );
    at = now;
  };
  return {
    async next(name) {
      close();
      step = name;
      await stepStarted(capabilities, id, name);
    },
    phases(phases) {
      inside = phases;
    },
    end() {
      close();
      return times.flatMap((time) => (time.step === "aula build" && inside != null ? inside : [time]));
    },
  };
}

/** Runs `cmd` in the Container with the build's environment and a deadline. */
function run(container: Container, cmd: readonly string[], cwd: string, timeoutMs: number): Promise<CommandResult> {
  return runCommand(container, cmd, { cwd, env: ENV, stderr: "combined", timeoutMs });
}

/** The last part of a command's output, for a log line. */
const brief = (output: string): string => (output.length <= 1000 ? output.trim() : output.slice(-1000).trim());

/** Runs `attempt`, and a second time when `again` says that its failure can be transient. */
function runTwice(
  { repository, commit }: BuildLog,
  step: string,
  attempt: () => Promise<CommandResult>,
  again: (result: CommandResult) => boolean,
): Promise<CommandResult> {
  return retryCommand(attempt, {
    attempts: 2,
    retry: again,
    onRetry: ({ code, output }, next) => {
      console.log(
        JSON.stringify({
          message: "aula-cloud build retry",
          repository,
          commit,
          step,
          next,
          code,
          output: brief(output),
        }),
      );
    },
  });
}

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

/** What publish did: the new version, or why it refused, with the ids that the agent needs. `moved`: the
 * draft has another head than the commit. */
export type Published =
  | { readonly version: Version; readonly videos: readonly string[] }
  | { readonly refused: string; readonly moved?: boolean | null | undefined };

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

/** The key of the hold of a Builder in its storage (hold.ts). */
const HOLD_KEY = "hold";
/** How often the alarm of a Builder checks the hold of its build. */
const HOLD_CHECK_MS = 60_000;

/** One Durable Object per build, named by its build id: it owns its build (build-owner.ts, ADR 39) and makes it
 * in its Container. The narration service also asks it whether its Container may ask for a sentence. */
export class Builder extends DurableObject<Env> {
  private readonly capabilities = create(this.env);
  private readonly lock: Lock = { tail: Promise.resolve() };
  /** The owner of the build of this Durable Object, with its hold of 2 or 60 minutes. The slot key of
   * the gate is the name of this Durable Object. */
  private readonly owner = buildOwner(this.capabilities, {
    name: this.ctx.id.name ?? "",
    results: {
      read: async (id) => await readResult(this.capabilities, id),
      write: async (id, result) => await writeResult(this.capabilities, id, result),
    },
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

  /** The build id names its Durable Object. */
  private doName(): string {
    const name = this.ctx.id.name;
    if (name == null || name === "") throw new Error("a build runs in the Durable Object of its build id");
    return name;
  }

  /** Makes the build `n` of a commit `accepted`, with a deadline of 2 minutes: the first build, from the
   * push or its push event, or the next one, from a Retry. Answers whether it made the build. */
  async accept(input: BuildInput, n: number, createdAt: string): Promise<boolean> {
    return await this.owner.accept(input, n, createdAt);
  }

  /** Runs the `accepted` build whose id is this object's name. A build in another state does nothing:
   * a push event that Artifacts sends twice, or late, runs no build. A build over
   * `buildsPerPersonPerHour` is `refused` and starts no Container. A build waits `queued` in the gate
   * for a free slot when `buildsAtOnce` builds run. */
  async run(): Promise<void> {
    await locked(this.lock, async () => {
      await this.owner.run(async (row) => {
        const steps = recordSteps(this.capabilities, row);
        const built = await settled(this.build(row, steps));
        // A thrown Container or install error ends the build as stopped, so list never leaves it running.
        const outcome: Outcome =
          built._tag === "Right"
            ? built.right
            : {
                state: "stopped",
                errors: `the build stopped:\n${built.left instanceof Error ? built.left.message : String(built.left)}`,
              };
        const result = { ...outcome, steps: steps.end() };
        console.log(
          JSON.stringify({
            message: "aula-cloud build ended",
            repository: row.repository,
            commit: row.commit,
            result: result.state,
            total: result.steps.reduce((sum, { ms }) => sum + ms, 0),
            steps: result.steps,
          }),
        );
        return result;
      });
    });
  }

  /** The build `row`: its site, its audio, passed. */
  private async build(row: BuildRecord, steps: Steps): Promise<Passed | Failure> {
    const site = await this.site(row, steps);
    if ("errors" in site) return site;
    await steps.next("narration");
    const narration = await this.narrate(site.metadata);
    if ("errors" in narration) return narration;
    return { state: "passed", site: site.id, videos: site.videos, ...narration, snapshot: site.metadata.snapshot };
  }

  /** The sentences that the Container can still ask for, with the number of times of each. */
  private sentences = new Map<string, number>();

  /** Whether the Container may ask for the speech of `text` in `voice` now (narration-worker.ts). */
  takeSentence(voice: string, text: string): boolean {
    return takeSentence(this.sentences, voice, text);
  }

  /** The audio of the site: `aula narrate` of the repository makes the cues that R2 does not have, in the
   * Container that made the site. */
  private async narrate({ videos, cues }: BuildBuilt): Promise<Narration | Failure> {
    const { language } = settings(this.env);
    if (language !== "en" && language !== "es" && language !== "pt-BR") return failure(`unknown language ${language}`);
    const offered = await voices(this.env);
    const picks = new Map<string, NarratorPick>();
    for (const { id, narrator, preNarrators } of videos) {
      const problem = invalidPick(id, { narrator, preNarrators }, offered);
      if (problem != null) return failure(problem);
      picks.set(id, { narrator, preNarrators });
    }
    const entries = new Map<string, MissingCue>();
    for (const { video, key } of cues) {
      const pick = picks.get(video);
      if (pick == null || key.language !== language.toLowerCase()) return failure(`invalid cue of ${video}`);
      for (const voice of pick.preNarrators) {
        const hash = await cueHash(voice, key);
        entries.set(hash, { hash, key, voice });
      }
    }
    const bucket = this.env.BUNDLES;
    const missing: MissingCue[] = [];
    for (const entry of entries.values()) if ((await bucket.head(cueKey(entry.hash))) == null) missing.push(entry);
    if (missing.length > 0) {
      const container = this.container();
      this.sentences = await sentencesOf(missing);
      // Only now, with the site in R2, the Container gets the address of the speech service.
      const narration = this.ctx.exports.Narration({ props: { build: this.doName() } });
      await container.interceptOutboundHttp(NARRATION_HOST, narration);
      const wrote = await runCommand(container, ["tee", MISSING_FILE], {
        timeoutMs: COMMAND_TIMEOUT_MS,
        stdin: new Response(JSON.stringify(missing)).body,
      });
      if (wrote.code !== 0) return failure(`cannot write ${MISSING_FILE}`);
      const made = await run(
        container,
        ["./node_modules/.bin/aula", "narrate", MISSING_FILE, CUES, "--narrator-url", `http://${NARRATION_HOST}`],
        SOURCE,
        BUILD_TIMEOUT_MS,
      );
      if (made.code !== 0) return failure(`aula narrate failed:\n${tail(made.output)}`);
      for (const { hash } of missing) {
        const data = await containerBytes(container, `${CUES}/${hash}`);
        if (data == null || data.length === 0) return failure(`missing narration cue ${hash}`);
        await bucket.put(cueKey(hash), data, ifAbsent());
      }
    }
    const narrators = Object.fromEntries(picks);
    return { narrators, preparedVoices: preparedVoices(narrators, offered) };
  }

  /** Starts the Container of the build, gets the commit of `row` and installs its packages. Gives why
   * it did not, or null. */
  private async install(row: BuildRecord, steps: Steps): Promise<Failure | null | undefined> {
    const { repository, commit } = row;
    await steps.next("Container start");
    const container = this.container();
    await using _revoke = await this.startContainer(repository);
    // The first command waits for the Container to run.
    const ready = await run(container, ["true"], "/", COMMAND_TIMEOUT_MS);
    if (ready.code !== 0) {
      return { state: "stopped", errors: `the Container did not start:\n${tail(ready.output)}` };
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
        ],
        SOURCE,
        GIT_TIMEOUT_MS,
      );
      if (fetch.code !== 0) return fetch;
      return await run(container, ["git", "checkout", "-q", "--detach", commit], SOURCE, COMMAND_TIMEOUT_MS);
    };
    const fetched = await runTwice(row, "git checkout", checkoutOnce, (result) => result.code !== 0);
    if (fetched.code !== 0) {
      return {
        state: "stopped",
        errors: `git checkout failed: the Container could not get ${commit} of ${repository}:\n${tail(fetched.output)}`,
      };
    }
    // npm ci is network-bound: a transient registry or hosted file error retries.
    return await this.command(row, steps, "npm ci", COMMAND_TIMEOUT_MS, (result) => result.code !== 0);
  }

  /** Runs the command `name` in the repository. Gives why it failed, or null. */
  private async command(
    row: BuildRecord,
    steps: Steps,
    name: keyof typeof COMMANDS,
    timeout: number,
    retry: (result: CommandResult) => boolean,
  ): Promise<Failure | null | undefined> {
    await steps.next(name);
    const ran = await runTwice(row, name, () => run(this.container(), COMMANDS[name], SOURCE, timeout), retry);
    return ran.code === 0 ? null : failure(`${name} failed:\n${tail(ran.output)}`);
  }

  /** The site of the commit of the build `row`, in a new Container. The Container runs on: the narration
   * uses it. */
  private async site(
    row: BuildRecord,
    steps: Steps,
  ): Promise<(StoredSite & { readonly metadata: BuildBuilt }) | Failure> {
    const { repository, commit } = row;
    const installed = await this.install(row, steps);
    if (installed != null) return installed;
    const container = this.container();
    const aulaVersion = await containerAulaVersion(container);
    if (aulaVersion == null) return failure(NO_CLI);
    const tooOld = tooOldAula(aulaVersion, AULA_VERSION);
    if (tooOld != null) return failure(tooOld);
    const config = parseJson((await containerCat(container, `${SOURCE}/aula.json`)).output);
    const { app, language: expected } = settings(this.env);
    if (config._tag !== "Right" || typeof Reflect.get(Object(config.right), "cloud") !== "string")
      return failure(`aula.json has no cloud: set "cloud": "${app.origin}"`);
    const language: unknown = Reflect.get(Object(config.right), "language");
    if (typeof language === "string" && language !== expected)
      return failure(`the repository is in ${language}: this install builds repositories in ${expected}`);
    const stopped = await this.command(
      row,
      steps,
      "aula build",
      BUILD_TIMEOUT_MS,
      (result) => result.code === TIMED_OUT,
    );
    if (stopped != null) return stopped;
    const metadataFile = await containerCat(container, METADATA_FILE);
    const parsed =
      metadataFile.code === 0
        ? parseMetadata(metadataFile.output, aulaVersion)
        : { refused: noMetadata(metadataFile.output) };
    if ("refused" in parsed) return failure(parsed.refused);
    const metadata = parsed.value;
    steps.phases(buildSteps(metadata));
    if (metadata.result === "failed") return failure(`aula build failed:\n${errorsText(metadata.errors)}`);
    const refuse = (check: string): Failure => failure(`the site of aula build is refused: ${check}`);
    if (metadata.aula !== aulaVersion) return refuse("invalid aula version");
    const thumbnails = await readVideoThumbnails(metadata.videos, (file) => containerBytes(container, file));
    if ("refused" in thumbnails) return refuse(thumbnails.refused);
    for (const { name, png } of thumbnails.files) {
      await this.capabilities.bindings.BUNDLES.put(thumbnailKey(repository, name), png, {
        httpMetadata: { contentType: "image/png" },
        ...ifAbsent(),
      });
    }
    await steps.next("hosted files");
    // Each CDN file of the site is in R2 with the SHA-256 of its row before the build passes: a
    // viewer never waits for aula's CDN.
    for (const file of metadata.cdn) {
      const got = await mirrorCdn(this.capabilities, file.key, file.sha256);
      if ("refused" in got) return failure(`hosted files failed:\n${got.refused.message}`);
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
    const site = { ...metadata, videos: thumbnails.videos };
    const stored = await storeSite(this.capabilities, tar.stdout, await siteId(row.id), site, player);
    // A refusal can stop reading the tar early: its Container then goes with the build.
    if (stored._tag === "Left") return refuse(stored.left.message);
    if ((await tar.exitCode) !== 0) throw new Error("the tar of the site failed in the Container");
    return { ...stored.right, metadata };
  }

  /** The Container of this Builder: the build has one, for all its work. */
  private container(): Container {
    const { container } = this.ctx;
    if (container == null)
      throw new Error(
        "the Builder has no Container: the Wrangler config must give it one (run npx aula-cloud wrangler)",
      );
    return container;
  }

  /** Starts the Container on a repository: no Internet, the repository's git at http://source/ (with a
   * read token that only the Worker holds), and reads of npm and of aula's hosted files. Dispose of
   * the result to revoke the token. */
  private async startContainer(repository: string): Promise<AsyncDisposable> {
    const container = this.container();
    await stopContainer(container);
    const repo = await openRepository(this.capabilities, repository);
    if (repo == null) throw new Error(`there is no repository ${repository}`);
    const token = await repo.createToken("read", 3600);
    const { remote } = await repo.info();
    const source = this.ctx.exports.Source({ props: { remote, password: password(token), repository } });
    await container.interceptOutboundHttp(SOURCE_HOST, source);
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
        "the Builder has no image base: the Wrangler config must give it one (run npx aula-cloud wrangler)",
      );
    // The alarm ended the build of this run (its deadline passed) and stopped its Container: start no
    // new one.
    if (this.owner.hold.ended()) throw new Error("the build passed its deadline");
    container.start({ image, enableInternet: false, instance: "standard-4", env: ENV });
    return {
      [Symbol.asyncDispose]: async () => {
        using _close = repo;
        await repo.revokeToken(token.id);
      },
    };
  }
}

const MAIN_MOVED = "main moved: merge main into the draft, then review the new diff";

/** One publish at a time in each repository. */
export class Publisher extends DurableObject<Env> {
  private readonly capabilities = create(this.env);
  private readonly lock: Lock = { tail: Promise.resolve() };

  /** Publishes the head commit of a draft whose build passed: one squash commit on main, and the
   * archive ref `refs/archive/<draft>/published-<version>` at the commit. The title of the version
   * is the name of the draft; `user` publishes it, and so accepts it. */
  async publish(
    repository: string,
    draft: string,
    commit: string,
    reviewedBase: string,
    user: string,
  ): Promise<Published> {
    return locked(this.lock, () => this.publishNow(repository, draft, commit, reviewedBase, user));
  }

  private async publishNow(
    repository: string,
    draft: string,
    commit: string,
    reviewedBase: string,
    user: string,
  ): Promise<Published> {
    if (draft === "main") return { refused: "main is the published history: publish a draft" };
    if ((await archivedRepository(this.capabilities, repository)) != null) {
      return { refused: `the repository ${repository} is archived` };
    }
    const builds = await buildsOf(this.capabilities, repository, commit);
    const draftBuild = currentOf(builds);
    if (draftBuild == null) {
      const newest = builds[0];
      if (newest == null || buildIsActive(newest)) {
        return { refused: `the build of ${commit} has not ended: call list, and publish when it has links` };
      }
      const stored = await readResult(this.capabilities, newest.id);
      const errors = stored != null && "errors" in stored ? stored.errors : (newest.error ?? "");
      if (newest.state === "refused") return { refused: `${commit} was refused its build: ${errors}` };
      if (newest.state === "stopped") {
        return {
          refused: `the build of ${commit} stopped: retry the build ${newest.id}, and publish when it has links`,
        };
      }
      return {
        refused: `${commit} failed its build: fix the errors that list gives, push, and publish the new commit`,
      };
    }
    const built = await readResult(this.capabilities, draftBuild.id);
    if (built?.state !== "passed") throw new Error(`the build ${draftBuild.id} passed, and R2 has no result of it`);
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
      return {
        refused: `the draft ${draft} is at ${head}, not ${commit}: review its newest commit, then publish it`,
        moved: true,
      };
    }
    const main = refs.find(({ ref }) => ref === MAIN)?.oid;
    const versions = await versionsAt(this.capabilities, repository, main);
    const history = await historyOf(repo, commit);
    const base = publishBase(versions, history);
    if ((main ?? "none") !== reviewedBase || (base?.commit ?? "none") !== reviewedBase) return { refused: MAIN_MOVED };
    const squashed = squashedOf(history, versions);
    if (squashed.length === 0) {
      return {
        refused: `the draft has nothing new to publish${base == null ? "" : `: version ${String(base.number)} has it`}`,
      };
    }
    const number = versions.length + 1;
    const message = versionMessage({
      title: await displayDraftName(this.capabilities, repository, draft),
      draft,
      source: commit,
      base: main,
      publishedBy: user,
      aula: built.snapshot.aula,
      squashed,
    });
    const at = Math.floor(this.capabilities.clock.wall() / 1000);
    const { app } = settings(this.capabilities.bindings);
    const read = await repo.readCommit(commit);
    if (read == null) throw new Error(`${repository} has no commit ${commit}`);
    const object = squashBytes({ tree: read.treeHash, main, user, app, seconds: at, message });
    const squash = await objectId("commit", object);
    const pack = await onePack("commit", object);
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
    if (refused.includes(MAIN)) return { refused: MAIN_MOVED };
    if (refused.length > 0) throw new Error(`Artifacts refused ${refused.join(", ")} of the publish of ${commit}`);
    // The build of the squash is a copy of the draft's: the same tree, no Container. Its result is in R2
    // before its row is there.
    const input: BuildInput = { repository, branch: "main", commit: squash, pushedBy: null };
    await writeResult(this.capabilities, buildIdOf(input, 1), { ...built, steps: [] });
    await insertPublished(this.capabilities, input, isoTime(this.capabilities.clock.wall()), built.site);
    const now = isoTime(at * 1000);
    await refMoved(this.capabilities, repository, MAIN, squash, now);
    await refMoved(this.capabilities, repository, archive, commit, now);
    const version = parseVersion({ hash: squash, message, date: now }, number);
    if ("refused" in version) throw new Error(version.refused);
    await versionsKept(this.capabilities, repository, squash, [version, ...versions]);
    return { version, videos: built.videos };
  }
}

/** The repository's git for the Container (http://source/<repository>.git): git's smart HTTP to
 * Artifacts with the read token of the build, for a fetch only. */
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
    return new Response(hosted.file.body);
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
    // The step waits for the run of the build: longer than its three deadlines (2 + 60 + 60
    // minutes). The deadlines end the build, not this step.
    await step.do("build", { retries: { limit: 0, delay: 0 }, timeout: "125 minutes" }, async () => {
      const input: BuildInput = { repository: push.repository, branch: push.branch, commit, pushedBy: pusher };
      const builder = this.capabilities.bindings.BUILDER.getByName(buildIdOf(input, 1));
      await builder.accept(input, 1, event.timestamp.toISOString());
      await builder.run();
      return null;
    });
    return null;
  }
}
