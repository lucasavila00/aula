---
"@beff/aula-cli": patch
---

- The still of an `embed` in `aula preview` uses the same decoder and the same scaling as a picture in a scene. A picture that is larger than the frame gets smaller with a filter that keeps thin lines.
- `aula check --json` and `aula timeline --json`: the `place` of a note is an object with `file`, `line` and `col`, like the `location` of a finding.
- A WAV, video or picture file that is cut in its header gives an error that says so.
