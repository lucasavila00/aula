---
"@beff/aula-cli": patch
"@beff/aula-method": patch
"@beff/aula": patch
---

`aula speak` keeps the sounds that are made, and a finding of a picture does not stop it.

**Before:** an `embed` or a `show` with an error stopped the command. One chapter with an error stopped all the chapters. When the speech server refused one sentence, the command wrote no file, although the other sentences were spoken and paid.

**Now:** the command speaks each chapter whose text can be read. An error of the text stops only its chapter. The sentences that are spoken get their files and their page. Then the command prints the errors, and the exit code is 1. After a type error, `speak`, `export` and `build` say what the new sentences cost.

An error of a `show` or of an `embed` does not stop the read of the chapter: `aula check` gives all the errors of these items at one time.

With `--isolation sandbox`, the error of a path outside the current folder says which folder the command can use, and how to go on.
