---
"@beff/aula-cli": patch
"@beff/aula-method": patch
---

`--isolation`, `--cloud` and `aula daemon` are in the table of the commands, as each other option and command.

**Before:** The program took these options out of the arguments before it read the command. So `aula nope --isolation process` said that `--isolation` is for the commands that run the code of a video, and not that there is no command `nope`. These errors had no fix. `aula help` did not list `aula daemon`, and `aula daemon --help` was an error.

**Now:** One parser reads all of them, and each error has one form: ``error[wrong-argument]: aula install takes no --cloud``, with the fix ``run `aula install --help` ``. `aula help` lists `aula daemon <status|stop>`, and it has a help text. `build-cloud` is always in the sandbox, as before, and takes no `--isolation`.
