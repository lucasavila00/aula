---
name: aula-video-edit
description: Apply specific changes to a narrated explainer video that exists in aula - change words, notes, pictures, animations, paragraphs or chapters, or apply a list of review findings, then do only the checks that these changes need. Use when asked to change, fix, correct, add, remove or move something in an aula video. With no specific change, use aula-video-polish. To make a new video, use aula-video-new.
---

# Edit a video with aula

This skill makes the changes that the person asks for in one video that exists, and nothing more. When there is a project skill, read it first. Then read [METHOD.md](../../METHOD.md) (`node_modules/@beff/aula-method/METHOD.md` in a project): it has the shared steps and links to the rules and the review rubric.

## Step 0: start

1. Run `aula check <video>`. When it prints `<video> has no index.ts`, the video does not exist: follow [aula-video-new](../aula-video-new/SKILL.md).
2. Write the list of the changes that the person asked for. When the request names no change ("make it better"), follow [aula-video-polish](../aula-video-polish/SKILL.md).
3. When a change adds content, and the request and `notes/<video>/` give no source for it, follow [aula-video-research](../aula-video-research/SKILL.md) for that content first. A change of words, pictures or order needs no research.

## The steps

1. Make each change. For a change of the script or the pictures, the [Rewrites](../../METHOD.md#rewrites) table gives the edit and the steps to do again. For a review finding, the table [Where a finding goes](../../METHOD.md#where-a-finding-goes) gives the step (step 3 or step 7).
2. Do the steps that the table names (steps 2, 5 and 6), only on the paragraphs and chapters that it names. The rounds are those of the `fast` row of the [Effort](../../METHOD.md#effort) table: one round of each review, no review of the whole video. This skill reads no effort level from the request.
3. Apply the findings of these reviews that are about the changed rows (step 3 or step 7). No review follows.
4. Watch (step 9). A change that the person asks for at step 9 starts this skill again.

## The exit

The exits of the steps that ran, as METHOD.md gives them: the count line of `aula check <video>` has no error, and each changed row has no finding in `aula timeline`. For each changed move, the report has one line for each contact sheet that the agent opened after the last `aula preview`. Each review that ran gave `PASS` or findings.

At the end, give the person the video, each requested change as done or not done, and the open findings (refer to [Loop limits](../../METHOD.md#loop-limits)).

## Do not

- Do not change a row, a chapter or the kit that the request does not name. One exception: an edit that the Rewrites table requires, for example the note of a move that now shows something else.
- Do not start a review that the Rewrites table does not name, or a second round.
- Do not fix a finding about a row that this skill did not change. This includes a finding of `aula check` that was there before. Report each one as an open finding. The person can then ask for aula-video-polish.
