---
"@beff/aula-cli": patch
---

A path in `AULA_CACHE`, `TMPDIR` or `NODE_EXTRA_CA_CERTS` can be from the current folder.

**Before:** The background process of aula read such a path from its own current folder. So `AULA_CACHE=.cache aula check` stopped with "Permission denied", and `aula export` could not make its temporary folder.

**Now:** The path is from the folder where you run the command, with each `--isolation`. A variable with an empty value is as one that is not there. A relative path in `XDG_RUNTIME_DIR` or `XDG_CONFIG_HOME` does not count: this is the rule of XDG.
