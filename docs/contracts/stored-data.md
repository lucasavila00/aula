# Contract: aula-cloud stored data

An aula-cloud install stores its data in two volumes: `data` and `builds`. Before aula v1, a new release can need a reset of the two ([ADR 27](../adr/27-cloud-reset-before-v1.md)).

## Terms

| Term | Meaning | Example |
| --- | --- | --- |
| `<project>` | The id of a project. A UUID. It never changes. No URL and no text for a person or an agent has it. | `6f1c2a0e-…` |
| `<address>` | An address of a project ([Addresses](public-urls.md#addresses)). | `finance` |
| `<commit>` | A commit id: 40 lowercase hexadecimal characters. | `3f2a…` |
| `<build id>` | The id of a build: `<project>@<commit>/<n>`. `<n>` is 1 for the first build of that commit, 2 for a retry, and so on. People and agents see `<main address>@<commit>/<n>`. | `6f1c2a0e-…@3f2a…/1` |
| `<site id>` | The id of the site that a build made: the SHA-256 of `<build id>`, in lowercase base32 (52 characters). | `k3j…` |
| `<aula version>` | The version of the aula CLI that made a site. It is the id of the player of the site. | `0.46.0` |
| `<path>` | The path of a player file in `aula-npm/`. | `assets/index-3f9a1c2b.js` |
| `<key>` | The key of a CDN file (`docs/contracts/cdn.md`). | `aula-ost/stems/major-125-pad-0-4c1e09ab.wav` |
| `<hash>` | The name of the speech of one sentence: 64 lowercase hexadecimal characters. | `0a7f…` |
| `<video>` | The id of a video. | `first-week` |
| `<thumbnail>` | The name of a thumbnail: `<video>-<8 hex digits>.png`. The digits are the first 8 of the SHA-256 of the PNG. | `first-week-3f9a1c2b.png` |
| `<draft>` | The name of a draft branch (`docs/contracts/git.md`). | `ana-intro-1219` |

## The places

| Volume | Path | What it keeps | Can it be emptied? |
| --- | --- | --- | --- |
| `data` | `aula-cloud.sqlite` | The database. | No. |
| `data` | `repositories/<project>.git` | The git repository of each project, with the [refs and published commits](git.md). | No. |
| `builds` | `files/<key>` | [The files](#the-files): the results of the builds, the sites, the players, the copies of CDN files, and the speech. | A new build makes them again. Until then, no video plays. |
| `builds` | `programs/aula-<aula version>` | The aula program of each version that a repository pins. | Yes. A build gets it again. |
| `builds` | `tmp/` | The files that are being written, and the work folder of each build. | When the server is stopped. |

## The database

The database is SQLite. The file `crates/aula-cloud-server/migrations/0001_tables.sql` makes its tables ([the rule for a change](../adr/46-cloud-server.md#the-migrations)).

### `projects`

One row for each project. The list of the projects comes from this table.

| Column | Type | Null | Meaning |
| --- | --- | --- | --- |
| `id` | `TEXT`, primary key | No | `<project>` |
| `name` | `TEXT` | No | The name that people read. |
| `archived_by` | `TEXT` | Yes | The email of the person who archived the project, or the subject from the identity provider. It is null when the project is not archived. |
| `archived_at` | `TEXT` | Yes | The time of the archive, ISO 8601. It is null when the project is not archived. |

### `project_addresses`

One row for each address of a project. A row is never deleted.

| Column | Type | Null | Meaning |
| --- | --- | --- | --- |
| `address` | `TEXT`, primary key | No | `<address>`. The primary key gives an address to one project only. |
| `project` | `TEXT`, foreign key of `projects` | No | `<project>` |
| `main` | `INTEGER` | No | `1`: the main address of the project. `0`: another address. |

The unique index `project_addresses_main` has `project` where `main` is 1: a project has one main address.

### `activity`

One row for each action of a person or an agent in a project: a push, a publish, a rename and so on. The page **Activity** lists the rows, newest first. It shows the same action many times in a row on one day as one row.

| Column | Type | Null | Meaning |
| --- | --- | --- | --- |
| `id` | `INTEGER`, primary key | No | The order of the actions. A higher id is a newer action. |
| `at` | `TEXT` | No | The time of the action, ISO 8601. |
| `person` | `TEXT` | No | The email of the person, or the subject from the identity provider. |
| `platform` | `TEXT` | No | `web`: the person did it on a page. `mcp`: their agent did it with a tool. A push is `mcp`: its token comes from the tool `remote`. |
| `action` | `TEXT` | No | The JSON of an `Action` (`crates/aula-cloud-server/src/activity.rs`), with the names of the time of the action. |

For example:

```json
{ "kind": "projectRenamed", "project": "6f1c2a0e-…", "was": "Finance", "became": "Finance course" }
```

A kind and its fields never change and are never removed, because rows have them: an action that needs other data gets a new kind, such as `projectRenamedV2`.

### `builds`

One row for each build. The rows are the queue of the builds ([ADR 39](../adr/39-cloud-build-states.md)).

| Column | Type | Null | Meaning |
| --- | --- | --- | --- |
| `id` | `TEXT`, primary key | No | `<build id>` |
| `project` | `TEXT` | No | `<project>` |
| `branch` | `TEXT` | No | The branch of the commit: `main` or a draft. |
| `"commit"` | `TEXT` | No | `<commit>` |
| `n` | `INTEGER` | No | `<n>` of the build id. |
| `state` | `TEXT` | No | A `BuildState` (see [The build types](#the-build-types)). |
| `step` | `TEXT` | Yes | What a running build does, for example `npm ci`, or did when it failed or stopped. |
| `site` | `TEXT` | Yes | `<site id>` of a passed build. It is the link of the commit. |
| `error` | `TEXT` | Yes | The first line of the error of a build that did not pass. |
| `warnings` | `INTEGER` | No | The number of the warnings of the check. The result file has their texts. |
| `pushed_by` | `TEXT` | Yes | The email of the person who pushed or retried, or the subject from the identity provider. It is null for a publish. |
| `created_at` | `TEXT` | No | The time of the row, ISO 8601. For a push, it is the time of the push. |
| `queued_at` | `TEXT` | Yes | The time when the run of the build took it, ISO 8601. |
| `ended_at` | `TEXT` | Yes | The time when the build ended, ISO 8601. |

The number `n` is unique for each project and commit.

| Index | Columns | Unique |
| --- | --- | --- |
| `builds_commit_n` | `project`, `"commit"`, `n` | Yes |
| `builds_project_created_at` | `project`, `created_at` | No |
| `builds_pushed_by_queued_at` | `pushed_by`, `queued_at` | No |
| `builds_site` | `site` | No |

### `drafts`

The name of a draft that people read. A draft with no row has its branch as its name.

| Column | Type | Null | Meaning |
| --- | --- | --- | --- |
| `project` | `TEXT` | No | `<project>` |
| `branch` | `TEXT` | No | `<draft>` |
| `name` | `TEXT` | No | The name of the draft. |

The primary key is (`project`, `branch`).

### `comments`

One row for each comment on a video. A row is never deleted.

| Column | Type | Null | Meaning |
| --- | --- | --- | --- |
| `id` | `TEXT`, primary key | No | A UUID. It never changes. The pages show its first 8 characters: `#3f2a91c4`. |
| `project` | `TEXT`, foreign key of `projects` | No | `<project>` |
| `video` | `TEXT` | No | `<video>` |
| `chapter` | `TEXT` | No | The id of the chapter. |
| `number` | `INTEGER` | No | The number of the sentence in its chapter. The first is 1. |
| `sentence` | `TEXT` | No | The sentence that the narrator said: one paragraph of the snapshot. |
| `"commit"` | `TEXT` | No | The `<commit>` that the person watched: a published version. |
| `text` | `TEXT` | No | What the person wrote. |
| `created_by` | `TEXT` | No | The email of the person, or the subject from the identity provider. |
| `platform` | `TEXT` | No | `web`: the person wrote it on a page. `mcp`: their agent wrote it with a tool. |
| `created_at` | `TEXT` | No | The time of the comment, ISO 8601. |
| `closed_by` | `TEXT` | Yes | The person who closed it. It is null when a publish closed it. |
| `closed_text` | `TEXT` | Yes | Why the person closed it: their answer to the comment. It is null when a publish closed it, because the draft is then the answer. |
| `closed_in` | `TEXT` | Yes | The commit of `main` of the version that closed it. It is null when a person closed it. |
| `closed_at` | `TEXT` | Yes | The time of the close, ISO 8601. It is null while the comment is open. |
| `archived_at` | `TEXT` | Yes | The time when an agent took back the comment that it wrote ([ADR 55](../adr/55-an-agent-can-undo-only-its-own-action.md)), ISO 8601. No page and no tool then shows the comment. It is null for each other comment. |

Index `comments_open` on `project`, for the rows where `closed_at` and `archived_at` are null.

The database does not have the place where a comment shows. aula-cloud finds it each time, in the snapshot of the version that it shows:

1. It looks for a paragraph with the same text in the chapter `chapter`, then in the other chapters of the video.
2. If more than one paragraph has the text, it takes the one with the closest number. If two are as close, it takes the first.
3. If no paragraph has the text, the comment stays open. It is first in the list below the video, with its old sentence, and the video gets a warning on the page of the project.

### `fixes`

One row for each comment in the list of a draft. Only the MCP tool `fixes` changes the list. The publish of the draft closes the open comments of its list, in the transaction that writes the build of `main`. Two drafts can have the same comment.

| Column | Type | Null | Meaning |
| --- | --- | --- | --- |
| `project` | `TEXT` | No | `<project>` |
| `branch` | `TEXT` | No | `<draft>` |
| `comment` | `TEXT`, foreign key of `comments` | No | The id of the comment. |

The primary key is (`project`, `branch`, `comment`).

### `draft_threads`

One row for each thread of a draft: what a person wrote about the draft, and the answers. A draft with an open thread cannot be published. A row is never deleted.

| Column | Type | Null | Meaning |
| --- | --- | --- | --- |
| `id` | `TEXT`, primary key | No | A UUID. It never changes. The pages show its first 8 characters: `#3f2a91c4`. |
| `project` | `TEXT`, foreign key of `projects` | No | `<project>` |
| `branch` | `TEXT` | No | `<draft>` |
| `open` | `INTEGER` | No | `1`: the thread is open. `0`: it is closed. It is what the last message of the thread with a `did` says. |
| `archived_at` | `TEXT` | Yes | The time when an agent took back the thread that it wrote ([ADR 55](../adr/55-an-agent-can-undo-only-its-own-action.md)), ISO 8601. The thread then stops no publish and takes no message. It is null for each other thread. |

Index `draft_threads_draft` on `project`, `branch`.

### `draft_messages`

One row for each message of a thread. The first message of a thread starts it. A row never changes and is never deleted: the messages are the history of the thread.

| Column | Type | Null | Meaning |
| --- | --- | --- | --- |
| `id` | `INTEGER`, primary key | No | The order of the messages. A higher id is a newer message. |
| `thread` | `TEXT`, foreign key of `draft_threads` | No | The id of the thread. |
| `person` | `TEXT` | No | The email of the person, or the subject from the identity provider. |
| `platform` | `TEXT` | No | `web`: the person wrote it on a page. `mcp`: their agent wrote it with a tool. |
| `at` | `TEXT` | No | The time of the message, ISO 8601. |
| `text` | `TEXT` | No | The text. It is not empty. |
| `"commit"` | `TEXT` | No | The `<commit>` that was the newest one of the draft at that time. |
| `did` | `TEXT` | Yes | `open`: the message started the thread, or opened it again. `close`: it closed the thread. It is null for an answer. |

Index `draft_messages_thread` on `thread`.

A message is written only while the draft is open. A new thread and a publish at the same time cannot both succeed.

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
| `person` | `TEXT` | No | The email of the person, or the subject from the identity provider. |
| `at` | `INTEGER` | No | The time, in milliseconds since 1970-01-01 UTC. |

Index `starts_kind_person_at` on (`kind`, `person`, `at`).

### `sign_ins`

One row for each browser and each MCP client that is signed in. [ADR 28](../adr/28-cloud-own-oauth-for-mcp.md#a-sign-in-and-its-keys) says when a row ends.

| Column | Type | Null | Meaning |
| --- | --- | --- | --- |
| `id` | `INTEGER`, primary key | No | The id of the sign-in. It is never used again. |
| `subject` | `TEXT` | No | The subject from the identity provider. |
| `"user"` | `TEXT` | No | The email of the person, or the subject from the identity provider. |
| `email` | `TEXT` | Yes | The email of the person. |
| `name` | `TEXT` | No | The name of the person. With no name, the value of `"user"`. |
| `upstream` | `BLOB` | No | The refresh token of the identity provider, encrypted with a key of the client secret. |
| `confirmed_at` | `INTEGER` | No | The last time that the provider said that the person has access, in seconds since 1970-01-01 UTC. |
| `cookie` | `TEXT`, unique | Yes | The SHA-256 of the cookie of the browser, in hexadecimal. `NULL` for an MCP client. |

### The tokens

These tables have only the SHA-256 of each secret, code and token of aula-cloud. A row is written only after a person signed in. The comments of the SQL file give the meaning of each column.

| Table | One row for each | When it ends |
| --- | --- | --- |
| `oauth_consents` | Consent that gave a complete sign-in of an MCP client | 20 minutes |
| `oauth_grants` | Sign-in of an MCP client: what the person allowed to it | With its sign-in. If the client does not use its code: 10 minutes |
| `oauth_refresh_tokens` | Refresh token of an MCP client, also the old ones | With its sign-in |
| `oauth_tokens` | Access token of an MCP client | 1 hour |
| `git_tokens` | Write token of the MCP tool `remote` | 1 hour |
| `media_grants` | Grant of the media origin, which works one time | 60 seconds |

Each row, but not a consent, belongs to a row of `sign_ins`, and is deleted with it.

If you delete the rows of `sign_ins`, each person signs in again, in the web app and in their MCP clients.

## The files

aula-cloud writes each key one time. It never changes or deletes a key.

| Key | What it is | Format |
| --- | --- | --- |
| `builds/<build id>.json` | The end of a build, with the snapshot of a build that passed. The diffs read the snapshot. | JSON, `BuildResult` |
| `stills/<project>/<thumbnail>` | The thumbnail of a video. Builds of one project that make the same picture share the file. | PNG |
| `sites/<site id>.tar` | The user content of a site: each file of `dist/` but `aula-npm/` and `aula-cdn/`. | tar |
| `sites/<site id>.json` | The index of that tar. | JSON, `SiteRecord` |
| `npm/<aula version>/<path>` | One file of the player of an aula version, from npm. | The bytes |
| `npm/<aula version>.json` | The record of that player, written after all its files. If it exists, the complete player is there. | JSON, `Player` |
| `cdn/<key>` | A copy of a CDN file. | The bytes |
| `aula-speech/<hash>` | The speech of one sentence by one voice. | Audio |

- Each build that makes a site gives it a new id. A publish of the same tree has the site of its draft.
- Both players read the narrators of the result through `aula-host.json`.

## The build types

```ts
/** builds/<build id>.json: the end of a build, the warnings of its check, and the time of each step that ran. A publish has no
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
      /** `snapshot` of the metadata file. */
      snapshot: Snapshot;
      /** The real times of each video, by video id and then by voice id: each voice that the build prepared. */
      starts: Record<string, Record<string, Starts>>;
    }
  /** failed: the video or the repository is wrong. A new commit fixes it.
   * stopped: the install stopped the build, for example in a deploy or at a deadline. Retry it.
   * refused: over buildsPerPersonPerHour. The text tells when the person can push again. */
  | { state: "failed" | "stopped" | "refused"; errors: string }
) & {
  /** `warnings` of the metadata file: empty when the build has none. */
  warnings: Finding[];
  steps: { step: string; ms: number }[];
};

/** Where the parts of a video start with one voice, in seconds. The start of a part is its predicted start, plus the real
 * length minus the predicted length of each cue before it. */
interface Starts {
  /** The start of each chapter. */
  chapters: number[];
  /** For each chapter: the start of each sentence. */
  sentences: number[][];
  /** The length of the video. */
  end: number;
}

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

`Finding`, `BuildSite`, `BuildVideo`, `NarratorPick` and `Snapshot` are the types of `crates/aula-contract` (`docs/contracts/build-play.md`).
