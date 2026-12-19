---
"@beff/aula-cloud": minor
"@beff/aula-player": minor
---

aula-cloud builds each commit that is pushed to a branch of a repository, in a Cloudflare Container: `npm ci`, `aula check` and `aula site`. `list` gives the preview link of each video of a commit (`/r/<repository>/@<commit>/<video>/`), or the errors of its build. `publish` refuses a commit whose build failed, merges the commit into `main` when `main` moved, and gives the published links (`/r/<repository>/<video>/`). The Container has no Internet: it reaches only npm's registry and the hosted files of aula, which the app keeps in R2.

`aula-cloud init` needs `--language <en|pt-BR|es>`, the language of the repositories that the app builds. `npm run dev` and `npm run deploy` first copy the hosted files of that language into R2.

The `aula-player.json` of the player lists the hosted files of each language (`hosted`): the URL, the name and the SHA-256 of each file that `aula check` and `aula site` of a repository in it load.
