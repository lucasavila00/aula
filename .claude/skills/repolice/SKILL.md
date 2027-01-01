---
name: repolice
description: Does the tasks of repolice, the linter whose rules are free-form text (repolice/rules). Use it when a person asks for repolice, for example "/repolice suspect", "/repolice review" or "/repolice push".
argument-hint: "suspect|review|push [how many tasks]"
---

Use the MCP server `repolice` (https://repolice.lucasavila.com). Its repository is `lucasavila00/aula`. The arguments of the person: $ARGUMENTS

- `push`: call the tool `push`, and run the command that it gives in this checkout, at the newest commit of `main`.
- `suspect` or `review`: take a task of this kind with `take`, do what its answer says, and send the result with `done`. Then take the next one, until the queue is empty or the person has what they asked for.

With no number from the person, work on at most three tasks at the same time.
