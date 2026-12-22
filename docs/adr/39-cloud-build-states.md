# ADR 39. One function makes a build, and one queue owns its row

A push and Retry make a build, and Publish copies one. A crash or a stop of the server must leave a commit that a person can retry.

## One function

A build is one row of the database, one result file and one function. The function makes the site, makes the audio that is not stored, and passes. It has no stored parts: a build that ends before it passes gives no links.

Retry creates a new build for the same commit when its newest build has ended, and runs the function from the start. It makes only what is not stored. The person who retries pays for one start. A failed retry leaves the links of the latest passed build intact.

Publish copies the result of the passed build to the squash commit, which has the same tree. It runs no build.

## The states

Only [the queue](../../crates/aula-cloud-server/src/builds.rs) writes the rows. Each change of a state says from which state it goes, so a late change does nothing.

| State | What happens next | Deadline |
| --- | --- | --- |
| accepted | The build goes in the queue, or it is refused at the hourly limit. | None |
| queued | It takes one slot of `buildsAtOnce`. | 60 minutes |
| running | It runs the function. | 60 minutes |

## The end

An ended build is passed, failed, refused or stopped. The result file is written one time, before the row ends. An ended row changes in one case only: its files are gone.

A server that stops leaves rows that are not ended. The next start ends them: a build with a result file gets the state of that result, and each other build is stopped. It also stops each build that passed and whose files are not in the volume `builds`. The server makes no build by itself: a person retries. There are no automatic retries.
