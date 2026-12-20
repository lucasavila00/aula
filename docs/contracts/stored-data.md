# Contract: aula-cloud stored data

An aula-cloud install stores its data in Cloudflare D1, R2, KV and Artifacts. A new version of aula-cloud reads the data that an older version stored. This document gives each place and the shape of each record.

## Terms

| Term | Meaning | Example |
| --- | --- | --- |
| `<repository>` | The name of a repository (`docs/contracts/git.md`). | `finance` |
| `<commit>` | A commit id: 40 lowercase hexadecimal characters. | `3f2a…` |
| `<job id>` | The id of a job: `<repository>@<commit>/<kind>/<n>`. `<kind>` is `build`. `<n>` is 1 for the first job of that commit, 2 for a retry, and so on. | `finance@3f2a…/build/1` |
| `<site id>` | The id of the site that a job made: the SHA-256 of `<job id>`, in lowercase base32 (52 characters). | `k3j…` |
| `<npm id>` | The id of a player: `npm.id` of the metadata file (`docs/contracts/build-play.md`). | `5e9a…` |
| `<key>` | The key of a CDN file (`docs/contracts/cdn.md`). | `aula-ost/stems/4c1e…/pad-0.wav` |
| `<hash>` | The hash of a narration cue: 64 lowercase hexadecimal characters. | `0a7f…` |
| `<video>` | The id of a video. | `first-week` |
| `<draft>` | The name of a draft branch (`docs/contracts/git.md`). | `ana-intro-1219` |

## The places

| Binding | Service | What it keeps | Can it be emptied? |
| --- | --- | --- | --- |
| `DB` | D1 | The jobs, the archived repositories, the names of the drafts, the preferences, and the starts of the hourly limits. | No. |
| `BUNDLES` | R2 | The results of the jobs, the sites, the players, the copies of CDN files, and the narration cues. | No. |
| `ARTIFACTS` | Artifacts | One git repository for each repository. | No. |
| `CACHE` | KV | A cache of the refs and versions of git. aula-cloud fills it again from `ARTIFACTS`. | Yes, at any time. |
| `OAUTH_KV` | KV | The clients, grants and tokens of the OAuth server of the MCP clients. The library `@cloudflare/workers-oauth-provider` owns the shape. | Yes. Every MCP client must then sign in again. |

## D1

### `jobs`

One row for each job.

| Column | Type | Null | Meaning |
| --- | --- | --- | --- |
| `id` | `TEXT`, primary key | No | `<job id>` |
| `kind` | `TEXT` | No | `build` |
| `repository` | `TEXT` | No | `<repository>` |
| `branch` | `TEXT` | No | The branch of the commit: `main` or a draft. |
| `"commit"` | `TEXT` | No | `<commit>` |
| `video` | `TEXT` | Yes | The video of a job of one video. Null for a build. |
| `n` | `INTEGER` | No | `<n>` of the job id. |
| `state` | `TEXT` | No | One of `accepted`, `queued`, `running`, `passed`, `failed`, `refused`, `stopped`. |
| `step` | `TEXT` | Yes | The step of a running job. |
| `site` | `TEXT` | Yes | `<site id>` of a passed job. |
| `error` | `TEXT` | Yes | The first error line of a job that did not pass. |
| `pushed_by` | `TEXT` | Yes | The email of the person who pushed. Null when no push started the job (a publish). |
| `created_at` | `TEXT` | No | The time of the row, ISO 8601. For a push, the push time. |
| `queued_at` | `TEXT` | Yes | The time when the job got its run, ISO 8601. |
| `ended_at` | `TEXT` | Yes | The time when the job ended, ISO 8601. |

| Index | Columns | Unique |
| --- | --- | --- |
| `jobs_input_n` | `kind`, `repository`, `"commit"`, `COALESCE(video, '')`, `n` | Yes |
| `jobs_repository_created_at` | `repository`, `created_at` | No |
| `jobs_pushed_by_queued_at` | `pushed_by`, `queued_at` | No |
| `jobs_site` | `site` | No |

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
| `"user"` | `TEXT`, primary key | No | The email of the person. |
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
| `jobs/<job id>.json` | The result of a job. | JSON, `JobResult` |
| `jobs/<job id>.snapshot.json` | The snapshot of a job that passed. | JSON, `Snapshot` of `aula-cloud-core/src/diff.ts` |
| `jobs/<job id>/<video>/thumbnail.png` | The thumbnail of a video. | PNG |
| `sites/<site id>.tar` | The user content of a site: each file of `dist/` but `aula-npm/` and `aula-cdn/`. | tar |
| `sites/<site id>.json` | The index of that tar. | JSON, `SiteRecord` |
| `npm/<npm id>.json` | The list of the files of a player. | JSON, `Player` |
| `npm/blobs/<sha256>` | One file of a player. | The bytes |
| `cdn/<key>` | A copy of a CDN file. | The bytes |
| `cues/<hash>` | One finished narration cue. | Audio |

```ts
/** jobs/<job id>.json: a passed job, or a job that did not pass. */
type JobResult = (
  | {
      /** <site id> */
      site: string;
      /** The ids of the videos of the site. */
      videos: string[];
    }
  | {
      /** The error text. */
      errors: string;
      /** "failed": the video or the repository is wrong. "refused": over the hourly limit.
       * "stopped": the install stopped the job. */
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
  /** `narration` of the metadata file. */
  narration: BuildNarration;
  /** Each path of the site, and where its bytes are in the tar. */
  files: Record<string, { offset: number; size: number; type: string }>;
}

/** npm/<npm id>.json: each path in aula-npm/, and its file in npm/blobs/. */
type Player = Record<string, { sha256: string; size: number; type: string }>;
```

`BuildSite`, `BuildVideo` and `BuildNarration` are in `docs/contracts/build-play.md`.

## Artifacts

Each repository is one git repository with the same name. Its refs are in `docs/contracts/git.md`.

## KV `CACHE`

This is a cache. aula-cloud can empty it at any time and fill it again from git.

| Key | Value | Metadata |
| --- | --- | --- |
| `ref:<repository>:<ref>` | Empty | The commit of the ref and the time of the push. |
| `filled:<repository>` | Empty | None. The key tells that the refs of the repository are in the cache. |
| `versions:<repository>:<commit of main>` | JSON: the list of `Version` (`docs/contracts/git.md`) | None. |
