---
"@beff/lonim": patch
"@beff/lonim-cli": patch
---

Errors go up to the boundary that reports them, with their own message, and no code between catches them to say it again:

- A command that cannot start a program says "<program> is not on the PATH", with the hint "install <program>", for example ffmpeg.
- A file that is not valid names the file and the fix: `package.json` ("correct the JSON of this file"), `narration.meta.json` ("run `lonim narrate <project>` to write it again") and a chapter's Lottie file ("build the chapter again to write it").
- A failed render and a failed step of `lonim build` give the error itself, not "the render failed: …" or "build <project>: stopped at <step>: …". The `== <step>` line names the step.
- A cue that the chapter does not have has the hint "give a line of the chapter file".
- `@beff/lonim/errors` exports `lonimError(message, hint)` and `parseJson(text, file, fix)`.
- `lonim web` answers a request error with its message and its fix.
