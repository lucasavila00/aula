---
name: aula-video-improve
description: Continue, change or polish a narrated explainer video that exists in aula - run the text and picture reviews again at the target effort level, apply the findings and the polish, change the script or the pictures, and have the person watch it. Use when asked to finish, fix, change, raise to normal or full quality, or polish an aula video. To make a new video, use aula-video-new.
---

# Improve a video with aula

This skill continues, changes or polishes one video that exists. When there is a project skill, read it first. Then read [METHOD.md](../../METHOD.md) (`node_modules/@beff/aula-method/METHOD.md` in a project): it has the shared steps and links to the rules and the review rubric.

The skill does not know which reviews ran before. It runs the reviews of the target level again, on the video as it is.

## Step 0: start

1. Read the target effort level from the words of the person: "polish" and "full quality" are `full`, "a quick fix" is `draft`. With no such words, the level is `normal`. Refer to [Effort](../../METHOD.md#effort).
2. Run `aula check <video>`. When it prints `<video> has no index.ts`, the video does not exist: follow [aula-video-new](../aula-video-new/SKILL.md).
3. Fix each finding of `check`, as step 1 does for the texts and step 5 for the functions.

## A change of the script or the pictures

When the person asks for a change, make it first. The [Rewrites](../../METHOD.md#rewrites) table gives the edit and the steps to do again. A text finding on an animated paragraph is also a rewrite.

## The steps

Do these steps at the target level: on the whole video when there is no change, else only on the paragraphs and chapters that the Rewrites table names.

1. Review the text (step 2) with the first-round brief, on the video as it is. Apply the findings (step 3), for the rounds of the level.
2. The text gate (step 4), when the text changed.
3. Animate each open move (step 5). A chapter with no open move goes to step 6 at once.
4. Review the pictures of each chapter (step 6), and apply the blocking and polish findings (step 7), for the rounds of the level. Then the review of the whole video, when the level has one, and step 7 for its findings.
5. Watch (step 9).

At the end, give the person the video and the open findings (refer to [Loop limits](../../METHOD.md#loop-limits)).
