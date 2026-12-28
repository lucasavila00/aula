---
"@beff/aula-cli": minor
"@beff/aula-method": minor
---

The output of a command has one form, for one video and for many.

- `aula check --json` prints one JSON object for the project. Each finding and each note has the id of its `video`. A finding of the project has no `video`.
- The last count line of `aula check` gives the totals of the project, for one video too: `lessons: 1 video, 0 errors, 1 warning, 0 open moves, 0 notes`. A clean video has no line of its own.
- `aula preview` always prints the count line.
- The last line of `aula export` always names the voice of the file.
- aula-cloud: the page of a run always shows the warnings in a group for each rule and video.
- aula-cloud: in the tab **Videos**, the chapters of a video are closed until a person opens them. **Info** always names the videos of a voice.
