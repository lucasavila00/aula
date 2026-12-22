# ADR 39. One function makes a build, and one owner writes it

A push, Retry and Publish can all make a build. A lost event, a deploy or an alarm during a write must leave a commit that a person can retry.

## One function

A build is one row in D1, one result file in R2 and one function in one Container. The function makes the site, makes the audio that R2 does not have, and passes. It has no stored parts: a build that ends before it passes gives no links.

Retry creates a new build for the same commit when its newest build has ended, and runs the function from the start. It makes only what R2 does not have. The person who retries pays for one start. A failed retry leaves the links of the latest passed build intact.

Publish copies the result of the passed build to the squash commit, which has the same tree. It starts no Container.

## Ownership and deadlines

Only the `Builder` Durable Object of a build writes its row, but the row of a publish, which the `Publisher` inserts passed. The proxy calls `accept` when Git accepts a push. The `Build` workflow and Retry call `accept`, then `run`.

The owner writes a hold with an alarm before creating an active row. It checks the hold each minute. A missing run after a restart or an expired deadline stops the build. The owner stops its Container and releases the slot even when a deploy interrupted the run.

| State | Deadline | Transition |
| --- | --- | --- |
| accepted | 2 minutes | Queue the run, or refuse it at the hourly limit. |
| queued | 60 minutes | Take one slot of `buildsAtOnce`. |
| running | 60 minutes | Run the function. |

## The end

An ended build is passed, failed, refused or stopped. The result goes to R2 once before D1 records the end. On interruption the alarm uses an existing result. A late write cannot change an ended row.

When the result is in R2, the owner ends the row, releases the slot and then stops the Container. The row, the links and the slot are final before the Container stops. The hold stays until the Container stops, so an interruption leaves none.
