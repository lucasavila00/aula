---
name: aula-video-polish
description: Raise the quality of a narrated explainer video that exists in aula, with no specific change request - run the text and picture reviews on the video as it is, apply their findings, animate the moves that are still open, and have the person watch it. Use when asked to polish, finish or continue an aula video, or to raise it to standard or thorough quality. For a specific change, use aula-video-edit. To make a new video, use aula-video-new.
---

# Polish a video with aula

This skill raises the quality of one video that exists, with no specific change request. A video with open moves also comes here. When there is a project skill, read it first. Then read [METHOD.md](../../METHOD.md) (`node_modules/@beff/aula-method/METHOD.md` in a project): it has the shared steps and links to the rules and the review rubric.

The skill does not know which reviews ran before. It runs the reviews of the target level again, on the video as it is.

## Step 0: start

1. Read the target effort level from the words of the person: "quick", "fast" or "a draft" is `fast`; "thorough", "full quality" or "best quality" is `thorough`. With no such words, the level is `standard`. Refer to [Effort](../../METHOD.md#effort).
2. Run `aula check <video>`. When it prints `<video> has no index.ts`, the video does not exist: follow [aula-video-new](../aula-video-new/SKILL.md).
3. Fix each finding of `check`, as step 1 does for the texts and step 5 for the functions.

## The steps

Do these steps at the target level, on the full video. When the person names chapters ("polish chapter 3"), do them on those chapters only, with no review of the whole video.

1. Review the text (step 2), on the video as it is. Apply the findings (step 3), for the rounds of the level.
2. The text gate (step 4), when the text changed.
3. Animate each open move (step 5). A chapter with no open move goes to step 6 at once.
4. Review the pictures of each chapter (step 6), and apply the blocking and polish findings (step 7), for the rounds of the level. Then the review of the whole video, when the level has one, and step 7 for its findings.
5. Watch (step 9). A change that the person asks for at step 9 follows [aula-video-edit](../aula-video-edit/SKILL.md).

## The exit

Each review of the level gave `PASS` or findings. Steps 3, 5 and 7 ended on their exits in METHOD.md (`aula check`, `aula timeline`, `aula preview`, and one line for each opened sheet).

At the end, give the person the video and the open findings (refer to [Loop limits](../../METHOD.md#loop-limits)).

## Do not

- Do not make a change that no finding asks for. The reviews give the changes.
- Do not add content: a new chapter, a new claim or a new idea. That is a request for aula-video-edit.
- Do not write the script again. A finding that needs a new script for a chapter goes to the person as an open finding.
