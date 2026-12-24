# ADR 62: With aula-cloud, a video loads its files from the install

## Decision

When `aula.json` sets `cloud`, each page of a video loads the CDN files (the voices, the text models and the music) from that aula-cloud install, at `<cloud>/aula-cdn/<key>`. It does not load them from aula's CDN. The install serves [the same files with the same keys](38-asset-host.md).

This is so for each page: the video page of the web app, the card in a chat, and the site that `aula build` writes. With no `cloud`, the files come from aula's CDN.

## Why

Claude shows a video in a card: the app of the MCP server of the install. Claude lets the card load files only from the origins that the MCP server names, and aula-cloud names one: its own [media origin](../contracts/build-play.md#terms). A request to aula's CDN is blocked there, and the video then has no voice and no music.

One rule for all the pages is also simpler. A company that runs an install needs to allow only the install in its network.

## Consequences

- No page of a project with `cloud` names aula's CDN. Do not change this to make a site independent of the install.
- A site that `aula build` writes for another host needs the install to play. To have a site with all its files in it, use `aula build --copy-cdn`.
