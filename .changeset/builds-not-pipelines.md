---
"@beff/aula-cloud": minor
---

A build is one thing: one row, one result file and one page, `/projects/<project>/builds/<commit>/<n>`. **Retry** makes the build again from the start, and makes only the audio that the install does not have. The build ids are `<project>@<commit>/<n>`, and the MCP tool `retry` takes `build`. The app and the MCP tools say build, and no longer pipeline.

The update keeps the projects, the drafts and the versions, but not the old builds: a project has links again when you update its aula to this version, push a new commit and publish it. Publish the first one with the MCP tool `publish`, with the commit of `main` that `list` gives as the `base`: the web app cannot show the changes from a version with no build, so its **Publish** is disabled until then. Run `npx wrangler d1 migrations apply` before the deploy: it adds the table `builds`. The deploy deletes the storage of the Durable Object `Pipeline` and makes the Container application `aula-cloud-builder`. The old one, `aula-cloud-pipeline`, stays with no use: delete it with `npx wrangler containers delete <id>` (`npx wrangler containers list` gives the id).
