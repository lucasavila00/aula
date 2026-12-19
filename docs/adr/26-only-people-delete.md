# ADR 26: Only a person deletes in aula-cloud, in the web app

## Decision

The MCP server of aula-cloud has no tool that deletes. An agent cannot delete a repository, a branch or a published video.

A person deletes in the web app, with its Delete buttons, after they sign in.

| Who | Can delete |
| --- | --- |
| A person, in the web app | Yes |
| An agent, through the MCP server | No |

## Why

An agent works fast and on instructions that it can misread. A deleted repository loses its history and its published links, and nothing brings them back. A person who presses Delete in the web app sees what they delete.

An agent that made a repository by mistake leaves it. The person deletes it in the web app.

## Consequences

- A new MCP tool never deletes, also not "only when empty" or "only when the person asked".
- A request for an agent to delete is a request for the web app.
