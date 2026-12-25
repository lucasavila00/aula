# ADR 39. One function makes a build, and one queue owns its row

A push and Retry make a build, and Publish copies one. An error, a crash or a stop of the server must leave a commit that a person can retry.

## One function

A build is one row of the database, one result file and one function. The function makes the site, makes the audio that is not stored, and passes. It has no stored parts: a build that ends before it passes gives no links.

Retry creates a new build for the same commit when its newest build has ended, and runs the function from the start. It makes only what is not stored. The person who retries pays for one start. A failed retry leaves the links of the latest passed build intact.

**Retry** in the web app answers when the build has its row. The page then shows the running build, and loads its data again until the build ends. The tool `retry` answers when the build ends, because an agent waits for the result.

Publish copies the result of the passed build to the squash commit, which has the same tree. It runs no build.

## The first build of a commit

Git has the commit before the database has its build, so the server can lose the build in between. One function, `follow`, does what follows a push or a publish of one branch. It does it only when the head of the branch has no build, so each caller can call it again.

| Caller | When | The person of the build |
| --- | --- | --- |
| A push and a publish | Directly after git has the commit | The person who pushed or published |
| The start of the server | For each branch whose head has no build | The person with the email that git has. With no such person, there is no build, and the log says it. |
| Retry | When the head of a branch has no build | The person who retries |

One transaction writes the build and all that comes with it: the name of the draft, the closed comments, the keys of the videos and the row of the activity. So a commit has all of them or none, and two calls at the same time make one build.

An older commit that has no build gets none.

## The states

Only [the queue](../../crates/aula-cloud-server/src/builds.rs) writes the rows. Each change of a state says from which state it goes, so a late change does nothing.

| State | What happens next | Deadline |
| --- | --- | --- |
| accepted | The build goes in the queue, or it is refused at the hourly limit. | None |
| queued | It takes one slot of `buildsAtOnce`. | 60 minutes |
| running | It runs the function. | 60 minutes |

## The end

An ended build is passed, failed, refused or stopped. The result file is written one time, before the row ends. An ended row changes in one case only: its files are gone.

A server that stops leaves rows that are not ended. The next start ends them: a build with a result file gets the state of that result, and each other build is stopped. It also stops each build that passed and whose files are not in the volume `builds`. The server builds no commit again by itself: a person retries. It makes only [the first build](#the-first-build-of-a-commit) of a head that has none.
