# ADR 26: Only a person deletes a repository of aula-cloud, in the web app

## Decision

The MCP server of aula-cloud has no tool that deletes a repository. A person deletes a repository in the web app, with its Delete button, after they sign in.

| Who | Can delete a repository |
| --- | --- |
| A person, in the web app | Yes |
| An agent, through the MCP server | No |

## Why

A deleted repository loses its history and its published links, and nothing brings them back. An agent works fast and on instructions that it can misread. A person who presses Delete in the web app sees what they delete.

An agent that made a repository by mistake leaves it. The person deletes it in the web app.

## Consequences

- A new MCP tool never deletes a repository, also not "only when it is empty" or "only when the person asked".
