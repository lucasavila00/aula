---
"@beff/aula-cloud": minor
---

The build of a commit runs only `npm ci` and `aula build --json-metadata aula-build.json --narration http://narration` in its Container, and the Worker reads only the metadata file of contract 1 with its Beff parser: the links, the errors of the check and the times of the phases come from it. Each passed build stores its snapshot at `builds/<repository>/<commit>.snapshot.json`. No diff is stored: the changes of a draft, its page, a commit, a version and the line of `list` are made on demand by diffing the snapshots of the commit and its base with the Rust diff code of aula bundled in the Worker.

A project pinned to an aula older than the first release that writes contract 1 (0.43.0) fails with one line: `aula <version> has no aula build: use aula 0.43.0 or later`. A metadata file with a contract number this install does not know fails with `aula <version> writes contract N: this install reads up to M: update aula-cloud`.
