---
"@beff/aula": patch
"@beff/aula-cli": patch
"@beff/aula-method": patch
---

The errors of a build are a list with fields. An error of the check in the metadata file of `aula build` has the same fields as a warning: the video, the chapter, the message, the fix and the rule. The two also have the file and its line.

An error that a chapter throws has the number of the chapter in a field, and its message does not start with "video one, chapter 2:". The terminal shows its file and its line, as before. `aula build --json-metadata` also prints the errors of a repository that does not load.

aula-cloud keeps this list with the build. In code mode, the pages of a build, a commit and a draft show each error alone, with a link to its file at that commit. An error of another step, for example `npm ci`, has the step and the end of its output. The log of a build has each error one time. For an agent, `list` and `retry` give the first 10 errors, and the new tool `errors` gives all of them with their fields, 50 at a time.
