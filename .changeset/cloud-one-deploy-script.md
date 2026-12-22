---
"@beff/aula-cloud": minor
---

Each deploy of aula-cloud is one script, from the first deploy on. It makes the D1 database `aula-cloud-db` when the account does not have it, applies the migrations, and then deploys the Worker. An install keeps its database.

Copy `.github/workflows/deploy.yml` of `example/` into your install, and add the GitHub secret `OIDC_CLIENT_SECRET`: each deploy uploads it. A first install then needs no deploy from a computer. OPERATING.md has the commands.
