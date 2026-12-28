---
"@beff/aula": patch
"@beff/aula-cli": patch
"@beff/aula-method": patch
---

aula-cloud: a build and a download have a number that stays, and each try to make one is a run with its own number and its own log.

**Before:** A second try of a commit was another build. A second try of an MP4 file was another file, with another id. An agent could not stop the work or read its log. A publish wrote a copy of the build of the draft.

**Now:** A commit has one build, and equal requests for an MP4 file have one download. **Retry** starts a new run of the same build or download. A publish makes no build: the version has the build of the head of its draft.

| Tool | What it does |
| --- | --- |
| `export` | Asks for an MP4 file. It answers with the two numbers: download 123, run 456. |
| `run` (new) | Gives the state of a run and the end of its log. |
| `stop` (new) | Ends a run and its programs. The next run of the queue starts. |
| `retry` | Takes the number of a run, and starts a new run of its build or download. It answers at once. |
| `download` (new) | Gives the link of the file of a download. |
| `errors`, `warnings` | Take the number of a run. |

- The setting `limits.exportDays` is now `limits.downloadDays`. In the bucket, the MP4 files are in `downloads/`: change the lifecycle rule too.
- The database tables changed: start the server with no data.
