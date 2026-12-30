# ADR 34: The frontend server checks the limits of a person

A person can start work that costs time or money: a build, or a sentence of a voice that aula-cloud pays for. The limits stop abuse. They do not count each cent.

| Server | Its question | What it looks at |
| --- | --- | --- |
| The frontend server | Can this person ask? | The limits of the person |
| The git + build server | When does it run? | Its processor cores, its memory, and the limits of the install |

- **The frontend server checks before the work exists.** Over a limit, it refuses the request: there is no row, no run and no task. The answer has the limit and the time to try again, and names the page of the settings.
- **The git + build server does each task that it gets.** It knows no limit of a person, and refuses nobody.

## The limits of one person

| Limit | The request that is refused |
| --- | --- |
| Builds in one hour | A push, a retry of a build |
| Dollars for speech in one hour, one day and one week | A push, a retry of a build, a sentence of a voice that costs money |
| Sentences in one hour | A sentence of a [narration URL](65-the-roles-in-an-organization.md#a-narration-url), also of a voice of aula |
| Git write tokens in one hour | A call of the MCP tool `remote` |
| MCP tool calls in one hour | A call of an MCP tool |

- A refused push changes nothing in git. The commits stay on the computer of the person, who pushes again later.
- What a server starts by itself has no limit: [a new run](39-cloud-build-states.md#a-run-that-the-server-stopped), or the build of [a merge](81-a-merge-keeps-each-video-as-it-was.md).
- The voices of aula are free. No limit in dollars stops a sentence of them.

## A person can go over a limit

The check reads what is used now, and does not reserve anything. So two requests at the same time can both pass, and a build that started can cost more than what was left. This is fine: the next request is refused. Do not add a lock, a reservation or an estimate to be exact.

## The limits of the install

They protect the computer and the speech servers: the builds at the same time, the memory of each one, and the sentences that all ask of the speech servers at the same time. Over one of these, the work waits in [the queue](39-cloud-build-states.md#the-queue). It is not refused.

## The settings

- **The limits of a person are settings in Postgres.** An [admin of the installation](65-the-roles-in-an-organization.md#an-admin-of-the-installation) changes them in the admin panel, because they change often and need no restart. [The install page](../cloud/install.md#the-settings) has them, with their first values.
- **Each server keeps the settings in its memory and reads them again each minute.** The server that saves a change uses it at once. A read of them gives all of the settings of one moment, so it never sees a part of a change. An MCP call reads them for its limit, and again in its tool. No server tells another one about a change.
- **When two admins save at the same time, the last one wins.** There is no lock.
- **The limits of the install are in [the config file](76-built-in-settings-only-on-a-computer.md) of the git + build server**, because they depend on its computer.
- **There is no limit for a request with no sign-in**, because it has no person. The server does not know the proxy in front of it, so it counts no IP address. An install with an unlisted or a public project puts that limit [in its proxy](../cloud/install.md#an-install-with-a-public-project).
