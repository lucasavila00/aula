# ADR 55: an agent can undo only its own action

## Decision

An agent can write a comment for a person, and it can take it back. It can never hide what a person wrote.

aula-cloud stores two facts with each comment, each message of a thread and each line of the activity:

- **The person:** who is signed in.
- **The platform:** `web` when the person did it on a page, `mcp` when their agent did it with a tool.

There are three rules:

1. An agent can archive a comment when the person is the same and the platform is `mcp`, and nobody closed it.
2. An agent can archive a thread when each message in it follows rule 1.
3. An archive deletes nothing. The comment gets a mark, and the activity gets a new line.

## Example

Ana tells her agent to write a comment. The agent writes it on the wrong video, and then archives it. The activity shows the two actions.

The agent cannot archive a comment that Ana wrote on the page, or a comment of Bruno.

## Why

- An agent makes mistakes, and an open thread stops a publish. The agent must be able to correct its own mistake.
- A comment of a person is a request. If an agent could hide it, nobody would see the problem.
- The agent has the sign-in of the person, so the person is not enough for the check. The platform shows who wrote it.

## Consequences

- Archive is not close. Close means that the comment is done ([ADR 54](54-a-comment-closes-only-when-someone-says-so.md)). Archive means that it was a mistake.
- An undo of another action follows the same rules.
