# ADR 55: An agent can undo only its own action

An agent makes mistakes, and an open thread stops a publish. So an agent can take back what it wrote: an issue on a published video, or a comment on a draft. It can never hide what a person wrote.

The agent has the sign-in of its person, so the person is not enough for the check. aula-cloud stores two facts with each issue, each message and each line of the activity: the person, and the platform (`web` for a page, `mcp` for a tool of an agent).

1. An agent can archive an issue when the person is the same, the platform is `mcp`, and nobody closed it.
2. An agent can archive a thread when each message in it follows rule 1.
3. An archive deletes nothing. The issue or the thread gets a mark, and the activity gets a new line.

An undo of another action has the same rules.

An archive says that the text was a mistake. A [close](54-a-comment-closes-only-when-someone-says-so.md) says that it is done.
