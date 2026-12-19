---
"@beff/aula-cloud": minor
---

aula-cloud now needs a person's approval before it publishes a branch. A branch page has **Approve** and **Ask for changes**, beside the review state and **Publish**: a verdict is on the head commit of the branch, by a signed-in writer, and the last verdict of a commit is its state. A new push has no verdict, and the page says that a newer version is not approved; developer mode shows the commit hashes and the count of newer commits. **Publish** and the MCP tool `publish` refuse until the head commit is approved and its build passed, and no MCP tool writes a verdict. The MCP tool `list` shows the state of each branch head.

Every passed build keeps its `aula check --snapshot` file and, for a branch commit, its `aula diff` against the merge base with `main`; the MCP tool `list` adds the line of a branch's changes. The web app reads branch heads from D1, not git, so the repository pages and the front page are faster.
