---
name: aula-video-improve
description: Continue, change or polish a narrated explainer video that exists in aula - run the text and picture reviews again at the target effort level, apply the findings and the polish, change the script or the pictures, and have the person watch it. Use when asked to finish, fix, change, raise to normal or full quality, or polish an aula video. To make a new video, use aula-video-new.
---

# Improve a video with aula

This skill continues, changes or polishes one video that exists. Read [METHOD.md](../../METHOD.md) first (`node_modules/@beff/aula-method/METHOD.md` in a project): it has the words, the roles, the effort levels, the commands, steps 1 to 9, the briefs and the loop limits. [RULES.md](../../RULES.md) has the rules, and [REVIEW.md](../../REVIEW.md) has the review rubric. When there is a project skill, read it first.

The skill keeps no state. It does not know which reviews ran before: it runs the reviews of the target level again, on the video as it is. A review is cheap and edits nothing.

## Step 0: start

1. Read the target effort level from the words of the person: "polish" and "full quality" are `full`, "a quick fix" is `draft`. With no such words, the level is `normal`. Refer to [Effort](../../METHOD.md#effort).
2. Run `aula check <video>`. When it prints `<video> has no index.ts`, the video does not exist: follow [aula-video-new](../aula-video-new/SKILL.md).
3. Fix each finding of `check`, as step 1 does for the texts and step 5 for the functions.

## A change of the script or the pictures

When the person asks for a change, make it first. The [Rewrites](../../METHOD.md#rewrites) table gives the edit and the steps to do again. Then do [the steps](#the-steps) only for the changed paragraphs: step 2 for each changed paragraph, and step 6 for each chapter whose pictures changed. A change of the words also goes through step 6, because the timing moved.

## The steps

Do these steps at the target level. With no change, do them on the whole video. After a change, do them only on the changed paragraphs and chapters:

1. Review the text (step 2) with the first-round brief, on the video as it is. Apply the findings (step 3), for the rounds of the level.
2. The text gate (step 4), when the text changed.
3. Animate each open move (step 5). A chapter with no open move goes to step 6 at once.
4. Review the pictures of each chapter (step 6), and apply the findings (step 7), for the rounds of the level. Then the review of the whole video, when the level has one.
5. Polish (step 8), when the level has it.
6. Watch (step 9).

A text finding on an animated paragraph is a rewrite: the [Rewrites](../../METHOD.md#rewrites) table gives what to do again. At the end, give the person the video and the open findings (refer to [Loop limits](../../METHOD.md#loop-limits)).
