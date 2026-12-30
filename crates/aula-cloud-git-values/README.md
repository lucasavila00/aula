# aula-cloud-git-values

<!-- cargo-rdme start -->

The values of git in aula-cloud: what a repository has, as plain data.

| Module | What it has |
| --- | --- |
| `commit_id`, `repository_id` | The ids. They come from outside, and a value of these types is valid |
| `history` | A commit, a published version, and the commits that a version squashed |
| `files` | An entry of a folder, and the changed files between two commits |

It is a separate crate because each part of aula-cloud uses these values: the git server reads them from a
repository, the store keeps the ids in its rows, the two servers send them to each other, and the web pages show
them. It does not run git and it reads no repository: `aula-git-server` does.

The values are JSON between the two servers and in the pages, so each type is also a TypeScript type.

<!-- cargo-rdme end -->
