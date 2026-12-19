---
"@beff/aula-cloud": minor
---

aula-cloud now runs each build as a job and keeps a list of builds for each commit. A job has an id `<project>@<commit>/build/<n>`, where `n` counts from 1 for each commit. The newest build that passed is the current job of the commit: its site is the link of the commit, and `list` shows its links and step times, then one line for each other job (`build 1 failed: <first error line>`). The commit page lists the jobs of the commit, newest first; the page of a job is `/repositories/<project>/jobs/<commit>/<kind>/<n>` and shows its state, steps, times and errors. A new job of the same commit writes its own job objects at `jobs/<job id>.json`, `.snapshot.json` and `.diff.json` and its own site id, while R2 keeps one copy of the player files, hosted files and cues. There is no `running/` object: the step of a running job is its row in D1.

The `Builder` Durable Object is now `Job`, one instance per job id; `Publisher` holds the publish lock. A push event that Artifacts sends twice makes one job. A publish whose squash commit has the tree of the draft copies the draft's current build job to the squash commit without a Container; a merge builds the squash commit as a new job.

The D1 table `jobs` replaces `builds`, and the R2 keys of a build are under `jobs/`. Until aula v1 an install is disposable: delete the install and deploy it again for this release.
