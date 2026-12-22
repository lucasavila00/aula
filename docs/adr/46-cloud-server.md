# ADR 46: The server of aula-cloud is one Rust process with one volume

[`crates/aula-cloud-server`](../../crates/aula-cloud-server) is aula-cloud with no Cloudflare. It runs next to the Cloudflare Worker, and it replaces the Worker when it does the same.

## Decision

An install is one Docker image, one settings file, one secret and one volume.

| Part | What it is |
| --- | --- |
| Process | One. It serves the app and the media origin on one port, and tells them apart by the `Host` header. |
| Database | SQLite, in the volume. The program has the migrations in it, and applies them when it starts. |
| Files | A folder of the volume. A file is written under a temporary name, then moved to its key. It never changes ([ADR 33](33-cloud-r2-is-immutable.md)). |
| Git | The program `/usr/bin/git` of the image, on repositories in the volume. |
| Image | Alpine with `git`, `tini`, the static server and the built web app. The versions are pinned. The server does not run as root. |

A backup is one snapshot of the volume.

## The clients are the spec

The web app, the player and the browser tests do not change for this server. For the same request, it gives the status, the headers and the body that the Worker gives. `cloud.spec.ts` is one spec for the two servers.

## No caches

Each request reads SQLite, the files and git. A sign-in reads the discovery and the keys of the issuer again.

A request must thus not need the issuer. The session is a row of SQLite, and its cookie is a random id. The row ends when the access token of the issuer ends: the person then signs in again.

## What follows

- Two server processes cannot share a volume. A deploy stops the app for some seconds.
- A stop with `SIGTERM` lets the running requests end.
- A proxy in front of the server must keep the `Host` header.
