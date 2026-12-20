# ADR 39. A Pipeline owns the build of a commit

A push, Retry and Publish can all start work. A lost event, a deploy or an alarm during a write must leave a commit that a person can retry.

## Ownership and deadlines

Only the Pipeline Durable Object writes its pipeline and step rows. The proxy calls `accept` before a push and the Build workflow calls `run` after the push. Retry calls `start` on a new Pipeline. Publish calls a Pipeline to build a merge or copy a passed pipeline for the same tree.

The owner writes a hold with an alarm before creating an active row. It checks the hold each minute. A missing run after a restart or an expired deadline stops the pipeline. The owner stops its Container and releases the slot even when a deploy interrupted the run.

| State | Deadline | Transition |
| --- | --- | --- |
| accepted | 2 minutes | Queue the run, or refuse it at the hourly limit. |
| queued | 60 minutes | Take one slot of `buildsAtOnce`. |
| running | 60 minutes per step | Run site, then narration, in the same slot. |

## Ordered steps

A step starts waiting. One step at a time can run. It records its input, start, end, result and error. The site step takes the commit. Narration takes the site result. A failed or stopped step ends the pipeline with its error. A pipeline passes only after both steps pass. Only a passed pipeline gives links.

Each result goes to R2 once before D1 records its end. On interruption the alarm uses an existing result. A late write cannot change an ended row. An ended pipeline is passed, failed, refused or stopped.

## Retry

Retry creates a new pipeline for the same commit when its newest pipeline has ended. The person who retries pays for one start. The new pipeline copies the passed steps before the first incomplete step. An explicit start at site runs both steps. A start at narration requires a passed site. Retrying a passed build starts at site by default. A failed retry leaves the links of the latest passed build intact.
