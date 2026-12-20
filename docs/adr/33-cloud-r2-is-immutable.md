# ADR 33: The R2 of aula-cloud is immutable

## Decision

aula-cloud writes each R2 object one time and never changes or deletes it. R2 is append-only, as git is ([ADR 31](31-cloud-git-is-the-only-ledger.md)).

- **A key names its content.** The key of an object comes from what made it: the SHA-256 of its bytes, of its key fields (a cue: `cues/<sha256 of the cue key>`, [ADR 32](32-cloud-narration-made-once-kept-by-cue.md)), or the pipeline that made it (the result and snapshot of a pipeline at `pipelines/<pipeline id>.json` and `.snapshot.json`, and the site and the MP4 of a build). Two different contents never get the same key. A second pipeline of the same commit writes its own objects: its keys include the pipeline id.
- **One key for each kind of file.** The first folder of a path in a site gives its kind, and its R2 key:

| Kind | R2 key | What it is |
| --- | --- | --- |
| npm | `npm/blobs/<sha256>` | One file of `aula-npm/`, by the SHA-256 of its bytes that the Worker computes. |
| npm | `npm/<player id>.json` | A player: the path of each of its files in `aula-npm/`, with its SHA-256, size and type. The player id is the SHA-256 of the lines `<sha256>  <path>` of its files, sorted by path (the output of `sha256sum`). A site record names its player id. |
| CDN | `cdn/<key>` | A file of aula's CDN, at its key (ADR 38), with its SHA-256. |
| User content | `sites/<site>.tar`, `sites/<site>.json` | Every other file of the site, and its record. |
- **A write never replaces.** aula-cloud writes with a condition that fails when the key exists (`If-None-Match: *`). A key that is already there is not written again. For content that a step makes the same each time (a site, a bundle), a key that is there with other content is a defect of the key, and the step fails. For content that is not the same each time (the audio of an AI model), the first write wins: a second write of the same key keeps the first object, and every reader gets that one.
- **Nothing deletes.** No code path deletes an R2 object: not an archive of a project, not a close of a draft, not a new build. The only exception is a reset of an install before v1 ([ADR 27](27-cloud-reset-before-v1.md)).
- **Served as immutable.** Each object is served with `Cache-Control: private, max-age=31536000, immutable` behind the access check of its origin, and with `public` on the public paths (`aula-npm/` and `aula-cdn/`, ADR 25). A browser and the edge cache keep it with no revalidation.
- **The current state is not in R2.** What changes (the head of a branch, the newest version, the pipeline of a commit and its step) is in git, its cache and the D1 pipeline row ([ADR 31](31-cloud-git-is-the-only-ledger.md)). R2 holds only the objects that a state points to. There is no `running/` key: the step of a running pipeline is its row.

## Why

An object that never changes can be cached anywhere, forever, with no check. Every link to an old commit, an old cue or an old MP4 keeps working, as every commit id of git does.

A key from the content makes a cache safe: the same cue or chapter in two commits is one object, made once. An overwrite could make a cached copy and R2 disagree, and then a viewer could see two versions of one link.

No delete means no code that decides what is still in use, and no broken link after it decides wrongly.

## Consequences

- R2 grows with each new object. Storage is cheap next to the work that made each object. A clean-up of objects that nothing points to is a decision for after v1.
- A change of how an object is made (a new encoder setting, a new cue code) must change its key, so a new object is written. The key fields of each kind of object include the build of the code that made it.
- A test checks that a second pipeline of the same commit writes no content key again (it has its own site id and pipeline keys), and that no route deletes from R2.
