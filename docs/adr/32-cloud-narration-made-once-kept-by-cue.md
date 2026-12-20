# ADR 32: Cloud narration is made once, by the build, and kept by cue

## Decision

aula-cloud has one voice of its own for each language: `cloud-aura2/pandora` (`en`), `cloud-aura2/aquila` (`es`) and `cloud-gemini/kore` (`pt-BR`), in the voice registry of aula. Cloudflare AI speaks it, with the model of the language (one table in the Worker: the voice, the model and the speaker of each language), through the `AI` binding of the install's Cloudflare account.

- **The build makes it.** The build of a commit makes each finished cue of the cloud voice: its samples and its word times (the warp of [ADR 03](03-voices.md) against the default voice of the language). The player only reads cues. A play makes no AI call and runs no voice.
- **One cache, kept by cue key.** A finished cue is kept in R2 at `cues/<sha256 of the cue key>`. The cue key is the key of the Node cue cache (`<cache>/cues/`): the voice, the language, the words, the text, the sentences, the pause, and the build of aula's cue code. One function makes the hash for both. A cue is made once for the whole install: a commit that changes a few cues makes only those cues.
- **Kept forever.** A cue in R2 is never changed or deleted, and its file is `immutable`. A changed voice, text or cue code is a new key, so a new file.
- **Only a build spends.** Only a push starts a build, so only people who can push make AI calls. A play of a cue that R2 does not have is a 404, and that is a defect of the build.
- **No fallback.** A failed AI call fails the build at the step `narration`. No other voice speaks in its place.
- **The build names it.** The page data of the site has the voice id (`narrator`). The player offers it and starts with it, and "Use recommended" gives it. A voice that the viewer picked stays. The player does not guess the voice from other data.
- **Only on aula-cloud.** A plain `aula site`, `aula web` and `aula export` do not have the cloud voices. `aula site --narration` narrates with the voice of that install.

## Why

An AI model does not give the same samples on each call, and ADR 03 requires the same output on each run. A cue made once and kept forever gives each viewer the same bytes. It also pays for each cue one time.

A cache by cue, and not by video, makes an edit cheap: the cost and the time of a build follow what changed. The key of the Node cache already says when two cues give the same narration, so the cloud uses it and does not make a second rule.

The build, and not the first play, makes the cues: the player plays only what a build made, so every cue is there before the first play. A reader then never waits for a model, and a reader can never make the company pay.

Many small immutable files are cheap to read: the player gets the first cue to start and the next ones while it plays, over one HTTP/2 connection, and the edge caches each file.

## Consequences

- The cloud voice breaks two rules of ADR 03 for itself only: it does not give the same output on each call (the cache gives the same output on each play), and it does not run as a task of the worker pool in the browser.
- R2 grows with each new cue. Nothing deletes old cues before v1 ([ADR 27](27-cloud-reset-before-v1.md)).
- The model and the speaker of the language are in the cue key. A new pick in the table takes effect at the next build of each commit.
