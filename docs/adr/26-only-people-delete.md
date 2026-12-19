# ADR 26: Only a person archives a project of aula-cloud, in the web app

## Decision

The MCP server of aula-cloud has no tool that archives a project. A person archives a project in the web app, with its **Archive** button, after they sign in. An archived project is hidden and closed: it leaves the lists, and no build, publish or push changes it. Nothing is deleted: its git repository and its sites stay (ADR 31, ADR 33), and the archive can be undone.

| Who | Can archive a project |
| --- | --- |
| A person, in the web app | Yes |
| An agent, through the MCP server | No |

## Why

An agent works fast and on instructions that it can misread. A person who presses Archive in the web app sees what they archive.

An agent that made a project by mistake leaves it. The person archives it in the web app.

## Consequences

- A new MCP tool never archives or deletes a project, also not "only when it is empty" or "only when the person asked".
- The web app has no Delete: a project is archived, never deleted.
