---
name: aula-video
description: Make or change a narrated explainer video with aula - a new video from sources or a subject, the rest of a video that is not complete, or any feedback on a video that exists - fix some items, change the look, make the animation, the pictures or the script of a part again, or raise the quality with no specific request. To only find and save sources, use aula-video-research.
---

# Make or change a video with aula

**Goal**: the video says and shows what the sources support and what the person asks, and each part that the person did not reject stays as it is. When there is a project skill, read it first. [METHOD.md](../../METHOD.md) (`node_modules/@beff/aula-method/METHOD.md` in a project) has how to make each step and its check, the commands and the effort levels. [RULES.md](../../RULES.md) has the rules. [REVIEW.md](../../REVIEW.md) has the text review and the picture review.

When an `aula` command says that aula is out of date, update first (refer to [Update aula](../../METHOD.md#update-aula)). `aula check` tells where the video is: the count line gives the errors, the warnings, the open moves and the notes, and the last `next:` line gives the command to run. If a git command fails and the answer gives no fix, run it again after 30 seconds.

## The steps

The work on a video has five steps. Each one uses the result of the one before it:

| Step | Where the result is |
| --- | --- |
| 1. Sources | `notes/<video>/`, or the place that the project skill gives |
| 2. Plan | the `storyboard` header: the chapters, and the list of the objects that come back in the video |
| 3. Objects | an SVG file for each icon, a function for each object in `assets.ts` (or the kit), and `asset-examples.ts`, which `aula draw` draws as one picture |
| 4. Script and storyboard | each `paragraph` and `say`; each `metaphor`, `camera`, and the note and the timing of each `show` |
| 5. Animation | the function of each `show` |

The look (the theme, the initial voice, the music and the title, in the video module) is outside the steps. The theme of the method is `method` of `@beff/aula-method`, exported by the repository's `theme.ts` (named by its `aula.json`): it gives the rules of the method; the style values are in `m.theme`. Give the repository one when a new playlist or video has none. A repository can give `"warningsAreErrors": true` in its `aula.json` (refer to [Arguments](../../reference/cli.md#arguments)).

**The rule**: start at the earliest step that is missing or rejected, in the smallest part that holds the problem, and do each step after it in that part. Keep the result of each step before it. A new video starts with the sources, the plan and the objects. A video with open moves has its animation missing there. When a note or a move needs a new object, go back to step 3 for that object.

**The link of a video** (`linkId`, only when `aula.json` has `cloud`): never write a `linkId` by hand and never change it. `aula check` gives a new one for a video that has none: copy it. When you copy a video, take a new one ([The video](../../reference/api.md#the-video-aulavideo)).

**Layout of a new video**: write the video module at `<id>/index.ts`, in the folder named by its `id`, and each chapter module directly in that folder. Put the list of playlists and videos in the repository's `index.ts`. Code that two or more videos use goes in `shared/`. A video imports only its own folder, `shared/` and packages. Name each code file (`.ts`, `.js` and the like) in `kebab-case`. `aula check` warns `repository-layout`, `repository-import` and `file-names` for a module, an import or a name outside this layout ([Repository layout](../../reference/cli.md#repository-layout)).

Each step has one check, before the next step starts (refer to [Make each step](../../METHOD.md#make-each-step)). A failed check sends its findings back to the agent that did the step, and a finding goes to the step that it rejects (refer to [Checks and findings](../../METHOD.md#checks-and-findings)).

## Read the request

Find two answers in the words of the person:

- **Where**: some items, a paragraph, a chapter or the whole video. The person points with words they heard, a heading, or a time in the video. `aula timeline` prints each item with its second. When the words do not give the "where", ask the person.
- **Which step**: the latest step that is wrong, from this table. Each step further back makes more again and loses work that the person did not reject. A step not far enough back patches a defect that the next check finds again in another item.

| The person rejects | Make again | Keep | Cost |
| --- | --- | --- | --- |
| Some items | those items, with the checks of [Rewrites](../../METHOD.md#rewrites) | the rest | lowest |
| An object | that object, in step 3 | the rest, also the script and the moves | low: a preview of each chapter that shows it |
| The look | the video module | the rest | low: the pictures are drawn again |
| The animation, and keeps the notes | the animation | the rest | medium: the picture review of each chapter is most of the time of a video |
| The pictures | the storyboard and the animation, and the objects that do not show the idea | the sources, the chapters and the spoken words | medium, plus the text review of the new notes |
| The script | the plan and each step after it | the sources, and each object that the new plan also has | high |
| The research | everything | nothing | highest |

A picture change reaches past its paragraph: the later paragraphs of the chapter start from the picture that it leaves.

"Redo the animation" or "redo the pictures" rejects the storyboard, unless the person says to keep the notes: a bad visual idea is the usual cause of bad pictures. With no specific change ("make it better", "polish it"), the checks of the steps give the items to fix. "Finish it" or "continue it" is a video with missing steps.

**Sources**: use the sources that the request gives, or the files of `notes/<video>/`. When the request gives none and `notes/<video>/` has no file, or a change adds content that no source supports, follow [aula-video-research](../aula-video-research/SKILL.md) for that content first, and then continue with no stop.

**Effort**: "quick", "fast" or "a draft" is `fast`: finish fast, and give the polish findings to the person. "Thorough" or "best quality" is `thorough`. Otherwise `standard`: use the time that the checks need (refer to [Effort](../../METHOD.md#effort)).

## Make a step again

Delete the rejected part and what the later steps made from it in the "where" before you make them again, and do not read their old version or its preview pictures. An agent that reads the old version makes a small variation of it, and the person asked for a new one. Give the person's words to the agent that makes the new version, so that it does not repeat the defect.

A kept script keeps each spoken word. A new storyboard can split a `say` at a word, or join two `say` items of one paragraph, to time a move. When a sentence does not fit the new pictures ("on the left", "this gap"), change the layout, not the words (Scripts 7). When no layout fits, give the sentence to the person as an open item.

## When a new agent pays off

- A check needs a context that did not do the work: the agent that did it reads what it meant, not what is there.
- The pictures of a chapter fill a context: `aula preview` writes about 10 contact sheets for each minute of a chapter.
- Chapters are independent after the objects and the storyboard, so they can be animated in parallel.

[When a new agent pays off](../../METHOD.md#when-a-new-agent-pays-off) gives what a brief has.

## Done

- The video does what the person asked: each item of the request, checked against the person's words, is done or listed as open.
- Each kept part is the same as in git before the change. For a kept script: the joined `say` texts of each paragraph.
- Each step that was done passed its check, or its open findings are listed for the person.
- `aula check` has no error and no open move (and, with `warningsAreErrors`, no warning; refer to [Arguments](../../reference/cli.md#arguments)).
- The person has the video: the link of the site on their computer, or the MP4 of `aula export` in Claude chat or a cloud session (refer to [Watch](../../METHOD.md#watch)), and, after a research, the source files and the gaps.
