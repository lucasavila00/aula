---
"@beff/aula-cli": minor
"@beff/aula-method": patch
---

`aula check`, `aula timeline` and `aula preview` show each error, warning and note that they count, one time.

**Before:** The counts, the text, `--json`, the exit code and the `next:` line could say different things. For example, `aula check --video one 1:9` checks one paragraph, and an error was in the other one:

```text
one: 1 error, 0 warnings, 0 notes
project: 1 video, 1 error, 0 warnings, 0 notes
next: fix the first error of each file, then run aula check --video one
```

**Now:** The error is there, because it stops the time of the whole chapter:

```text
chapter.ts
  13:84 error[bad-argument]: runTime: runTime must be a number of seconds > 0; got the number -1
one: 1 error, 0 warnings, 0 notes
project: 1 video, 1 error, 0 warnings, 0 notes
next: fix the first error of each file, then run aula check --video one
```

- With `<chapter>:<line>`, the commands show and count each error of the chapter, and no warning, note or open move of another paragraph.
- A chapter or a paragraph that you name two times (`2 2`, `2 2:11`) is in the output one time.
- An error in a file that more than one chapter imports is one error of the video. Before, it was one for each chapter.
- `aula preview` prints its warnings and notes, at most 5 of each code. Before, it only counted them. After an error of the thumbnail, it also prints the other findings, the folders that it wrote and the count line.
- `next:` gives `aula check` when the errors are of more than one video or of the project. There is no `next:` line when only the project has warnings.
