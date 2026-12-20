---
"@beff/aula-cloud": minor
---

A draft of aula-cloud is a branch with a name. The branch is its id in git, and the name is what people read. The first push of a branch names the draft from the subject of its first new commit. A person renames the draft on its page in the web app, with a click on the name in the top bar. The name lives in the D1 table `drafts`, which is made on first use; a draft with no row shows its branch.

The MCP tool `publish` takes no title: the title of the new version is the name of the draft at publish time. The web app has one **Publish** button, with no title field. The MCP tool `list` shows each draft as `<name> (<branch>) @<commit>`.
