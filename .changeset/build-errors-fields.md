---
"@beff/aula-cli": patch
---

The errors of a build are a list with fields. An error of the check in the metadata file of `aula build` has the same fields as a warning: the video, the chapter, the message, the fix and the rule. The two also have the file and its line. The message of a type error does not start with its place any more.

aula-cloud keeps this list with the build. In code mode, the pages of a build, a commit and a draft show each error alone, with a link to its file at that commit. An error of another step, for example `npm ci`, has the step and the end of its output. For an agent, `list` and `retry` give the first 10 errors, and the new tool `errors` gives all of them with their fields, 50 at a time.
