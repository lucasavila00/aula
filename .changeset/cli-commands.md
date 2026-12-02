---
"@beff/aula-cli": minor
---

The `aula` command. Each command takes the path of a project folder:

- `check <folder> [<chapter> ...]`: every check that draws no frames.
- `preview <folder> <out> [<chapter>[:<line>] ...]`: PNG pictures for review. For each chapter: `moves.md`, a still at the end of each move, a motion still each 0.5 seconds, and contact sheets. It prints the narration waits.
- `export <folder> <file.mp4>`: the video as one MP4 file (H.264 and AAC, 1280 × 720, 30 fps). It runs `check` first, and an error or an open move stops it. It narrates in the same run. It needs `ffmpeg` on the `PATH`.
- `web [<folder>] [--port N]`: the web app.
- `bundle <folder> <file.zip>`: the project zip.
- `script <folder>` and `timeline <folder> [<chapter> ...]`: the narration text, and each paragraph with its notes, its `say` rows and its moves.
- `tokens`: Kokoro v1.0's token ids of texts on stdin, for the training data of the aula-voice narrator.

aula keeps no narration on disk. The model files are in `~/.cache/aula/models/`. Narration and frame draws hold the heavy lock (`~/.cache/aula/heavy.lock`), so one heavy job runs on the machine at a time. Command output has no times, so two runs print the same text. A closed output pipe (`aula preview … | head -1`) does not stop a command.
