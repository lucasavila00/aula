---
name: aula-video-new
description: Make a new narrated explainer video with aula - write the script and the storyboard, review them, animate each move, review the pictures, polish, and have the person watch it. Use when asked to make a new aula video, at a draft, normal or full effort level. To continue, change or polish a video that exists, use aula-video-improve.
---

# Make a new video with aula

This skill makes one new video, from step 0 to step 9. Read [METHOD.md](../../METHOD.md) first (`node_modules/@beff/aula-method/METHOD.md` in a project): it has the words, the roles, the effort levels, the commands, steps 1 to 9, the briefs and the loop limits. [RULES.md](../../RULES.md) has the rules, and [REVIEW.md](../../REVIEW.md) has the review rubric. When there is a project skill, read it first.

## Step 0: start

1. Read the effort level from the words of the person: "a quick draft" is `draft`, "full quality" is `full`. With no such words, the level is `normal`. Refer to [Effort](../../METHOD.md#effort).
2. If the repository has no `package.json` with the aula packages, set it up first. Refer to [Set up a repository](../../METHOD.md#set-up-a-repository).
3. Run `aula check <video>`. When it prints `<video> has no index.ts`, continue at step 1. When the video exists, this is the job of [aula-video-improve](../aula-video-improve/SKILL.md): follow it.

## The steps

Do steps 1 to 9 of METHOD.md, in order, at the effort level of step 0:

1. Write (step 1).
2. Review the text (step 2), and apply the findings (step 3), for the rounds of the level.
3. The text gate (step 4).
4. Animate each chapter (step 5).
5. Review the pictures of each chapter (step 6), and apply the findings (step 7), for the rounds of the level. Then the review of the whole video, when the level has one.
6. Polish (step 8), when the level has it.
7. Watch (step 9).

Each chapter goes to its next step when its agent finishes. At the end, give the person the video and the open findings (refer to [Loop limits](../../METHOD.md#loop-limits)). To raise the video to a higher level later, the person asks for aula-video-improve.
