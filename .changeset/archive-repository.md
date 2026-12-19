---
"@beff/aula-cloud": minor
---

The menu of a repository now has **Archive** instead of **Delete**. Archive asks for the name of the repository, then hides and closes it: its pages and video links give 404, `remote`, push, publish and a new repository of that name are refused with `the repository <name> is archived`, and the MCP tools `list` and `show` omit it. Its git repository in Cloudflare Artifacts and its sites in R2 stay. The operator restores an archived repository by deleting its row in D1, as `OPERATING.md` says, and deletes one for good with `npx wrangler` on Artifacts and R2.
