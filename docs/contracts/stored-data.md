# Contract: aula-cloud stored data

An aula-cloud install stores its data in Cloudflare D1, R2, KV and Artifacts. [ADR 42](../adr/42-cloud-forward-migrations.md) says which data a new release keeps. Before v1, an install can reset its data ([ADR 27](../adr/27-cloud-reset-before-v1.md)).

## Terms

| Term | Meaning | Example |
| --- | --- | --- |
| `<repository>` | The id of a repository (`docs/contracts/git.md`). | `finance` |
| `<commit>` | A commit id: 40 lowercase hexadecimal characters. | `3f2a…` |
| `<pipeline id>` | The id of a pipeline: `<repository>@<commit>/<kind>/<n>`. `<kind>` is a key of `PLANS`. `<n>` is 1 for the first pipeline of that commit, 2 for a retry, and so on. | `finance@3f2a…/build/1` |
| `<step>` | The name of a step: a key of `StepTypes`. | `narration` |
| `<site id>` | The id of the site that a pipeline made: the SHA-256 of `<pipeline id>`, in lowercase base32 (52 characters). | `k3j…` |
| `<npm id>` | The id of a player: `npm.id` of the metadata file (`docs/contracts/build-play.md`). | `5e9a…` |
| `<key>` | The key of a CDN file (`docs/contracts/cdn.md`). | `aula-ost/stems/major-125-pad-0-4c1e09ab.wav` |
| `<hash>` | The hash of a narration cue: 64 lowercase hexadecimal characters. | `0a7f…` |
| `<video>` | The id of a video. | `first-week` |
| `<thumbnail>` | The name of a thumbnail: `<video>-<8 hex digits>.png`. The digits are the first 8 of the SHA-256 of the PNG. | `first-week-3f9a1c2b.png` |
| `<packages>` | The packages of a commit: 64 lowercase hexadecimal characters. See [The packages](#the-packages). | `9c1d…` |
| `<draft>` | The name of a draft branch (`docs/contracts/git.md`). | `ana-intro-1219` |

## The places

| Binding | Service | What it keeps | Can it be emptied? |
| --- | --- | --- | --- |
| `DB` | D1 | The pipelines, the archived repositories, the names of the repositories and of the drafts, the preferences, and the starts of the hourly limits. | No. |
| `BUNDLES` | R2 | The results of the pipelines, the sites, the players, the copies of CDN files, the narration cues, and the packages of the repositories. | No. |
| `ARTIFACTS` | Artifacts | One git repository for each repository. | No. |
| `CACHE` | KV | A cache of the refs and versions of git. aula-cloud fills it again from `ARTIFACTS`. | Yes, at any time. |
| `OAUTH_KV` | KV | OAuth clients, grants and tokens, Git token associations and pending media grants. | Clearing it requires clients to sign in again, breaks active Git token associations and invalidates pending media grants. |

The library `@cloudflare/workers-oauth-provider` owns the format of the OAuth records. If you clear this store, every MCP client must sign in again. Git token associations last one hour. A browser can exchange a media grant once within 60 seconds. Keep both across a deploy until they expire. The OAuth library manages its own records.

### Work in progress

A Pipeline holds its deadline and alarm while a build is active. The BuildGate tracks occupied slots. After a deploy, the Worker must finish or stop interrupted work and release its slot.

## D1

The migration files in `packages/aula-cloud/migrations/` make these tables.

### `pipelines`

One row for each pipeline. The type of a row is `PipelineRecord` (see [The pipeline types](#the-pipeline-types)).

| Column | Type | Null | Meaning |
| --- | --- | --- | --- |
| `id` | `TEXT`, primary key | No | `<pipeline id>` |
| `kind` | `TEXT` | No | The kind of the pipeline: a key of `PLANS`. |
| `repository` | `TEXT` | No | `<repository>` |
| `branch` | `TEXT` | No | The branch of the commit: `main` or a draft. |
| `"commit"` | `TEXT` | No | `<commit>` |
| `n` | `INTEGER` | No | `<n>` of the pipeline id. |
| `state` | `TEXT` | No | A `PipelineState`. |
| `site` | `TEXT` | Yes | `<site id>` of a passed pipeline. It is the link of the commit. |
| `error` | `TEXT` | Yes | The first line of the error of a pipeline that did not pass. |
| `pushed_by` | `TEXT` | Yes | The email of the person who pushed, or of the person who retried. It is null for a publish. |
| `created_at` | `TEXT` | No | The time of the row, ISO 8601. For a push, it is the time of the push. |
| `queued_at` | `TEXT` | Yes | The time when the run of the pipeline took it, ISO 8601. |
| `ended_at` | `TEXT` | Yes | The time when the pipeline ended, ISO 8601. |
| `copied_from` | `TEXT` | Yes | `<pipeline id>` that a publish of the same tree copied. It is null when the pipeline ran. |

The number `n` is unique for each kind, repository and commit.

| Index | Columns | Unique |
| --- | --- | --- |
| `pipelines_input_n` | `kind`, `repository`, `"commit"`, `n` | Yes |
| `pipelines_repository_created_at` | `repository`, `created_at` | No |
| `pipelines_pushed_by_queued_at` | `pushed_by`, `queued_at` | No |
| `pipelines_site` | `site` | No |

### `pipeline_steps`

One row for each step of the plan of a pipeline. aula-cloud inserts the rows together with the row of the pipeline, in the order of the plan. The type of a row is `StepRecord`.

| Column | Type | Null | Meaning |
| --- | --- | --- | --- |
| `pipeline` | `TEXT` | No | `<pipeline id>` |
| `position` | `INTEGER` | No | The place of the step in the plan. The first step is 0. |
| `step` | `TEXT` | No | `<step>` |
| `state` | `TEXT` | No | A `StepState`. |
| `started_at` | `TEXT` | Yes | The time when the step started, ISO 8601. |
| `ended_at` | `TEXT` | Yes | The time when the step ended, ISO 8601. |
| `error` | `TEXT` | Yes | The first line of the error of a step that failed or stopped. |
| `copied_from` | `TEXT` | Yes | `<pipeline id>` whose step file this step reuses. It is null when this pipeline ran the step. |

The primary key is (`pipeline`, `step`). (`pipeline`, `position`) is unique. The index `pipeline_steps_running` lets only one step of a pipeline be `running`. A step starts only when each earlier step of its pipeline passed.

### `archived_repositories`

One row for each archived repository.

| Column | Type | Null | Meaning |
| --- | --- | --- | --- |
| `repository` | `TEXT`, primary key | No | `<repository>` |
| `archived_by` | `TEXT` | No | The email of the person who archived it. |
| `archived_at` | `TEXT` | No | The time, ISO 8601. |

### `repository_names`

The name of a repository that people read. A repository with no row has its id as its name. An archived repository keeps its row.

| Column | Type | Null | Meaning |
| --- | --- | --- | --- |
| `repository` | `TEXT`, primary key | No | `<repository>` |
| `name` | `TEXT` | No | The name of the repository. |

### `drafts`

The name of a draft that people read. A draft with no row has its branch as its name.

| Column | Type | Null | Meaning |
| --- | --- | --- | --- |
| `repository` | `TEXT` | No | `<repository>` |
| `branch` | `TEXT` | No | `<draft>` |
| `name` | `TEXT` | No | The name of the draft. |

The primary key is (`repository`, `branch`).

### `preferences`

| Column | Type | Null | Meaning |
| --- | --- | --- | --- |
| `"user"` | `TEXT`, primary key | No | The email of the person or the subject from the identity provider. |
| `code_mode` | `INTEGER` | No | `1`: the person turned on code mode in the web app. `0`: off. |

### `starts`

The starts of the hourly limits. aula-cloud deletes a row when it is older than one hour.

| Column | Type | Null | Meaning |
| --- | --- | --- | --- |
| `kind` | `TEXT` | No | `tool`: an MCP tool call. `token`: a call of the tool `remote`, which makes a git token. |
| `person` | `TEXT` | No | The email of the person. |
| `at` | `INTEGER` | No | The time, in milliseconds since 1970-01-01 UTC. |

Index `starts_kind_person_at` on (`kind`, `person`, `at`).

## R2

aula-cloud writes each key one time. It never changes or deletes a key.

| Key | What it is | Format |
| --- | --- | --- |
| `pipelines/<pipeline id>/steps/<step>.json` | The end of one step of one pipeline. | JSON, `StepFile` |
| `pipelines/<pipeline id>.json` | The end of a pipeline, written after its last step. | JSON, `PipelineFile` |
| `pipelines/<pipeline id>/site.snapshot.json` | The snapshot of the step `site`. A retry of a later step reads it. | JSON, `Snapshot` |
| `pipelines/<pipeline id>.snapshot.json` | The snapshot of a pipeline that passed. The diffs read it. | JSON, `Snapshot` of `aula-cloud-core/src/diff.ts` |
| `stills/<repository>/<thumbnail>` | The thumbnail of a video. Builds of one repository that make the same picture share the file. | PNG |
| `sites/<site id>.tar` | The user content of a site: each file of `dist/` but `aula-npm/` and `aula-cdn/`. | tar |
| `sites/<site id>.json` | The index of that tar. | JSON, `SiteRecord` |
| `npm/<npm id>.json` | The list of the files of a player. | JSON, `Player` |
| `npm/blobs/<sha256>` | One file of a player. | The bytes |
| `cdn/<key>` | A copy of a CDN file. | The bytes |
| `aula-cue/<hash>` | One finished narration cue for one voice. | Audio |
| `packages/<repository>/<packages>.tar` | Each `node_modules` folder that `npm ci` made. Only the builds of this repository read it. | tar, no compression |

- The first pipeline that makes a site gives its id. A retry of the step `narration`, or a publish of the same tree, reuses that site. Its step `site` then has `copiedFrom`.
- The host reads the newest passed pipeline of a site for its narrators. While another pipeline of the site runs or after it fails, the narrators of the older pipeline stay.
- Both players read the prepared voices of the step `narration` through `aula-host.json`. The saved names and descriptions stay when the install no longer offers a voice.

### The packages

`<packages>` is the SHA-256 of these inputs:

- The image of the Container.
- The path and the content of each `package.json`, `package-lock.json`, `npm-shrinkwrap.json` and `.npmrc` of the commit.

A build with the same packages unpacks the file and does not run `npm ci`. A file that the Worker cannot read or store does not stop the build: the log of the Worker has the error, and the build uses `npm ci`.

The file has the `node_modules` folder of each npm workspace. A repository has no file, and each build runs `npm ci`, in these conditions:

| Condition | Reason |
| --- | --- |
| A `package.json` of the repository has an install script (`preinstall`, `install`, `postinstall`, `prepublish`, `preprepare`, `prepare` or `postprepare`). | The script can read each file of the commit. |
| An `.npmrc` of the repository has `install-links`. | npm copies folders of the commit into `node_modules`. |
| `npm ci` changed a file that is not in a `node_modules` folder. | The tar does not have that file. |

## The pipeline types

Two declarations define the steps used by the storage types:

| Declaration | What it gives |
| --- | --- |
| `StepTypes` | Each step: the record that it reads (`input`) and the record that it writes when it passes (`result`). |
| `PLANS` | Each kind of pipeline, and its steps in order. Each step reads the result of the step before it. The first step reads the input of the pipeline. A plan whose steps do not chain is a type error. |

Each outcome uses `_tag`. A step file identifies its step with `step`. A pipeline file identifies its plan with `kind`.

### Add a step

To extend the storage types, add one entry to `StepTypes` and add its name to a plan. For example, the MP4 of each video:

```ts
interface StepTypes {
  readonly site: { readonly input: CommitInput; readonly result: SiteResult };
  readonly narration: { readonly input: SiteResult; readonly result: NarrationResult };
  /** New: reads the narrated site, writes the MP4 of each video. */
  readonly mp4: { readonly input: NarrationResult; readonly result: Mp4Result };
}

const PLANS = { build: ["site", "narration", "mp4"] };
```

The step rows, the step files, the pipeline file and the states then include the new step. No table, key or state changes. Implement the new step in the runner and handle its result during recovery and publishing.

### The steps of aula-cloud

```ts
/** The input of a pipeline: the commit that it builds. */
interface CommitInput {
  repository: string;
  branch: string;
  /** <commit> */
  commit: string;
}

/** The result of the step `site`: the site that `aula build` made, with no audio. */
interface SiteResult {
  /** <site id> */
  site: string;
  /** The ids of the videos of the site. */
  videos: string[];
  /** What the step `narration` reads from the metadata file: the aula version, the videos and the
   * cue keys (docs/contracts/build-play.md). */
  script: Pick<BuildBuilt, "aula" | "videos" | "cues">;
}

/** The result of the step `narration`: the narrators of each video, with their cues in R2. */
interface NarrationResult {
  /** The narrator pick of each video, by video id. */
  narrators: Record<string, NarratorPick>;
  /** The voices that have cues, with the name and the description of each. */
  preparedVoices: { id: string; name: string; description: string }[];
}

interface StepTypes {
  site: { input: CommitInput; result: SiteResult };
  narration: { input: SiteResult; result: NarrationResult };
}

/** Each kind of pipeline, and its steps in order. */
const PLANS = { build: ["site", "narration"] };
```

### The generic types

```ts
/** <step> */
type StepName = keyof StepTypes;
/** The record that the step N writes when it passes. */
type StepOutput<N extends StepName> = StepTypes[N]["result"];
/** The kind of a pipeline: a key of PLANS. */
type PipelineKind = keyof typeof PLANS;
/** The name of a step of the kind K. */
type StepOf<K extends PipelineKind> = (typeof PLANS)[K][number];

/** Why a pipeline or a step ended with no result. */
type Failure =
  /** The video or the repository is wrong. A new commit fixes it. */
  | { _tag: "failed"; error: string }
  /** The install stopped it, for example in a deploy or at a deadline. A retry runs it again. */
  | { _tag: "stopped"; error: string };

/** Why a pipeline did not start. Only a pipeline is refused, never a step. */
interface Refusal {
  /** Over buildsPerPersonPerHour. The error tells when the person can push again. */
  _tag: "refused";
  error: string;
}

/** The end of the step N: its result, or why it has none. */
type StepOutcome<N extends StepName> = { _tag: "passed"; result: StepOutput<N> } | Failure;

/** pipelines/<pipeline id>/steps/<step>.json: one variant for each step. */
type StepFile = {
  [N in StepName]: {
    step: N;
    outcome: StepOutcome<N>;
    /** How long the step ran, in milliseconds. Null for a step that the pipeline copied. */
    ms: number | null;
    /** <pipeline id> whose result this step reuses. Null when this pipeline ran the step. */
    copiedFrom: string | null;
  };
}[StepName];

/** pipelines/<pipeline id>.json: one variant for each kind. */
type PipelineFile = {
  [K in PipelineKind]: {
    kind: K;
    outcome:
      /** The result of each step of the plan, by step name. */
      | { _tag: "passed"; results: { [N in StepOf<K>]: StepOutput<N> } }
      /** step: the step that failed or stopped. Null when no step had started. */
      | (Failure & { step: StepOf<K> | null })
      | Refusal;
    /** Command timings for the app and MCP. A copy has no commands. */
    phases: { step: string; ms: number }[];
    /** The time of each step that ran, in the order of the plan. */
    times: { step: StepOf<K>; ms: number }[];
  };
}[PipelineKind];

/** The state column of `pipelines`. The ended states are the tags of PipelineFile["outcome"].
 * "accepted": the app wrote the row, and no run has it. "queued": its run waits for a slot of
 * buildsAtOnce. "running": it has a slot. */
type PipelineState = "accepted" | "queued" | "running" | "passed" | "failed" | "stopped" | "refused";

/** The state column of `pipeline_steps`. The ended states are the tags of StepOutcome.
 * "waiting": an earlier step did not pass yet. */
type StepState = "waiting" | "running" | "passed" | "failed" | "stopped";
```

### Other records

```ts
/** sites/<site id>.json */
interface SiteRecord {
  /** The contract of the build. */
  contract: number;
  /** The aula version of the build. */
  aula: string;
  /** `site` of the metadata file. */
  site: BuildSite;
  /** `videos` of the metadata file. `thumbnail` is the name <thumbnail>, not the path of the build. */
  videos: (BuildVideo & { thumbnail: string })[];
  /** <npm id> of the player of the site. */
  player: string;
  /** The path of the lite page in aula-npm/. */
  lite: string;
  /** Each path of the site, and where its bytes are in the tar. */
  files: Record<string, { offset: number; size: number; type: string }>;
}

/** npm/<npm id>.json: each path in aula-npm/, and its file in npm/blobs/. */
type Player = Record<string, { sha256: string; size: number; type: string }>;
```

`BuildBuilt`, `BuildSite`, `BuildVideo` and `NarratorPick` are in `docs/contracts/build-play.md`.

## Artifacts

Each repository is one git repository with the same name. Preserve the [refs and published commits](git.md). The Worker can rebuild the ref and version cache from this history.

## KV `CACHE`

This is a cache. aula-cloud can empty it at any time and fill it again from git.

| Key | Value | Metadata |
| --- | --- | --- |
| `ref:<repository>:<ref>` | Empty | The commit of the ref and the time of the push. |
| `filled:<repository>` | Empty | None. The key tells that the refs of the repository are in the cache. |
| `versions:<repository>:<commit of main>` | JSON: the list of `Version` (`docs/contracts/git.md`) | None. |
