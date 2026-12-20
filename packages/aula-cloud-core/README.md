# aula-cloud-core

The data of aula-cloud's web pages and chat cards, the finished cues of the cloud voice, and the link formats that the Worker, the web app and the player share. It has no I/O, no React and no Worker API. Its layer is `core`: it imports no other workspace package.

| File | Contents |
| --- | --- |
| `src/pages.ts` | `Check`, `Video`, `Series`, `RepositoryRow`, `Published`, `BranchRow` (including the link of its first video), `DraftState`, `Changes` and its videos and script lines (`changesLine`), `VersionRow`, `CommitRow`, `CommitDetail`, `BranchVideo`, `CodeLocation`, `JobKind`, `JobState`, `JobRow`, `DeploymentRow`, `JobStep`, `JobDetail`, the props of each page including `Deployments` and `RepositoryDeployments`, the older-aula warning (`behindWarning`, `behindListLine`), and the link formats (`repositoryUrl`, `branchUrl`, `deploymentsUrl`, `draftsUrl`, `historyUrl`, `versionUrl`, `commitsUrl`, `commitUrl`, `jobUrl`, `retryJobUrl`, `codeUrl`, `splitCodePath`, `videoLinks`), and the `retryable` prop of the commit and job pages. The web app URLs use `/projects/`, `/drafts/`, `/builds/`, `/deployments/` and `/repositories/<project>/jobs/`; `retryJobUrl` is the POST action of Retry. |
| `src/version.ts` | `Version`: a commit of `main` (ADR 31). `versionMessage` writes its message (the title and the trailers), `parseVersion` reads it back or refuses it, and `versionsOf` numbers the first-parent log of `main`. |
| `src/diff.ts` | `Snapshot` and its items, chapters and videos, and `Diff` and its videos and chapters. The Worker makes a diff on demand from two snapshots. |
| `src/card.ts` | `Card`, the data of one card of the tool `show` (the title, project, draft or published, and link), and `cardLine`. |
| `src/limits.ts` | The limits of an install (`LimitsOf`, `Limits`), the var of the Worker of each (`LIMIT_VARS`, `limitsOf`), and the check of a limit (`isLimit`: a whole number of 1 or more). |
| `src/parsers.ts` | `CloudVoiceJson` (the voice, build and cue hashes of the finished cues of the cloud voice of a site), `AulaBuildJson` and its errors and times, `NarrationCuesRequest` and `NarrationCuesAnswer` of contract 1, and their Beff parsers (`Parsers`). |
| `src/index.ts` | The package entry: every type and helper above. |

`aula-cloud-worker` uses it for the limits, the props that it sends, the cards that it returns, the `CloudVoiceJson` that it writes for a site and each narration request; `@beff/aula-cloud` uses it for the limits of `aula-cloud.jsonc`; `@beff/aula-cli` uses it for the metadata file and the narration answers of `aula build`; `aula-cloud-client` uses it for the pages and the card view; `aula-player` reads `CloudVoiceJson` with its parser. The shared types make a wrong prop a type error in both.
