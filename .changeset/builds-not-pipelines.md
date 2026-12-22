---
"@beff/aula-cloud": minor
---

A build is one thing: one row, one result file and one page, `/projects/<project>/builds/<commit>/<n>`. **Retry** makes the build again from the start, and makes only the audio that the install does not have. The build ids are `<project>@<commit>/<n>`, and the MCP tool `retry` takes `build`. The app and the MCP tools say build, and no longer pipeline.

Reset the install of aula-cloud and push the projects again. The deploy makes the Container application `aula-cloud-builder`. Delete the application `aula-cloud-pipeline`, which has no use now: `npx wrangler containers list` gives its id, and `npx wrangler containers delete <id>` deletes it.
