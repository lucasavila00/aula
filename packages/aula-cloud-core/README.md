# aula-cloud-core

The data of aula-cloud's web pages and chat cards, and the link formats that the Worker and the web app share. It has no I/O, no React and no Worker API. Its layer is `core`: it imports no other package.

| File | Contents |
| --- | --- |
| `src/pages.ts` | `Check`, `Video`, `Series`, `RepositoryRow`, `Published`, `BranchRow`, `DraftState`, `Changes` and its videos and script lines (`changesLine`), `VersionRow`, `CommitRow`, `CommitDetail`, `BranchVideo`, `CodeLocation`, the props of each page, the older-aula warning (`behindWarning`, `behindListLine`), and the link formats (`repositoryUrl`, `branchUrl`, `draftsUrl`, `historyUrl`, `versionUrl`, `commitsUrl`, `commitUrl`, `buildUrl`, `codeUrl`, `splitCodePath`, `videoLinks`). The web app URLs use `/projects/` and `/drafts/`. |
| `src/version.ts` | `Version`: a commit of `main` (ADR 31). `versionMessage` writes its message (the title and the trailers), `parseVersion` reads it back or refuses it, and `versionsOf` numbers the first-parent log of `main`. |
| `src/diff.ts` | `Snapshot` and its items, chapters and videos, `Diff` and its videos and chapters, and `StoredDiff` with its base commit. |
| `src/card.ts` | `Card`, the data of one card of the tool `show` (the title, project, draft or published, and link), and `cardLine`. |
| `src/index.ts` | The package entry: every type and helper above. |

`aula-cloud-worker` uses it for the props that it sends and the cards that it returns; `aula-cloud-client` uses it for the pages and the card view. The shared types make a wrong prop a type error in both.
