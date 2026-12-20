# ADR 10: Node catches the defects of a video; the browser reports them

## Decision

Node catches every defect of a video: `aula check`, the bundling and the build. A defect is caught there, before a person watches the video. `aula check <chapter>` reads and runs only the chapters it names (#1535). When a video is made by subagents, each one writes one chapter, and with this check it checks only its own work. A half-written chapter of another subagent does not stop it. When a chapter's code throws, the diagnostic starts with `video <id>, chapter <number>: `, with the number that `aula check <chapter>` takes and the chapter list shows (0 is the title card), so the error says where it is.

The browser player is for a person who watches the whole video. It never plays one chapter, and it assumes that the video is valid. If a video still fails in `aula web` (a chapter that does not read or does not draw), the page shows its errors clearly: the diagnostics of every chapter that fails, each with its prefix. It does nothing more. There is no recovery, no placeholder and no play of the other chapters. The other videos of the repository keep working.

A build does not finish with something that fails. Every command that builds output (`aula site`, `aula export`) first runs the checks of `aula check` on what it builds, with the same function (`checkModel` of aula-video, and `warningsAreErrors` applies). An error means no output: the command prints the diagnostics as `aula check` prints them and exits with 1. A warning prints and does not stop it. When a chapter of any video fails, `aula site` writes no site: it writes no file in the output folder, prints every diagnostic with its prefix, and exits with 1.

## Why

The person who watches a video is not the one who fixes it. The agent that makes the video fixes it, and it runs in Node: it reads the diagnostics of `aula check` at their lines. So the place to find a defect is Node, before anyone watches. The browser only has to say clearly that the video is broken.

## Rejected: play the video around a failed chapter

We rejected a player that plays the other chapters of a video and gives a failed chapter a fixed length that shows its error. It needs per-chapter state in the build, a placeholder length, rules for the wait before a failed chapter, and error display that follows the position. That is a lot of code and a lot of states to test, for a case that should not happen: Node catches the defect first, and a broken video is not something to watch.

## Rejected: a site without the broken video

We rejected an `aula site` that leaves out a broken video and writes the others. A build that finishes hides the failure: a published site would lose a video with no failed step to show it. The defect is fixed in Node, and the site is built again.

## Consequences

- A check of one chapter does not run the code of the others. The check of the whole video is the gate, and CI runs it.
- The build of the player has one error state for each video. It does not throw and it does not hang on a broken chapter.
- A new kind of defect gets a check in Node, not a recovery in the browser.
- `aula site` writes a whole site or nothing: an older site in the output folder stays as it was.
- A plain `aula site` draws no thumbnail. `aula check` draws each one and finds a thumbnail that throws. `aula site --thumbnails` draws a PNG of each video for aula-cloud.
