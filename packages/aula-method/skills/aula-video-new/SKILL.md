---
name: aula-video-new
description: Make a new narrated explainer video with aula - find the sources when the request gives none (with aula-video-research), write the script and the storyboard, review them, animate each move, review the pictures, polish, and have the person watch it. Use when asked to make a new aula video, from sources or from a subject only, at a fast, standard or thorough effort level. To change a video that exists, use aula-video-edit. To polish or continue it, use aula-video-polish.
---

# Make a new video with aula

This skill makes one new video, from step 0 to step 9. When there is a project skill, read it first. Then read [METHOD.md](../../METHOD.md) (`node_modules/@beff/aula-method/METHOD.md` in a project): it has the shared steps and links to the rules and the review rubric.

## Step 0: start

1. Read the effort level from the words of the person: "quick", "fast" or "a draft" is `fast`; "thorough", "full quality" or "best quality" is `thorough`. With no such words, the level is `standard`. Refer to [Effort](../../METHOD.md#effort).
2. If the repository has no `package.json` with the aula packages, set it up first. Refer to [Set up a repository](../../METHOD.md#set-up-a-repository).
3. Run `aula check <video>`. When it prints `<video> has no index.ts`, continue at step 1. When the video exists, follow [aula-video-polish](../aula-video-polish/SKILL.md).
4. Find the sources. `notes/<video>/` is the place of the sources, if the project skill gives no other place.

   | The request | What the skill does |
   | --- | --- |
   | It gives sources: files, a folder, a repository, links or a pasted text | Use them. No research. Save a pasted text as a file in `notes/<video>/`, so that the reviewer can read it. |
   | It gives no sources, and `notes/<video>/` has files | Use these files. This is the research that ran in advance. No new research. |
   | It gives no sources, and `notes/<video>/` has no file | Follow [aula-video-research](../aula-video-research/SKILL.md) first. Then continue at step 1 with `notes/<video>/`. Do not stop between the two. |
   | It gives sources and also asks for research ("use my notes, and research the history") | Follow [aula-video-research](../aula-video-research/SKILL.md) for the part that the person names. Then use both. |

## The steps

Do steps 1 to 9 of METHOD.md, in order, at the effort level of step 0:

1. Write (step 1).
2. Review the text (step 2), and apply the findings (step 3), for the rounds of the level.
3. The text gate (step 4).
4. Animate each chapter (step 5).
5. Review the pictures of each chapter (step 6), and apply the blocking and polish findings (step 7), for the rounds of the level. Then the review of the whole video, when the level has one, and step 7 for its findings.
6. Watch (step 9). A change that the person asks for at step 9 follows [aula-video-edit](../aula-video-edit/SKILL.md).

At the end, give the person the video, the source files and the gaps of the research, and the open findings (refer to [Loop limits](../../METHOD.md#loop-limits)). To raise the video to a higher level later, the person asks for aula-video-polish.
