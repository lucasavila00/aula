# ADR 46: The server of aula-cloud is one Rust process with two volumes

[`crates/aula-cloud-server`](../../crates/aula-cloud-server) is aula-cloud with no Cloudflare. It runs next to the Cloudflare Worker, and it replaces the Worker when it does the same.

## Decision

An install is one Docker image, one settings file, one secret and two volumes, one for each kind of backup.

| Part | What it is |
| --- | --- |
| Process | One. It serves the app and the media origin on one port, and tells them apart by the `Host` header. |
| Database | SQLite, in the volume `data`. The program has the migrations in it, and applies them when it starts. |
| Files | A folder of the volume `builds`. A file is written under a temporary name, then moved to its key. It never changes ([ADR 33](33-cloud-r2-is-immutable.md)). |
| Git | The program `/usr/bin/git` of the image, on repositories in the volume `data`. |
| OAuth server of the MCP clients | Our own code ([ADR 28](28-cloud-own-oauth-for-mcp.md)). The core of `oxide-auth` has had no release since June 2024, and the newer crates have almost no users. |
| Image | Alpine with `git`, `tini`, the static server and the built web app. The base image has a fixed digest; `git` and `tini` have a fixed minor version and take its security fixes. The server does not run as root. |

| Volume | What it has | Backup |
| --- | --- | --- |
| `data` | What nobody can make again: the database and the git repositories | One snapshot of the volume |
| `builds` | What a build can make again: the stored files | None |

## The clients are the spec

The web app, the player and the browser tests do not change for this server. For the same request, it gives the status, the headers and the body that the Worker gives. `cloud.spec.ts` is one spec for the two servers.

The pages and the actions of this server are Rust types in [`crates/aula-cloud-contract`](../../crates/aula-cloud-contract), which writes them as TypeScript. A type test compares them with the types of the web app.

## No caches

Each request reads SQLite, the files and git. A sign-in reads the discovery and the keys of the issuer again.

A request must thus not need the issuer. The session is a row of SQLite, and its cookie is a random id. The row ends when the access token of the issuer ends: the person then signs in again.

## What follows

- Two server processes cannot share the volumes. A deploy stops the app for some seconds.
- A stop with `SIGTERM` lets the running requests end.
- A proxy in front of the server must keep the `Host` header.
