# Contract: aula-cloud stored data

An aula-cloud install stores its data in Cloudflare D1, R2, KV and Artifacts. From v1, each new release must read or migrate the durable records of earlier releases. Before v1, an install can reset its data under [ADR 27](../adr/27-cloud-reset-before-v1.md).

## Terms

| Term | Meaning | Example |
| --- | --- | --- |
| `<repository>` | The name of a repository (`docs/contracts/git.md`). | `finance` |
| `<commit>` | A commit id: 40 lowercase hexadecimal characters. | `3f2a…` |
| `<pipeline id>` | The id of a pipeline: `<repository>@<commit>/<kind>/<n>`. `<kind>` is `build`. `<n>` is 1 for the first pipeline of that commit, 2 for a retry, and so on. | `finance@3f2a…/build/1` |
| `<site id>` | The id of the site that a pipeline made: the SHA-256 of `<pipeline id>`, in lowercase base32 (52 characters). | `k3j…` |
| `<npm id>` | The id of a player: `npm.id` of the metadata file (`docs/contracts/build-play.md`). | `5e9a…` |
| `<key>` | The key of a CDN file (`docs/contracts/cdn.md`). | `aula-ost/stems/4c1e…/pad-0.wav` |
| `<hash>` | The hash of a narration cue: 64 lowercase hexadecimal characters. | `0a7f…` |
| `<video>` | The id of a video. | `first-week` |
| `<draft>` | The name of a draft branch (`docs/contracts/git.md`). | `ana-intro-1219` |

## The places

| Binding | Service | What it keeps | Can it be emptied? |
| --- | --- | --- | --- |
| `DB` | D1 | The pipelines, the archived repositories, the names of the drafts, the preferences, and the starts of the hourly limits. | No. |
| `BUNDLES` | R2 | The results of the pipelines, the sites, the players, the copies of CDN files, and the narration cues. | No. |
| `ARTIFACTS` | Artifacts | One git repository for each repository. | No. |
| `CACHE` | KV | A cache of the refs and versions of git. aula-cloud fills it again from `ARTIFACTS`. | Yes, at any time. |
| `OAUTH_KV` | KV | OAuth clients, grants and tokens, Git token associations and pending media grants. | Clearing it requires clients to sign in again, breaks active Git token associations and invalidates pending media grants. |

The library `@cloudflare/workers-oauth-provider` owns the format of the OAuth records. If you clear this store, every MCP client must sign in again. Git token associations last one hour. A browser can exchange a media grant once within 60 seconds. Keep both across a deploy until they expire. The OAuth library manages its own records.

### Work in progress

A Pipeline holds its deadline and alarm while a build is active. The BuildGate tracks occupied slots. After a deploy, the Worker must finish or stop interrupted work and release its slot. See [ADR 39](../adr/39-cloud-pipeline-states.md).

## D1

### `pipelines`

One row for each pipeline.

| Column | Type | Null | Meaning |
| --- | --- | --- | --- |
| `id` | `TEXT`, primary key | No | `<pipeline id>` |
| `kind` | `TEXT` | No | `build` |
| `repository` | `TEXT` | No | `<repository>` |
| `branch` | `TEXT` | No | The branch of the commit: `main` or a draft. |
| `"commit"` | `TEXT` | No | `<commit>` |
| `video` | `TEXT` | Yes | The video of a pipeline of one video. Null for a build. |
| `n` | `INTEGER` | No | `<n>` of the pipeline id. |
| `state` | `TEXT` | No | One of `accepted`, `queued`, `running`, `passed`, `failed`, `refused`, `stopped`. |
| `step` | `TEXT` | Yes | The current step or the step where a pipeline failed or stopped. |
| `site` | `TEXT` | Yes | `<site id>` of a passed pipeline. |
| `error` | `TEXT` | Yes | The first error line of a pipeline that did not pass. |
| `pushed_by` | `TEXT` | Yes | The email of the person who pushed, or the identity of the person who retried. A publish can leave it null. |
| `created_at` | `TEXT` | No | The time of the row, ISO 8601. For a push, the push time. |
| `queued_at` | `TEXT` | Yes | The time when the pipeline got its run, ISO 8601. |
| `ended_at` | `TEXT` | Yes | The time when the pipeline ended, ISO 8601. |
| `copied_from` | `TEXT` | Yes | Source of a copied publish. |

The attempt number `n` is unique for each combination of kind, repository, commit and video. A missing video and the empty string identify the same input.

| Index | Columns | Unique |
| --- | --- | --- |
| `pipelines_input_n` | `kind`, `repository`, `"commit"`, `COALESCE(video, '')`, `n` | Yes |
| `pipelines_repository_created_at` | `repository`, `created_at` | No |
| `pipelines_pushed_by_queued_at` | `pushed_by`, `queued_at` | No |
| `pipelines_site` | `site` | No |

### `pipeline_steps`

One row per step, keyed by `pipeline` and `name`. The unique `position` in a pipeline orders site before narration. Each row has an `input` (commit or site result), `state` (waiting, running, passed, failed or stopped), `started_at`, `ended_at`, `error`, `result` (R2 result id) and `copied_from` (source pipeline id). A partial unique index allows one running step per pipeline.

### `archived_repositories`

One row for each archived repository.

| Column | Type | Null | Meaning |
| --- | --- | --- | --- |
| `repository` | `TEXT`, primary key | No | `<repository>` |
| `archived_by` | `TEXT` | No | The email of the person who archived it. |
| `archived_at` | `TEXT` | No | The time, ISO 8601. |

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

The pipeline that first creates a site determines its ID. A narration retry or a publish of the same tree can reuse that site from a different pipeline.

- The site result contains the `script` with the aula version, videos and cue keys. The site [snapshot](../../packages/aula-cloud-core/src/diff.ts) lets a retry reuse the site after narration fails.
- Optional `picks.json` entries override the theme for individual videos. The passed narration result records the effective [NarratorPick](../../packages/aula-cloud-core/src/parsers.ts) for each video. The host reads the latest passed result for the site while another attempt is pending or has failed.
- Both players read the prepared voices from the passed result through `aula-host.json`. The host uses the saved names and descriptions even if the install no longer offers those voices.
- The passed pipeline has its own snapshot for comparisons and publishing. A copied publish keeps the site, the narrator choices and a copy of the snapshot.

aula-cloud writes each key one time. It never changes or deletes a key.

| Key | What it is | Format |
| --- | --- | --- |
| `pipelines/<pipeline id>/picks.json` | Optional narrator choices by video. | JSON, `Record<string, NarratorPick>` |
| `pipelines/<pipeline id>/<step>.json` | Immutable result of site or narration. | JSON, `PipelineResult` |
| `pipelines/<pipeline id>/site.snapshot.json` | Snapshot for reuse on retry. | JSON |
| `pipelines/<pipeline id>.json` | The result of a pipeline. | JSON, `PipelineResult` |
| `pipelines/<pipeline id>.snapshot.json` | The snapshot of a pipeline that passed. | JSON, `Snapshot` of `aula-cloud-core/src/diff.ts` |
| `pipelines/<pipeline id>/<video>/thumbnail.png` | The thumbnail of a video. | PNG |
| `sites/<site id>.tar` | The user content of a site: each file of `dist/` but `aula-npm/` and `aula-cdn/`. | tar |
| `sites/<site id>.json` | The index of that tar. | JSON, `SiteRecord` |
| `npm/<npm id>.json` | The list of the files of a player. | JSON, `Player` |
| `npm/blobs/<sha256>` | One file of a player. | The bytes |
| `cdn/<key>` | A copy of a CDN file. | The bytes |
| `aula-cue/<hash>` | One finished narration cue for one voice. | Audio |

```ts
/** pipelines/<pipeline id>.json: a passed pipeline, or a pipeline that did not pass. */
type PipelineResult = (
  | ({
      /** <site id> */
      site: string;
      /** The ids of the videos of the site. */
      videos: string[];
      /** When aula.json sets cloud, only a cloud voice can start the video. */
      initialVoice: "cloud" | "any";
    } & (
      | { stage: "site"; script: Pick<BuildBuilt, "aula" | "videos" | "cues"> }
      | {
          stage: "narration";
          narrators: Record<string, NarratorPick>;
          /** Saved on successful narration and copied on publish. */
          preparedVoices: { id: string; name: string; description: string }[];
        }
    ))
  | {
      /** The error text. */
      errors: string;
      /** "failed": the video or the repository is wrong. "refused": over the hourly limit.
       * "stopped": the install stopped the pipeline. */
      state: "failed" | "refused" | "stopped";
    }
) & {
  /** The time of each step, in milliseconds. */
  steps?: { step: string; ms: number }[] | null;
};

/** sites/<site id>.json */
interface SiteRecord {
  /** The contract of the build. */
  contract: number;
  /** The aula version of the build. */
  aula: string;
  /** `site` of the metadata file. */
  site: BuildSite;
  /** `videos` of the metadata file. */
  videos: BuildVideo[];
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

`BuildSite` and `BuildVideo` are in `docs/contracts/build-play.md`.

## Artifacts

Each repository is one git repository with the same name. Preserve the [refs and published commits](git.md). The Worker can rebuild the ref and version cache from this history.

## KV `CACHE`

This is a cache. aula-cloud can empty it at any time and fill it again from git.

| Key | Value | Metadata |
| --- | --- | --- |
| `ref:<repository>:<ref>` | Empty | The commit of the ref and the time of the push. |
| `filled:<repository>` | Empty | None. The key tells that the refs of the repository are in the cache. |
| `versions:<repository>:<commit of main>` | JSON: the list of `Version` (`docs/contracts/git.md`) | None. |
