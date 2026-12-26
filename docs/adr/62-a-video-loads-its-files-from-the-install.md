# ADR 62: With aula-cloud, a video loads its files from the install

## Decision

When `aula.json` sets `cloud`, each page of a video loads the CDN files (the voice and the music) from that aula-cloud install, at `<cloud>/aula-cdn/<key>`. It does not load them from aula's CDN. The install serves [the same files with the same keys](38-asset-host.md).

This is so for each page whose browser speaks: the site that `aula build` writes. A [prebuilt page](64-a-player-is-dynamic-or-prebuilt.md) loads no CDN file. With no `cloud`, the files come from aula's CDN.

When an install builds a commit, it uses its own address in place of the `cloud` of the commit. An old commit then builds after a change of the host name of the install.

## Why

A company that runs an install needs to allow only the install in its network. The repository and its sites do not use another host.

## Consequences

- No page of a project with `cloud` names aula's CDN. Do not change this to make a site independent of the install.
- A site that `aula build` writes for another host needs the install to play. To have a site with all its files in it, use `aula build --copy-cdn`.
