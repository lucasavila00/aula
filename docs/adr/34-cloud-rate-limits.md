# ADR 34: An install limits what a person and an agent start

- **The limits of one person** are for one hour: the builds, the git write tokens and the calls of the MCP tools. A retry counts for the person who asks for it.
- **The limit of the install** is the number of builds that run at the same time. The others wait in [the queue](39-cloud-build-states.md#the-queue).
- **Each install must set each limit.** There is no default, and a server does not start without one. [The install page](../cloud/install.md) has the settings.
- A build over the limit is `refused` and never waits. It needs a new request.
- A build that [the server starts again](39-cloud-build-states.md#a-build-that-the-server-stopped) does not count.
- **There is no limit for a request with no sign-in**, because it has no person. The server does not know the proxy in front of it, so it counts no IP address. An install with a public project puts that limit [in its proxy](../cloud/install.md#an-install-with-a-public-project).
