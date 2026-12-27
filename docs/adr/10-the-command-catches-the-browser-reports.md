# ADR 10: Validate in the command and report playback failures in the browser

`aula check <chapter>` runs the selected chapter so a contributor can work while other chapters are incomplete. A whole video check covers their interactions. Diagnostics identify the video and chapter so the author can reproduce the failure.

`aula export` checks the video before writing the MP4. [`aula build`](../../crates/aula-runtime/src/checking/building.rs) checks the selected videos before writing the site. A failed check blocks publication of the whole site. Silently omitting a video would break its links. Warnings block output only when treated as errors.

For a plain site build a check failure gives a failing exit status. With `--for-server`, a check or thumbnail failure is a [structured build result](../contracts/build-play.md). The host reads that result even when the command exits successfully.

If a chapter fails during playback, the player shows the error for that video. Skipping a chapter would require an invented duration and would hide the defect. Other videos stay available.
