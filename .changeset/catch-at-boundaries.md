---
"@beff/lonim": patch
"@beff/lonim-cli": patch
---

Errors go up to the boundary that reports them, with their own message, and no code between catches them to say it again:

- A command that cannot start a program says "<program> is not on the PATH: install <program>", for example ffmpeg.
- A failed render, a failed Lottie file, an unreadable `narration.meta.json` or `package.json`, and a failed step of `lonim build` give the error itself, not "the render failed: …", "<file>: …" or "build <project>: stopped at <step>: …". The `== <step>` line names the step.
- A cue window that the chapter does not have says the fix: "Cues 3 are not in 0-2: give a line of the chapter file".
