---
"@beff/aula-cli": minor
---

aula-cloud: the id of a project is a UUID, and its addresses are rows of the new table `project_addresses`. One address is the main one, and `Server::project_at` finds the project of an address. The new table `projects` has the name and the archive of each project, in place of `repository_names` and `archived_repositories`, and the column `repository` of `builds`, `drafts` and `git_tokens` is now `project`. **Rename** of a project changes its name and its address. Pages and video links of an old address redirect to the main one, and git and the MCP tools take each address. The tool `remote` has the argument `address` in place of `repository`.
