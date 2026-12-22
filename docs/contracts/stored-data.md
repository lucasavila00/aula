# Contract: aula-cloud stored data

An aula-cloud install stores its data in Cloudflare D1, R2, KV and Artifacts. [ADR 42](../adr/42-cloud-forward-migrations.md) says which data a new release keeps. Before v1, an install can reset its data ([ADR 27](../adr/27-cloud-reset-before-v1.md)).

## Terms

| Term | Meaning | Example |
| --- | --- | --- |
| `<repository>` | The id of a repository (`docs/contracts/git.md`). | `finance` |
| `<commit>` | A commit id: 40 lowercase hexadecimal characters. | `3f2a…` |
| `<build id>` | The id of a build: `<repository>@<commit>/<n>`. `<n>` is 1 for the first build of that commit, 2 for a retry, and so on. | `finance@3f2a…/1` |
| `<site id>` | The id of the site that a build made: the SHA-256 of `<build id>`, in lowercase base32 (52 characters). | `k3j…` |
| `<aula version>` | The version of the aula CLI that made a site. It is the id of the player of the site. | `0.46.0` |
| `<path>` | The path of a player file in `aula-npm/`. | `assets/index-3f9a1c2b.js` |
| `<key>` | The key of a CDN file (`docs/contracts/cdn.md`). | `aula-ost/stems/major-125-pad-0-4c1e09ab.wav` |
| `<hash>` | The hash of a narration cue: 64 lowercase hexadecimal characters. | `0a7f…` |
| `<video>` | The id of a video. | `first-week` |
| `<thumbnail>` | The name of a thumbnail: `<video>-<8 hex digits>.png`. The digits are the first 8 of the SHA-256 of the PNG. | `first-week-3f9a1c2b.png` |
| `<draft>` | The name of a draft branch (`docs/contracts/git.md`). | `ana-intro-1219` |

## The places

| Binding | Service | What it keeps | Can it be emptied? |
| --- | --- | --- | --- |
| `DB` | D1 | The builds, the archived repositories, the names of the repositories and of the drafts, the preferences, and the starts of the hourly limits. | No. |
| `BUNDLES` | R2 | The results of the builds, the sites, the players, the copies of CDN files, and the narration cues. | No. |
| `ARTIFACTS` | Artifacts | One git repository for each repository. | No. |
| `CACHE` | KV | A cache of the refs and versions of git. aula-cloud fills it again from `ARTIFACTS`. | Yes, at any time. |
| `OAUTH_KV` | KV | OAuth clients, grants and tokens, Git token associations and pending media grants. | Clearing it requires clients to sign in again, breaks active Git token associations and invalidates pending media grants. |

The library `@cloudflare/workers-oauth-provider` owns the format of the OAuth records. If you clear this store, every MCP client must sign in again. Git token associations last one hour. A browser can exchange a media grant once within 60 seconds. Keep both across a deploy until they expire. The OAuth library manages its own records.

### Work in progress

A Builder holds its deadline and alarm while a build is active. The BuildGate tracks occupied slots. After a deploy, the Worker must finish or stop interrupted work and release its slot.

## D1

The migration files in `packages/aula-cloud/migrations/` make these tables.

### `builds`

One row for each build. A row that is not ended belongs to the Builder of the build ([ADR 39](../adr/39-cloud-build-states.md)).

| Column | Type | Null | Meaning |
| --- | --- | --- | --- |
| `id` | `TEXT`, primary key | No | `<build id>` |
| `repository` | `TEXT` | No | `<repository>` |
| `branch` | `TEXT` | No | The branch of the commit: `main` or a draft. |
| `"commit"` | `TEXT` | No | `<commit>` |
| `n` | `INTEGER` | No | `<n>` of the build id. |
| `state` | `TEXT` | No | A `BuildState` (see [The build types](#the-build-types)). |
| `step` | `TEXT` | Yes | What a running build does, for example `npm ci`, or did when it failed or stopped. |
| `site` | `TEXT` | Yes | `<site id>` of a passed build. It is the link of the commit. |
| `error` | `TEXT` | Yes | The first line of the error of a build that did not pass. |
| `pushed_by` | `TEXT` | Yes | The email of the person who pushed, or of the person who retried. It is null for a publish. |
| `created_at` | `TEXT` | No | The time of the row, ISO 8601. For a push, it is the time of the push. |
| `queued_at` | `TEXT` | Yes | The time when the run of the build took it, ISO 8601. |
| `ended_at` | `TEXT` | Yes | The time when the build ended, ISO 8601. |

The number `n` is unique for each repository and commit.

| Index | Columns | Unique |
| --- | --- | --- |
| `builds_commit_n` | `repository`, `"commit"`, `n` | Yes |
| `builds_repository_created_at` | `repository`, `created_at` | No |
| `builds_pushed_by_queued_at` | `pushed_by`, `queued_at` | No |
| `builds_site` | `site` | No |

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
| `builds/<build id>.json` | The end of a build, with the snapshot of a build that passed. The diffs read the snapshot. | JSON, `BuildResult` |
| `stills/<repository>/<thumbnail>` | The thumbnail of a video. Builds of one repository that make the same picture share the file. | PNG |
| `sites/<site id>.tar` | The user content of a site: each file of `dist/` but `aula-npm/` and `aula-cdn/`. | tar |
| `sites/<site id>.json` | The index of that tar. | JSON, `SiteRecord` |
| `npm/<aula version>/<path>` | One file of the player of an aula version, from npm. | The bytes |
| `npm/<aula version>.json` | The record of that player, written after all its files. If it exists, R2 has the complete player. | JSON, `Player` |
| `cdn/<key>` | A copy of a CDN file. | The bytes |
| `aula-cue/<hash>` | One finished narration cue for one voice. | Audio |

- Each build that makes a site gives it a new id. A publish of the same tree has the site of its draft.
- Both players read the prepared voices of the result through `aula-host.json`. The saved names and descriptions stay when the install no longer offers a voice.

## The build types

```ts
/** builds/<build id>.json: the end of a build, and the time of each step that ran. A publish has no
 * steps. */
type BuildResult = (
  | {
      state: "passed";
      /** <site id> */
      site: string;
      /** The ids of the videos of the site. */
      videos: string[];
      /** The narrator pick of each video, by video id. */
      narrators: Record<string, NarratorPick>;
      /** The voices that have cues, with the name and the description of each. */
      preparedVoices: { id: string; name: string; description: string }[];
      /** `snapshot` of the metadata file. */
      snapshot: Snapshot;
    }
  /** failed: the video or the repository is wrong. A new commit fixes it.
   * stopped: the install stopped the build, for example in a deploy or at a deadline. Retry it.
   * refused: over buildsPerPersonPerHour. The text tells when the person can push again. */
  | { state: "failed" | "stopped" | "refused"; errors: string }
) & { steps: { step: string; ms: number }[] };

/** The state column of `builds`. The ended states are the states of BuildResult.
 * "accepted": the app wrote the row, and no run has it. "queued": its run waits for a slot of
 * buildsAtOnce. "running": it has a slot. */
type BuildState = "accepted" | "queued" | "running" | "passed" | "failed" | "stopped" | "refused";
```

### Other records

```ts
/** sites/<site id>.json */
interface SiteRecord {
  /** The contract of the build. */
  contract: number;
  /** The <aula version> of the build, and so of its player. */
  aula: string;
  /** `site` of the metadata file. */
  site: BuildSite;
  /** `videos` of the metadata file. `thumbnail` is the name <thumbnail>, not the path of the build. */
  videos: (BuildVideo & { thumbnail: string })[];
  /** Each path of the site, and where its bytes are in the tar. */
  files: Record<string, { offset: number; size: number; type: string }>;
}

/** npm/<aula version>.json */
interface Player {
  /** The <path> of the page of the lite player. */
  lite: string;
}
```

`BuildSite`, `BuildVideo` and `NarratorPick` are in `docs/contracts/build-play.md`. `Snapshot` is in `aula-cloud-core/src/diff.ts`.

## Artifacts

Each repository is one git repository with the same name. Preserve the [refs and published commits](git.md). The Worker can rebuild the ref and version cache from this history.

## KV `CACHE`

This is a cache. aula-cloud can empty it at any time and fill it again from git.

| Key | Value | Metadata |
| --- | --- | --- |
| `ref:<repository>:<ref>` | Empty | The commit of the ref and the time of the push. |
| `filled:<repository>` | Empty | None. The key tells that the refs of the repository are in the cache. |
| `versions:<repository>:<commit of main>` | JSON: the list of `Version` (`docs/contracts/git.md`) | None. |
