---
"@beff/aula-cli": patch
---

The web app has a narrator setting, **Narrator**, at the bottom of the sidebar. It lists the narrators that this browser and this build can run: Kokoro through the narration API of `aula web` (MLX or the CPU), and Kokoro on WebGPU in the browser. Each narrator shows its state: what it needs before its first speech, the step while it loads, then "Ready.".

- The default is the first narrator that runs: the server in `aula web`, WebGPU in the Pages build. A person who does not open the setting gets the same narrator as before.
- The page keeps the choice in the browser. A new choice narrates the video on show again with the new narrator, after the current cue. A cue that the chosen narrator spoke before is not narrated again.
- When the chosen narrator is not the reference narrator of `aula check`, the page says that the pacing can differ a little from `aula check`.
- `startApp(window, narrator, files)` is now `startApp(window, { server }, files)`. A new narrator is one entry in `NARRATORS` (`packages/aula-app/src/narrator/options.ts`).
