---
"@beff/aula-cloud": minor
---

The history of a project is `main` in git (ADR 31). Each **Publish** adds one squash commit to `main`, with the previous `main` as its only parent. Its message is a version: a title, then the trailers `Draft`, `Source`, `Published-by`, `Aula` and one `Squashed` line for each commit of the draft. A later publish of the same draft adds only what is new since its last publish.

- A project has a **History** tab: each version, who published it, and what it changed from the version before it (the videos, the chapters and the script lines; the code diff in developer mode). A draft page shows the same changes against the newest version that it has.
- **Publish** is the accept: the separate **Approve** and **Ask for changes** are gone. The MCP tool `publish` takes the draft, its commit and an optional title.
- Git is append-only. A force push, a push that deletes a ref, and a push of other history to a taken draft name are refused. **Close** replaces the delete of a draft. Publish and Close keep a copy of the draft in `refs/archive/<draft>/`. The **Drafts** tab filters the drafts: Open, Published, Closed, All.
- Name a draft with your name, what it changes and the date: `lucas-video-01-edit-1219`.
- The Deployments pages are gone: the History tab replaces them.

An install gets a second KV namespace, `CACHE`: the cache of git. The first deploy makes it. The D1 tables `deployments`, `verdicts` and `heads` are no longer used; delete and deploy an install again (ADR 27).
