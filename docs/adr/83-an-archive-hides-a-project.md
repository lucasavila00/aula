# ADR 83: An archive hides a project and stops new work

A project that is finished must go out of the way. Nobody must lose it, and nobody must think about special cases.

## The rule

> **An archived project is hidden, and it takes no new work. All the rest works as before.**

**Hidden:** only the organization admins and the owner [see it](25-cloud-visibility.md#who-reads-an-archived-project).

**No new work:** the server refuses four things, and only these.

| Refused | Example |
| --- | --- |
| A new push | `git push` to a draft |
| A new issue | **New issue** on a video |
| A new comment | **New comment** on a draft, and an answer |
| A change of the settings of the project | Its name, its address, who watches it |

**All the rest works** for an organization admin and the owner, with the rights of [their role](65-the-roles-in-an-organization.md). Examples: stop or retry a run, publish or close a draft, close an issue, download, clone.

A push from before the archive builds and deploys as usual, also when its run starts after the archive.

## Keep it simple

- **The refusal is where the new work comes in:** the push, the new issue, the new comment and the settings. A build, a publish and a page do not ask if the project is archived.
- **There is no list of exceptions.** A new feature works in an archived project, and needs no decision. Add a refusal only when the owner of aula asks for it.
- **An archive changes no right of a person.** The web app hides the four things because the project is archived, not because the role changed.
- An archive deletes nothing. [The operator can open the project again](../cloud/install.md#restore-an-archived-project).
