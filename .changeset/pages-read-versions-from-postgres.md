---
"@beff/aula-cli": patch
---

aula-cloud: the pages and the tools read the published versions only from Postgres, and the call `/versions` to the git + build server is gone. They ask git only for what git alone has: the commits, the files, the commits of one version and the base of a draft. The tab **History** works when the git + build server does not answer, and a page shows the email that the publisher has now.
