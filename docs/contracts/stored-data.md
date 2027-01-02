# Contract: aula-cloud stored data

An aula-cloud install stores its data in a Postgres database, in an S3 bucket and in the two volumes of its git + build server, `data` and `builds`. An update keeps this data. Before aula v1, a release with a big change can need a reset ([ADR 27](../adr/27-cloud-reset-before-v1.md)).

## Terms

| Term | Meaning | Example |
| --- | --- | --- |
| `<project>` | The id of a project. A UUID. It never changes. No URL and no text for a person or an agent has it. | `6f1c2a0e-…` |
| `<address>` | An address of a project ([Addresses](public-urls.md#addresses)). | `finance` |
| `<commit>` | A commit id: 40 lowercase hexadecimal characters. | `3f2a…` |
| `<build>` | The number of a build. The builds and the downloads have one series of numbers. | `122` |
| `<download>` | The number of a download. | `123` |
| `<run>` | The number of a run. The database gives each run the next number: one series for the install, with holes. | `456` |
| `<site>` | The `<hash>` of the [site file](#the-files-of-a-build) of a build that passed. | `5d1c…` |
| `<aula version>` | The version of the aula CLI that made a site. It is the id of the player of the site. | `0.46.0` |
| `<path>` | The path of a file of the player, in the folder that `aula player` writes. | `assets/index-3f9a1c2b.js` |
| `<key>` | The key of a CDN file (`docs/contracts/cdn.md`). | `aula-ost/stems/major-125-pad-0-4c1e09ab.wav` |
| `<hash>` | The SHA-256 of the bytes of a file: 64 lowercase hexadecimal characters. | `0a7f…` |
| `<video>` | The `localId` of a video in one build. | `first-week` |
| `<link id>` | The `linkId` of a video, from `aula.json`. | `3q2-7wAAECk0NTY3ODkxMg` |
| `<draft>` | The name of a draft branch (`docs/contracts/git.md`). | `ana-intro-1219` |

## The places

The name of the database is the end of `databaseUrl` in the config, for example `aula-cloud-054`. `<repositoriesFolderName>` is in the config too: a name in `data`, for example `repositories-054`. A reset is new names. The data of the old names then stays in Postgres and in `data`. The bucket and `builds` stay: no name in them depends on the database.

The bucket has [all that the builds make, and the files of the web app](#the-bucket). The volumes have the rest:

| Volume | Path | What it keeps | Can it be emptied? |
| --- | --- | --- | --- |
| `data` | `<repositoriesFolderName>/<project>.git` | The git repository of each project, with the [refs and published commits](git.md). | No. |
| `data` | `<repositoriesFolderName>/<project>.github-key`, `<repositoriesFolderName>/<project>.gitlab-key` | The private key of [the copy](#copies) of the project on GitHub and on GitLab: an Ed25519 key of OpenSSH, with the mode 0600. Only the git + build server reads it. | No. To make a new key, remove the copy and make it again. |
| `data` | `aula-cloud.lock` | Nothing: the server that runs has the lock of this file. | When the server is stopped. |
| `builds` | `cache/` | [The asset cache](build-play.md#the-asset-cache) of all the builds: the speech of each sentence, the word times, the check, the drawing and the final sound of each chapter, the parts of the MP4 files, the npm packages of the projects and the CDN files. A speech is written one time and never changes. The server [removes the old ones](#the-size-of-the-asset-cache). | Yes. The builds make it or download it again. |
| `builds` | `sounds/<hash>.wav` | [The sound of each sentence](speech-server.md#the-speech-that-is-kept) of the speech server, as it gave it. A file is written under another name first, and never changes. | Yes. But the speech server speaks each sentence again, and [this can cost money](../cloud/install.md#the-cost-of-a-lost-volume). |
| `builds` | `programs/aula-<aula version>/` | The aula program of each version that a project pins, `aula`, and its TypeScript, `typescript/`. | Yes. A build gets it again. |
| `builds` | `tmp/` | The files that are being written, and the work folder of each run. | When the server is stopped. |

### The size of the asset cache

The git + build server cleans the folders of the speech, of the times, of the checks, of the drawings, of the final sounds, of the parts of the MP4 files and of the npm packages in `cache/` every 10 minutes, as [aula does it on a computer](../../packages/aula-method/reference/cli.md#the-size-of-the-asset-cache). The limits come from [`cache` of the config file](../cloud/install.md#the-config-files), which must have each folder.

The CDN files (`cdn/`) and the files in `sounds/` and `programs/` always stay.

## The database

The database is Postgres 18. The files in `crates/aula-cloud-store/migrations/` make its tables ([the rule for a change](../adr/46-cloud-server.md#the-migrations)).

A time is a `TIMESTAMPTZ`. A `BIGINT` primary key gets its value from the database (`GENERATED ALWAYS AS IDENTITY`).

From aula v1, a text that a column has never changes: for example the values of `state` and of `visibility`. A column can get a new value.

### `orgs`

One row for each [organization](../cloud/install.md#the-organizations). A row is never deleted.

| Column | Type | Null | Meaning |
| --- | --- | --- | --- |
| `id` | `TEXT`, primary key | No | A UUID. It never changes. |
| `name` | `TEXT` | No | The name that people read. |
| `auto_join` | `TEXT` | Yes | The role that each person gets at the sign-in when they are not a member: `reader`, `writer` or `admin`. Null: nobody joins in this way. It counts only when the install has `can_auto_join`. |

A project is in one organization. These tables have the organization too: `project_addresses`, `link_ids`, `activity` and `speech_calls`. Each other row has the organization of its project. A foreign key on the project and the organization together makes a row with the organization of another project impossible.

### `org_addresses`

One row for each address of an organization. A row is never deleted.

| Column | Type | Null | Meaning |
| --- | --- | --- | --- |
| `address` | `TEXT`, primary key | No | The first part of each URL of the organization. The primary key gives an address to one organization only. |
| `org` | `TEXT`, foreign key of `orgs` | No | The organization. |
| `main` | `BOOLEAN` | No | `true`: the main address of the organization. `false`: another address. |

The unique index `org_addresses_main` has `org` where `main` is true: an organization has one main address.

### `people`

One row for each account. A row is never deleted. Each other table has the id of the person. Only this table and the activity have an email. So a person whose email changes at the identity provider keeps their role, issues, comments and activity. Two accounts can have the same email, and nothing joins them.

| Column | Type | Null | Meaning |
| --- | --- | --- | --- |
| `id` | `TEXT`, primary key | No | A UUID. It never changes. |
| `created_at` | `TIMESTAMPTZ` | No | The time of the first sign-in. |
| `email` | `TEXT` | No | The email of the person, in lower case. Each sign-in, and each refresh that brings an ID token, writes the one that the provider gives. |
| `signed_in_at` | `TIMESTAMPTZ` | Yes | The time of the last sign-in, in a browser or of an agent. A request and the question to the provider do not change it. Null: the last sign-in was before the database had this column. |

### `person_settings`

One row for each account: what the person chose. Only the person sees and changes it. The first sign-in makes the row.

| Column | Type | Null | Meaning |
| --- | --- | --- | --- |
| `person` | `TEXT`, primary key, foreign key of `people` | No | The account. |
| `language` | `TEXT` | No | `en`, `pt-BR` or `es`: the language of the web app and of the controls of the player. At first it is the first language of the browser, or `en` when aula does not have that language. |
| `code_mode` | `BOOLEAN` | No | `true`: the person turned on code mode in the web app. `false`: off. |

### `identities`

One row for each person of an issuer who signed in one time or more. aula-cloud never changes or deletes a row. The admin of the database can change it [after a change of the issuer](../cloud/install.md#the-oidc-issuer).

| Column | Type | Null | Meaning |
| --- | --- | --- | --- |
| `issuer` | `TEXT` | No | The URL of the issuer. |
| `subject` | `TEXT` | No | The subject from the issuer: its id of the person. |
| `person` | `TEXT`, foreign key of `people` | No | The account. Each identity has its own. |

The primary key is (`issuer`, `subject`).

### `members`

One row for each person in an organization. The person who makes an organization gets the role `owner`. An organization admin adds a person who has an account. A sign-in makes a row for each organization with `auto_join`, when the install has `can_auto_join` and the person is not in [`left_members`](#left_members). A person who leaves or is removed has no row.

| Column | Type | Null | Meaning |
| --- | --- | --- | --- |
| `org` | `TEXT`, foreign key of `orgs` | No | The organization. |
| `person` | `TEXT`, foreign key of `people` | No | The account. |
| `role` | `TEXT` | No | `reader`, `writer`, `admin` or `owner` ([ADR 65](../adr/65-the-roles-in-an-organization.md)). A unique index permits one `owner` in an organization. |
| `role_by` | `TEXT`, foreign key of `people` | Yes | The person who set the role, or who added the member. It is null when nobody did. |
| `role_at` | `TIMESTAMPTZ` | Yes | The time of that. It is null when nobody did it. |

The primary key is (`org`, `person`).

### `left_members`

One row for each person who left an organization or was removed from it, one time or more. `auto_join` of the organization does not add them. A row is never deleted, also when an organization admin adds the person again.

| Column | Type | Null | Meaning |
| --- | --- | --- | --- |
| `org` | `TEXT`, foreign key of `orgs` | No | The organization. |
| `person` | `TEXT`, foreign key of `people` | No | The account. |

The primary key is (`org`, `person`).

### `projects`

One row for each project. The list of the projects comes from this table.

| Column | Type | Null | Meaning |
| --- | --- | --- | --- |
| `id` | `TEXT`, primary key | No | `<project>` |
| `org` | `TEXT`, foreign key of `orgs` | No | The organization of the project. It never changes. |
| `name` | `TEXT` | No | The name that people read. |
| `archived_by` | `TEXT`, foreign key of `people` | Yes | The person who archived the project. It is null when the project is not archived. |
| `archived_at` | `TIMESTAMPTZ` | Yes | The time of the archive. It is null when the project is not archived. |
| `visibility` | `TEXT` | No | `private`: only a member of the organization can watch. `public-unlisted`: anyone with the link of a published video can. `public-listed`: anyone can, and the pages of the project list the videos ([ADR 25](../adr/25-cloud-visibility.md#visibility)). |
| `visibility_by` | `TEXT`, foreign key of `people` | Yes | The admin who set the visibility. It is null when nobody changed the visibility. |
| `visibility_at` | `TIMESTAMPTZ` | Yes | The time of that change. It is null when nobody changed the visibility. |

### `link_ids`

The project of each `linkId` of a build that passed ([ADR 66](../adr/66-the-link-of-a-video-is-in-aula-json.md)). The transaction that ends a build as `passed` makes the rows of its new links. When another project of the organization has one of them, it makes no row, and the build ends as `failed`. A row never changes.

The transaction that writes a version makes the rows of the version that are not there, and deletes each row of the project whose `linkId` is in none of these: the videos of the version, and the videos of the newest build that passed of each open draft. The end of a build and a publish lock the row of the organization in `orgs`, so a publish does not delete the link of a build that ends at the same time.

| Column | Type | Null | Meaning |
| --- | --- | --- | --- |
| `org` | `TEXT` | No | The organization of the project. |
| `link_id` | `TEXT` | No | `<link id>` of the [link](public-urls.md#video-links). |
| `project` | `TEXT`, foreign key of `projects` with `org` | No | `<project>` |

The primary key is (`org`, `link_id`).

### `project_addresses`

One row for each address of a project. A row is never deleted.

| Column | Type | Null | Meaning |
| --- | --- | --- | --- |
| `org` | `TEXT` | No | The organization of the project. |
| `address` | `TEXT` | No | `<address>` |
| `project` | `TEXT`, foreign key of `projects` with `org` | No | `<project>` |
| `main` | `BOOLEAN` | No | `true`: the main address of the project. `false`: another address. |

The primary key is (`org`, `address`): in an organization, an address is of one project only.

The unique index `project_addresses_main` has `project` where `main` is 1: a project has one main address.

### `copies`

One row for each copy of the repository of a project on GitHub or GitLab ([the refs that go there](git.md#the-copies)). An organization admin makes the row, with its key, and removes the two.

| Column | Type | Null | Meaning |
| --- | --- | --- | --- |
| `project` | `TEXT`, foreign key of `projects` | No | `<project>` |
| `host` | `TEXT` | No | `github` or `gitlab`. |
| `repository` | `TEXT` | No | The name of the repository on the host, for example `acme/finance`. |
| `public_key` | `TEXT` | No | The public key that the admin adds on the host: one line of OpenSSH. |
| `change` | `BIGINT` | Yes | A number that goes up by 1 with each change of the project, and with each **Copy now**. It is null before the first **Copy now**. |
| `tried` | `BIGINT` | No | The value of `change` at the start of the last push that ended. The copy waits for a push while `change` is higher. |
| `copied_at` | `TIMESTAMPTZ` | Yes | The end of the last push that the host took. |
| `failed_at` | `TIMESTAMPTZ` | Yes | The end of the last push, when it failed. A push that the host takes makes it null. |
| `error` | `TEXT` | Yes | The output of git of that push. It is null when `failed_at` is null. |
| `made_by` | `TEXT`, foreign key of `people` | No | The admin who made the copy. |
| `made_at` | `TIMESTAMPTZ` | No | The time when the key was made. |

The primary key is (`project`, `host`). The unique index `copies_repository` has `host` and `repository` in lowercase: a repository is the copy of one project only.

### `activity`

One row for each action of a person or an agent: a push, a publish, a rename and so on. The page **Activity** lists the rows of the signed-in person and their agent, or those of all the people, newest first. Only an organization admin sees the rows of the narration URLs. It shows the same action many times in a row on one day as one row.

| Column | Type | Null | Meaning |
| --- | --- | --- | --- |
| `id` | `BIGINT`, primary key | No | The order of the actions. A higher id is a newer action. |
| `org` | `TEXT`, foreign key of `orgs` | No | The organization of the action. |
| `at` | `TIMESTAMPTZ` | No | The time of the action. |
| `person` | `TEXT`, foreign key of `people` | No | The person. |
| `platform` | `TEXT` | No | `web`: the person did it on a page. `mcp`: their agent did it with a tool. A push is `mcp`: its token comes from the tool `remote`. |
| `action` | `JSONB` | No | An [`Action`](../../crates/aula-cloud-rules/src/activity.rs), serde JSON, with the names of the time of the action. |
| `project` | `TEXT`, foreign key of `projects` with `org` | Yes | The project of the action. Postgres takes it from `action`. It is null for an action of no project: a new name (`orgRenamed`) or a new address (`orgAddressChanged`) of the organization, a member who was added (`memberAdded`), was removed (`memberRemoved`) or who left (`memberLeft`), and a narration URL that was made or expired. Only old rows have the two actions of a narration URL. |

A kind and its fields are never removed, because rows have them, and a new name of one needs a migration of the rows. An action that needs other data gets a new kind, such as `projectRenamedV2`.

### `tasks`

One row for each build and each download: what somebody wants ([ADR 78](../adr/78-a-run-makes-a-build-or-a-download.md)). The table of its kind has the input and the result: [`builds`](#builds) or [`downloads`](#downloads). One transaction writes the two rows and the first [run](#runs).

| Column | Type | Null | Meaning |
| --- | --- | --- | --- |
| `id` | `BIGINT`, primary key | No | `<build>` or `<download>`. The database gives each task the next number: one series for the install, with holes. |
| `project` | `TEXT`, foreign key of `projects` | No | `<project>` |
| `kind` | `TEXT` | No | `build` or `download`. |
| `key` | `TEXT`, unique | No | What the task is. Two requests with the same key want the same. For a build: `<project>@<commit>`. For a download: the SHA-256 of the project and of all that decides the file: the name of [the play file](build-play.md) of the video, the version of aula that built it, the version of aula-cloud, and the voice, height, frames a second and captions. The play file names each scene, sound and clip by its hash. |

| Index | Columns | Unique |
| --- | --- | --- |
| `tasks_project` | `project`, `id` | No |

### `builds`

The site of one commit. A commit has at most one row, and [any number of drafts](../adr/56-a-commit-has-one-build.md) use it: `revisions` says which ones. A commit of `main` has none: the build of a version is that of its `source` ([`versions`](#versions)).

| Column | Type | Null | Meaning |
| --- | --- | --- | --- |
| `task` | `BIGINT`, primary key, foreign key of `tasks` | No | `<build>` |
| `"commit"` | `TEXT` | No | `<commit>` |
| `subject` | `TEXT` | No | The first line of the message of the commit. |
| `site` | `TEXT` | Yes | `<site>`. It is null until a run passes. |

| Index | Columns | Unique |
| --- | --- | --- |
| `builds_commit` | `"commit"` | No |
| `builds_site` | `site` | No |

The view `build_names` has the name and the draft of each build, for a person. When the commit is the `source` of a version, they are `v12` and the draft of the version. Else they are those of the draft that pushed the commit first.

### `downloads`

The MP4 file of one video.

| Column | Type | Null | Meaning |
| --- | --- | --- | --- |
| `task` | `BIGINT`, primary key, foreign key of `tasks` | No | `<download>`. It names the file in the bucket, and it is in the links. |
| `build` | `BIGINT`, foreign key of `builds` | No | The build that has the video, at the time of the first request. |
| `local_id` | `TEXT` | No | The `localId` of the video in that build. |
| `title` | `TEXT` | No | The title of the video in that build. |
| `narrator` | `TEXT` | No | The id of the voice. |
| `height` | `BIGINT` | No | 720 or 1080. |
| `fps` | `BIGINT` | No | 30 or 60. |
| `captions` | `TEXT` | No | `track`, `picture` or `off`. |
| `size` | `BIGINT` | Yes | The bytes of the file. It is null until a run passes. |
| `expires_at` | `TIMESTAMPTZ` | Yes | The end of the file: [`limits.downloadDays`](../cloud/install.md#the-config-files) after the end of the run that made it. It is null when `size` is null. |

A file is expired after `expires_at`, or when the bucket does not have it any more. The row stays.

### `runs`

One row for each try to do a task. The rows are the queue of the git + build server ([ADR 39](../adr/39-cloud-build-states.md)).

| Column | Type | Null | Meaning |
| --- | --- | --- | --- |
| `id` | `BIGINT`, primary key | No | `<run>` |
| `task` | `BIGINT`, foreign key of `tasks` | No | The build or the download that the run makes. |
| `asked_by` | `TEXT`, foreign key of `people` | No | The person who asked for the run: who pushed, exported or retried. |
| `platform` | `TEXT` | No | `web`: the person did it on a page. `mcp`: their agent did it with a tool, or pushed. |
| `state` | `TEXT` | No | A `RunState` (see [The states of a run](#the-states-of-a-run)). |
| `step` | `TEXT` | Yes | What the run does, for example `npm ci`, or did when it failed or stopped. |
| `percent` | `BIGINT` | Yes | How much of its work a run of a download did, from 0 to 100. It is null before the first picture, and for a build. |
| `error` | `TEXT` | Yes | The first line of the first error of a run that did not pass. |
| `report` | `TEXT` | Yes | `<hash>` of [the report](#the-report-of-a-run) of an ended run. It is null while the run is queued or running. |
| `warnings` | `BIGINT` | No | The number of the warnings of the check of a build. `report` has their texts. |
| `created_at` | `TIMESTAMPTZ` | No | The time of the row. For a push, it is the time of the push. |
| `queued_at` | `TIMESTAMPTZ` | Yes | The time when the run went in the queue. It is null for a run that never was in it. |
| `moved_at` | `TIMESTAMPTZ` | Yes | The time when a person, or the server for a run that it made, put the run at the top of the queue. When it is null, `queued_at` gives the place. |
| `started_at` | `TIMESTAMPTZ` | Yes | The time when the run got a place. |
| `ended_at` | `TIMESTAMPTZ` | Yes | The time when the run ended. It is null while the run is queued or running. |
| `stopped_by` | `TEXT`, foreign key of `people` | Yes | The person who stopped the run. When it is null, no person did. |
| `stalled` | `BIGINT` | No | How many runs of the task, right before this one, were [lost](../adr/39-cloud-build-states.md#a-lost-run): 0 or 1. |
| `by_server` | `BOOLEAN` | No | Whether the server made the run by itself: after a lost run or a stop of the server, for [the merge of a new version](git.md#a-new-version-in-the-open-drafts), or for a push whose work was lost. It does not count for the hourly limit. |
| `log` | `TEXT` | Yes | `<hash>` of [its log](#the-log-of-a-run) in the bucket. It is null while the lines are in [`run_log`](#run_log), and for a run with no log. |

| Index | Columns | Unique |
| --- | --- | --- |
| `runs_task_active` | `task`, only of the runs that are `queued` or `running` | Yes |
| `runs_task` | `task`, `id` | No |
| `runs_created_at` | `created_at`, `id` | No |
| `runs_asked_by_queued_at` | `asked_by`, `queued_at` | No |
| `runs_active` | `state`, only of the runs that are `queued` or `running` | No |

The view `queue` has the place of each run that waits. The run with the place 1 starts next.

### `run_log`

One row for each line of [the log of a run](#the-log-of-a-run) that is not in the bucket yet. A row never changes. About one second after the end of the run, the server puts the log in the bucket and deletes its rows.

| Column | Type | Null | Meaning |
| --- | --- | --- | --- |
| `run` | `BIGINT`, foreign key of `runs` | No | `<run>` |
| `n` | `BIGINT` | No | The place of the line in the log. The first is 1. |
| `at` | `TIMESTAMPTZ` | No | The time of the line. |
| `step` | `TEXT` | No | The step that ran. It has the names of the column `step` of `runs`, and `queue` before the first one. |
| `text` | `TEXT` | Yes | What the step said. It is null when the step started. |
| `error` | `BOOLEAN` | No | `true`: the server wrote the line, because the step did not print the error that ended the run. |

The primary key is (`run`, `n`).

### `drafts`

One row for each draft. A push and a close change the row right after git. When one of them could not, [the check of each minute](../adr/46-cloud-server.md#the-check-of-each-minute) does it. `closed_at` is a copy of the [repository](git.md) ([ADR 31](../adr/31-cloud-git-owns-the-work.md#the-copy-of-git-in-postgres)). The head of the draft is the commit of its newest row of [`revisions`](#revisions).

| Column | Type | Null | Meaning |
| --- | --- | --- | --- |
| `project` | `TEXT`, foreign key of `projects` | No | `<project>` |
| `branch` | `TEXT` | No | `<draft>` |
| `name` | `TEXT` | No | The name of the draft that people read. The first one is the subject of the first commit of the draft. |
| `closed_at` | `TIMESTAMPTZ` | Yes | The time of the close. A push makes it null. |
| `closed_by` | `TEXT`, foreign key of `people` | Yes | The person of the close. It is null when `closed_at` is null, and when the close could not write the row. |

The primary key is (`project`, `branch`). The state of a draft is the first of these that is true:

| State | When |
| --- | --- |
| Published | A row of `versions` has the draft. |
| Closed | `closed_at` is not null. |
| Open | In each other case. |

### `revisions`

One row for each push to a draft that changed its head. The person sees it as "Revision 5". The transaction that writes the row of `drafts` writes it, so each draft has one or more. A row never changes, and a close or a publish removes no row.

| Column | Type | Null | Meaning |
| --- | --- | --- | --- |
| `project` | `TEXT` | No | `<project>` |
| `branch` | `TEXT`, foreign key of `drafts` with `project` | No | `<draft>` |
| `number` | `BIGINT` | No | The number of the revision in its draft: 1, 2, 3 and so on, with no gap. |
| `"commit"` | `TEXT` | No | The `<commit>` that was the head of the draft after the push. A push of many commits is one revision, of its newest commit. |
| `subject` | `TEXT` | No | The first line of the message of that commit. |
| `pushed_by` | `TEXT`, foreign key of `people` | Yes | The person who pushed it. When the push could not write the row, it is the person who had the email of the commit at the repair, or null when nobody had it. A null of the newest revision gets its person when somebody has that email. |
| `pushed_at` | `TIMESTAMPTZ` | No | The time of the push. When the push could not write the row, it is the date of the commit. |

The primary key is (`project`, `branch`, `number`). A commit is in one row of a draft only, so a push that git repeats, or that the check of each minute repairs, makes no second revision. When a push could not write its row and the next push comes before the repair, the two are one revision.

The index `revisions_commit` on `project` and `"commit"` finds the drafts that have a commit.

The state of a revision is that of the [build](#builds) of its commit. No row has a copy of it. The view `newest_revisions` has the row with the highest number of each draft.

### `versions`

One row for each published version: a copy of the [repository](git.md) ([ADR 31](../adr/31-cloud-git-owns-the-work.md#the-copy-of-git-in-postgres)). The transaction of the publish writes it. A row never changes. The next publish of the project and [the check of each minute](../adr/46-cloud-server.md#the-check-of-each-minute) add each version of the repository that has no row, in the order of the numbers.

| Column | Type | Null | Meaning |
| --- | --- | --- | --- |
| `project` | `TEXT` | No | `<project>` |
| `number` | `BIGINT` | No | The number of the version. The first is 1. |
| `"commit"` | `TEXT` | No | The `<commit>` of `main`. |
| `draft` | `TEXT`, foreign key of `drafts` with `project` | No | The `<draft>` that it published. |
| `source` | `TEXT` | No | The head of that draft: a `<commit>`. It has the same files as `"commit"`, so its build is the build of the version. |
| `title` | `TEXT` | No | The title of the version. |
| `published_by` | `TEXT`, foreign key of `people` | No | The person who published it. A version whose publisher is in no row of `people` gets no row. |
| `published_at` | `TIMESTAMPTZ` | No | The time of the commit of `main`. |
| `changes` | `JSONB` | Yes | What the version changes from the version before it: the numbers of the videos that it adds (`added`), removes (`removed`), changes (`changed`) and keeps (`same`), and whether it changes the project (`project`). `NULL`: it is the first version. It is a copy, from the site files of the two versions, because the tab History shows it for each version. |

The primary key is (`project`, `number`). A commit and a draft are each in one row of a project only.

The site of a version is that of the build of its `source`. The page of a video for anyone, and each page of a person, read the site of the version with the highest number. While that version has the video, the files of the video in each earlier version stay open, so a person who watches during a publish can continue.

From aula v1, `drafts`, `revisions` and `versions` get only new columns that can be absent.

### `issues`

One row for each issue on a published video. A row is never deleted.

| Column | Type | Null | Meaning |
| --- | --- | --- | --- |
| `id` | `TEXT`, primary key | No | A UUID. It never changes. Code mode shows its first 8 characters: `#3f2a91c4`. |
| `project` | `TEXT`, foreign key of `projects` | No | `<project>` |
| `link_id` | `TEXT` | No | `<link id>` of the video: the same video in each version and draft ([ADR 82](../adr/82-only-the-link-id-is-a-stable-reference.md)). It is not a foreign key of `link_ids`, because the issue stays when the video is gone. In an issue from before this column whose build is not there, it is the id of the video, which no video has as its `linkId`. |
| `chapter` | `TEXT` | No | The id of the chapter: `intro` for a sentence of the hook. |
| `number` | `BIGINT` | No | The number of the paragraph in its chapter. The first is 1. |
| `paragraph` | `TEXT` | No | The paragraph that the narrator said, with its text in the text file. |
| `"commit"` | `TEXT` | No | The `<commit>` that the person watched: a published version. |
| `text` | `TEXT` | No | What the person wrote. It is not empty, and has 10,000 characters or less. |
| `created_by` | `TEXT`, foreign key of `people` | No | The person. |
| `platform` | `TEXT` | No | `web`: the person wrote it on a page. `mcp`: their agent wrote it with a tool. |
| `created_at` | `TIMESTAMPTZ` | No | The time of the issue. |
| `closed_by` | `TEXT`, foreign key of `people` | Yes | The person who closed it. It is null when a publish closed it. |
| `closed_text` | `TEXT` | Yes | Why the person closed it: their answer to the issue, with the same rule as `text`. It is null when a publish closed it, because the draft is then the answer. |
| `closed_in` | `TEXT`, foreign key of `versions` with `project` | Yes | The commit of `main` of the version that closed it. It is null when a person closed it. |
| `closed_at` | `TIMESTAMPTZ` | Yes | The time of the close. It is null while the issue is open. |
| `archived_at` | `TIMESTAMPTZ` | Yes | The time when an agent took back the issue that it wrote ([ADR 55](../adr/55-an-agent-can-undo-only-its-own-action.md)). No page and no tool then shows the issue. It is null for each other issue. |

Index `issues_open` on `project`, for the rows where `closed_at` and `archived_at` are null.

The database does not have the place where an issue shows. aula-cloud finds it each time, in the text file of the video in the version that it shows:

1. It looks for a paragraph with the same text in the chapter `chapter`, then in the other chapters of the video.
2. If more than one paragraph has the text, it takes the one with the closest number. If two are as close, it takes the first.
3. If no paragraph has the text, the issue stays open. It is first in the list below the video, with its old paragraph, and the video gets a warning on the page of the project. The tab Issues says that the sentence is gone.

When the version does not have the video, the tab Issues says that the video is gone. Its title is that of the build that the person of the newest issue on it watched.

### `issues_with_id`

The issues that have the id of their video in `link_id`, after the update that added the column. The first server that starts writes the `linkId`s, and the table is empty from then on.

| Column | Type | Null | Meaning |
| --- | --- | --- | --- |
| `issue` | `TEXT`, primary key, foreign key of `issues` | No | The id of the issue. |

### `fixes`

One row for each issue in the list of a draft. Only the MCP tool `fixes` changes the list. The publish of the draft closes the open issues of its list, in the transaction that writes the version. Two drafts can have the same issue.

| Column | Type | Null | Meaning |
| --- | --- | --- | --- |
| `project` | `TEXT` | No | `<project>` |
| `branch` | `TEXT`, foreign key of `drafts` with `project` | No | `<draft>` |
| `issue` | `TEXT`, foreign key of `issues` with `project` | No | The id of the issue: one of the project. |

The primary key is (`project`, `branch`, `issue`).

### `draft_comments`

One row for each comment on a draft: on a sentence of one of its videos, or on the whole draft. A draft with an open comment cannot be published. A row is never deleted.

| Column | Type | Null | Meaning |
| --- | --- | --- | --- |
| `id` | `TEXT`, primary key | No | A UUID. It never changes. Code mode shows its first 8 characters: `#3f2a91c4`. |
| `project` | `TEXT` | No | `<project>` |
| `branch` | `TEXT`, foreign key of `drafts` with `project` | No | `<draft>` |
| `open` | `BOOLEAN` | No | `true`: the comment is open. `false`: it is closed. It is what the last message of the comment with a `did` says. |
| `archived_at` | `TIMESTAMPTZ` | Yes | The time when an agent took back the comment that it wrote ([ADR 55](../adr/55-an-agent-can-undo-only-its-own-action.md)). The comment then stops no publish and takes no answer, and no page and no tool shows it. It is null for each other comment. |
| `"commit"` | `TEXT` | No | The `<commit>` of the revision that the person watched. In a comment from before this column, it is the newest commit of the draft at the time of the comment. |
| `link_id` | `TEXT` | Yes | `<link id>` of the video of the sentence. |
| `chapter` | `TEXT` | Yes | The id of the chapter of the sentence in that revision. |
| `number` | `BIGINT` | Yes | The number of the sentence in its chapter. The first is 1. |
| `paragraph` | `TEXT` | Yes | The sentence that the narrator said, with its text in the text file. |

The last four are all there, or all null: the comment is then on the whole draft. A comment from before these columns is on the whole draft, and its text can start with a line that says the sentence.

Index `draft_comments_draft` on `project`, `branch`.

The database does not have what a later revision says there. aula-cloud finds the sentence each time in the revision that it shows ([ADR 54](../adr/54-a-comment-closes-only-when-someone-says-so.md)). When the sentence is not there, it compares the two revisions of the video: they say what is in its place.

### `draft_comment_messages`

One row for each text of a comment: the comment itself, then its answers. A row never changes and is never deleted: the messages are the history of the comment.

| Column | Type | Null | Meaning |
| --- | --- | --- | --- |
| `id` | `BIGINT`, primary key | No | The order of the messages. A higher id is a newer message. The first one of a comment is what the person wrote. |
| `comment` | `TEXT`, foreign key of `draft_comments` | No | The id of the comment. |
| `person` | `TEXT`, foreign key of `people` | No | The person. |
| `platform` | `TEXT` | No | `web`: the person wrote it on a page. `mcp`: their agent wrote it with a tool. |
| `at` | `TIMESTAMPTZ` | No | The time of the message. |
| `text` | `TEXT` | No | The text. It is not empty, and has 10,000 characters or less. It does not have the sentence. |
| `"commit"` | `TEXT` | No | The `<commit>` that was the newest one of the draft at that time. An agent closes a comment only with a newer one than that of the last `open`. |
| `did` | `TEXT` | Yes | `open`: the message started the comment, or opened it again. `close`: it closed the comment. It is null for an answer. |

Index `draft_comment_messages_comment` on `comment`.

A message is written only while the draft is open. A new comment and a publish at the same time cannot both succeed.

### `settings`

One row: [the settings](../cloud/install.md#the-settings) that an install admin changes. A new database has it. Each server reads it again each minute.

| Column | Type | Null | Meaning |
| --- | --- | --- | --- |
| `one` | `BOOLEAN`, primary key | No | Always `true`: the table has one row. |
| `builds_per_person_per_hour`, `git_tokens_per_person_per_hour`, `mcp_tool_calls_per_person_per_hour`, `speech_calls_per_person_per_hour` | `INTEGER` | No | What one person does in one hour. |
| `speech_microdollars_per_person_per_hour`, `…_per_day`, `…_per_week` | `BIGINT` | No | The cost of the speech of one person, in millionths of a US dollar. |
| `max_file_megabytes` | `INTEGER` | No | The largest file in a push, in megabytes of 1,000,000 bytes. |
| `max_project_media_megabytes` | `INTEGER` | No | The clips and the pictures of all the videos of a project together, in the same unit. |
| `can_create_orgs` | `BOOLEAN` | No | Whether people can make organizations. |
| `can_auto_join` | `BOOLEAN` | No | Whether `auto_join` of the [organizations](#orgs) works. |
| `agent_setups` | `TEXT[]` | No | The ways to connect an agent, in the order of the web app: `claude` and `claudeTeam`, one or more. |

### `install_activity`

One row for each change of a setting. A row is never deleted.

| Column | Type | Null | Meaning |
| --- | --- | --- | --- |
| `id` | `BIGINT`, primary key | No | A higher id is a newer action. |
| `at` | `TIMESTAMPTZ` | No | The time of the action. |
| `person` | `TEXT`, foreign key of `people` | No | The install admin who did it. |
| `action` | `JSONB` | No | An [`InstallAction`](../../crates/aula-cloud-rules/src/activity.rs), serde JSON. |

### `shared_config`

One row: the config of the frontend server that the git + build server needs too. The frontend server writes it at each start. With no row, the git + build server waits.

| Column | Type | Null | Meaning |
| --- | --- | --- | --- |
| `one` | `BOOLEAN`, primary key | No | Always `true`: the table has one row. |
| `app_url` | `TEXT` | No | `appUrl` |
| `s3_endpoint_url`, `s3_region`, `s3_bucket_name` | `TEXT` | No | The three values of `s3` |

### `s2s`

One row: what the [two servers](../adr/46-cloud-server.md#the-calls-between-the-two-servers) must know of each other. A new database has it.

| Column | Type | Null | Meaning |
| --- | --- | --- | --- |
| `one` | `BOOLEAN`, primary key | No | Always `true`: the table has one row. |
| `token` | `TEXT` | No | The token of the requests from the frontend server to the git + build server. Postgres makes it with the table. |

### `starts`

The starts of the hourly limits. The next start of a person deletes their rows that are older than one hour.

| Column | Type | Null | Meaning |
| --- | --- | --- | --- |
| `kind` | `TEXT` | No | `tool`: an MCP tool call. `token`: a call of the tool `remote`, which makes a git token. `sentence`: a sentence of a [narration URL](../adr/65-the-roles-in-an-organization.md#a-narration-url). |
| `person` | `TEXT`, foreign key of `people` | No | The person. |
| `at` | `TIMESTAMPTZ` | No | The time. |

Index `starts_kind_person_at` on (`kind`, `person`, `at`).

### `speech_calls`

One row for each sentence that the git + build server answered, for a build or for a narration URL. [The limits in dollars](../cloud/install.md#the-limits-in-dollars) of a person are sums of these rows. A row is never deleted.

| Column | Type | Null | Meaning |
| --- | --- | --- | --- |
| `id` | `BIGINT`, primary key | No | A higher id is a newer answer. |
| `org` | `TEXT`, foreign key of `orgs` | No | The organization of the project of the build, or of the narration URL. |
| `person` | `TEXT`, foreign key of `people` | No | The person who asked for the run, or of the narration URL. |
| `at` | `TIMESTAMPTZ` | No | The time of the answer. |
| `run` | `BIGINT`, foreign key of `runs` | Yes | The run of the build. It is null for a narration URL. |
| `voice` | `TEXT` | No | The id of the voice. |
| `text` | `TEXT` | No | The sentence. |
| `result` | `TEXT` | No | `new`: the speech server spoke it. `cached`: the install had its sound. `failed`: the answer was an error. |
| `cost_microdollars` | `BIGINT` | No | What the speech server took, in millionths of a US dollar: 1,000,000 is one dollar. It is `0` when the server gave no cost, and for `cached`. |
| `searched` | `TEXT` | No | The sentence and the id of the voice, with no accents and no capital letters. Postgres makes it, for the search of the page **Narration**. |

- A sentence of a voice of aula has no row: it is free.
- The answers `202` and `429` have no row: they say to ask again.

| Index | Columns | Unique |
| --- | --- | --- |
| `speech_calls_person_at` | `person`, `at`, only for the rows with a cost | No |
| `speech_calls_org_person` | `org`, `person`, `id` | No |
| `speech_calls_run` | `run` | No |

### `sign_ins`

One row for each browser and each MCP client that is signed in. [ADR 28](../adr/28-cloud-own-oauth-for-mcp.md#a-sign-in-and-its-keys) says when a row ends.

| Column | Type | Null | Meaning |
| --- | --- | --- | --- |
| `id` | `BIGINT`, primary key | No | The id of the sign-in. It is never used again. |
| `issuer`, `subject` | `TEXT`, foreign key of `identities` | No | The person who signed in. |
| `upstream` | `BYTEA` | No | The refresh token of the identity provider, encrypted with a key of `TOKEN_SIGNING_SECRET`. The text is bound to the subject. |
| `confirmed_at` | `TIMESTAMPTZ` | No | The last time that the provider said that the person has access. |
| `unknown_at` | `TIMESTAMPTZ` | Yes | The last time that the provider gave no yes and no refusal. aula-cloud does not ask it again for 5 seconds. |
| `unknown_down` | `BOOLEAN` | Yes | `true`: the provider was down at `unknown_at`. `false`: it refused the app, or its answer was not valid. It is null when `unknown_at` is null. |
| `cookie` | `TEXT`, unique | Yes | The SHA-256 of the cookie of the browser, in hexadecimal. `NULL` for an MCP client. |

### The search of a list

Two SQL functions find the rows of a list that has pages. No table has a column or an index for the search.

| Function | What it gives |
| --- | --- |
| `plain(said)` | The text with no accents and no capital letters: `Ação` is `acao`. |
| `has_words(words, texts…)` | Whether each of `words` is in one of `texts`, in any order. With no words, it is true. |

### The tokens

These tables have only the SHA-256 of each secret, code and token of aula-cloud. A row is written only after a person signed in. The comments of the SQL file give the meaning of each column.

| Table | One row for each | When it ends |
| --- | --- | --- |
| `oauth_consents` | Consent that gave a complete sign-in of an MCP client | 20 minutes |
| `oauth_grants` | Sign-in of an MCP client: what the person allowed to it | With its sign-in. If the client does not use its code: 10 minutes |
| `oauth_refresh_tokens` | Refresh token of an MCP client, also the old ones | With its sign-in |
| `oauth_tokens` | Access token of an MCP client | 1 hour |
| `git_tokens` | Write token of the MCP tool `remote` | 1 hour |

Each row, but not a consent, belongs to a row of `sign_ins`, and is deleted with it.

If you delete the rows of `sign_ins`, each person signs in again, in the web app and in their MCP clients.

The id of an MCP client is not in a table. It is the registration of the client ([`Client`](../../crates/aula-cloud-bff/src/oauth/client.rs)), sealed, and the client keeps it with no end. So from aula v1, `Client` gets only new fields that can be absent, and the purpose texts of `sealed.rs` never change.

## The bucket

An object has only bytes. The database decides who gets it. A key never gets other bytes, and aula-cloud deletes no object. The bucket deletes only [the MP4 files](../cloud/install.md#the-mp4-files) in `downloads/`, after `limits.downloadDays`, and they need no backup.

| Key | What it is | When a build writes it |
| --- | --- | --- |
| `files/<hash>`, `files/<hash>.<extension>` | A file of a video. A clip and a PNG file of a thumbnail have an extension. Builds that make the same file share the object. | First |
| `texts/<hash>`, `plays/<hash>` | What a video says and shows, and [what plays it](#the-files-of-a-build). | After the files of the video |
| `reports/<hash>` | [The report of a run](#the-report-of-a-run). | Before the row of the run ends |
| `sites/<hash>` | [The site file](#the-files-of-a-build). | After all the files of its videos, and before the row of the run ends |
| `logs/<hash>` | [The log of a run](#the-log-of-a-run). | After the end of the run |
| `downloads/<download>.mp4` | [An MP4 file](#downloads). | Not a build: a run of the download, before its row ends |
| `player/<aula version>/<path>` | One file of [the player of an aula version](build-play.md#the-player-of-a-version). | The first build of that version |
| `player/<aula version>.json` | The list of the files of that player: a [`PlayerList`](../../crates/aula-contract/src/lib.rs), serde JSON. If it exists, all the files are there. | After all the files of the player |
| `cdn/<key>` | A copy of a CDN file. | When the build needs it, or at the first request |
| `app/<path>` | A file of the web app, for example `app/app-3f9a1c2b.js`. The bucket has those of each release that started. | Never. A frontend server puts the files that are not there when it starts, before it answers a request. |

The clips and the pictures with an extension of a site are not larger than [**Media of a project**](../cloud/install.md#the-settings). A build over the limit fails.

A stop of the server before the end of the row leaves only objects that no row names. The next run of the build makes the same files and finds them.

The code of a project can choose the bytes of a file in `files/`. So the server never reads one as JSON.

## The files of a build

A build that passed has one site file, and each of its videos has a text file and a play file. Each one is [serde JSON](README.md#the-rules).

| File | Type | What it has |
| --- | --- | --- |
| `sites/<hash>` | [`SiteFile`](../../crates/aula-cloud-rules/src/sites.rs) | The project and its description, the version of aula, the playlists, and for each video what a list shows: the title, the length, the picture and the chapters. It names the text file and the play file of each video. `files` has the files that the video reaches: they say [which drafts get a new version](../adr/81-a-merge-keeps-each-video-as-it-was.md). |
| `texts/<hash>` | [`SnapshotVideo`](../../crates/aula-contract/src/lib.rs) | What the video says and shows. It has no times: they are in the play file. |
| `plays/<hash>` | `PlayFile` | For each voice when each part starts, what the player reads ([the start](build-play.md#the-start-of-the-player)), and the size and the type of each file of the video. |

```json
{
  "project": "6f1c2a0e-…", "aula": "0.54.0",
  "playlists": [{ "id": "money", "title": "Money", "description": null, "videos": ["mortgage"] }],
  "videos": [
    {
      "id": "mortgage", "linkId": "3q2-7wAAECk0NTY3ODkxMg", "title": "Mortgages", "seconds": 92.4,
      "narrator": "aula/george", "voices": ["aula/george"], "picture": "5d1c….png",
      "chapters": [{ "id": "intro", "heading": "Mortgages", "start": 0 }, { "id": "loans", "heading": "Loans", "start": 14.5 }],
      "text": "0a7f…", "play": "77c1…",
      "settings": { "music": "90d2…", "captions": "3c7a…" },
      "files": ["mortgage/loans.ts", "mortgage/thumbnail.ts", "package-lock.json", "package.json", "theme.ts"]
    }
  ]
}
```

- In these files, the `id` of a video is its `localId`. A playlist lists its videos by it.
- **A video changed when its `text` is different in two builds.** Another voice or another version of aula changes only the play file.
- The first chapter of each video is its intro, with the id `intro`: the title is its heading, and the hook is its paragraph 1. A video with no hook has an intro with no paragraphs. The number of a chapter is its place in the list, from 0.
- `settings` has a hash of the music and of the captions. When only one of them is different in two builds, the page of a draft says which one.
- The picture hash of a chapter in the text file does not have the number and the heading of the default chapter card. So a removed chapter does not change the picture of the chapters after it. A card of the project itself can show anything, so it is in the hash.
- Builds share each file that is the same. Two builds that make the same files have the same site. The site file has the project, so two projects never have the same site.
- For a file of a video, the server reads the site file and the play file, and gives only a file that they name. For a link, a published version of the project must have that site.
- The frontend server keeps in its memory at most 64 MB of the site, text, play and report files that it read. The file that nobody read for the longest time goes first.

## The log of a run

The log has what each step of a run said.

| When | Where the log is |
| --- | --- |
| The run is queued or running | The rows of `run_log`. The server writes the new lines each second, because the page of a build shows them while it runs. The transaction that ends the run writes the last ones. |
| The run ended | The object `logs/<hash>`. `<hash>` is the SHA-256 of its bytes, and the column `log` of `runs` has it. |

- **Only the queue of the git + build server moves a log.** Each second, it looks for the runs that ended and have rows. It writes the object. Then one transaction writes `log` and deletes the rows.
- After an error, or a stop of the server in the middle, the rows are still there. The queue then writes the same object again.
- To read a log, read the rows first and then `log`. When `log` has a hash, read the object, and not the rows.

The object has one JSON object for each line, with a line feed after it. Its fields are the columns of [`run_log`](#run_log) without `run`. `at` is a number: the milliseconds since 1970.

```json
{"n":12,"at":1797955200000,"step":"npm ci","text":"added 3 packages","error":false}
```

- After a stop of the server, the log has the lines from before the stop. Those of the last second can be missing.
- The code of a video can print any text. A line has no terminal colour and no control character, but it is still text from other people: show it only as text.
- A log is full at 1 MB in `run_log`. One line then says so, and it is the last line of the log: no start of a step and no error comes after it. After a stop of the server, this line can be missing, like those of the last second. The report of the run has its errors.

## The report of a run

The object `reports/<hash>` is a [`RunReport`](../../crates/aula-cloud-store/src/stored.rs), [serde JSON](README.md#the-rules). The part that ends the run writes it, and then writes its hash in the column `report` of `runs`. `state` says how the run ended.

| The run | What its report has |
| --- | --- |
| It did not pass | [Its errors](#the-errors-of-a-run) |
| Each run | The time of each step |
| It is of a build | The warnings of the check |

### The stored JSON

From aula v1, the type of a stored JSON gets only new fields that can be absent ([ADR 46](../adr/46-cloud-server.md#the-form-of-the-stored-json)). The rule is for the files of `reports/`, `sites/`, `texts/` and `plays/`, for `player/<aula version>.json`, for the lines of `logs/<hash>`, and for each type in them. Most of these types are also those of [the files of `aula build-cloud`](build-play.md#the-files-of-a-build). The rule holds for them there too, also when the contract number changes. No type of a page of the web app is in this JSON.

### The errors of a run

`errors` of the report of a run that did not pass is a list with one error or more, and `warnings` has the warnings of the check. An item of the two is a [`Finding`](../../crates/aula-contract/src/lib.rs), the type of the errors of `build.json`. A field that aula does not know is null or absent.

```json
{
  "errors": [
    {
      "video": "mortgage",
      "chapterNumber": 2,
      "message": "s.wait: duration must be a number above 0",
      "fix": "write the seconds of the wait in Manim, as s.wait(0.5)",
      "rule": "wait-bad-duration",
      "file": "mortgage/mostly-interest-at-first.ts",
      "line": 15
    }
  ]
}
```

| The run ended in | `errors` |
| --- | --- |
| The check | Each error, with the fields that aula knows. A type error is here, with its file and its line and with no video: many videos can import the file. |
| Another step, for example `npm ci` | One error with only `message`: the end of the output of the step |
| A stop | One error with only `message`: why |

The column `step` of `runs` has the step that ended the run. The errors of the check and those of the speech are of the step `build`. The server never reads an error from the text of the output.

## The states of a run

The column `state` of `runs` is a [`RunState`](../../crates/aula-cloud-rules/src/runs.rs).

| State | Ended | What it means | What a person does |
| --- | --- | --- | --- |
| `queued` | No | It waits for a place of `buildsAtOnce`. | |
| `running` | No | It has a place. | |
| `passed` | Yes | The run made its build or its download. | |
| `failed` | Yes | The video or the project is wrong. | A new commit fixes it. |
| `stopped` | Yes | A person or their agent stopped the run (`stopped_by`), or the install did: its server stopped, for example in a deploy or a crash, or the run came to a deadline. | They retry it. After a stop of the server, the first line of the error says if the next run starts by itself. |
