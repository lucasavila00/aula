# ADR 04: `aula dev` and `aula build` share one app

[siteFiles](../../packages/aula-cli/src/build.ts) makes one map of paths, media types and bytes. `aula dev` serves it from memory and `aula build` writes it to disk. The [server tests](../../packages/aula-cli/test/dev/dev.test.ts) compare the two. This keeps local playback representative of the published site.

## What the browser builds

The [site engine](../../crates/aula-site/) supplies the paths for the site list, pages and bundles. Each route has an HTML page so a direct link works on a static host. Within the app, the router changes the URL without restarting the engine and narrator.

Each video bundle contains a manifest, code and imported media. The browser runs that code to make the article, slides, stills and playback on demand. A card loads only the entry and its [lazy thumbnail](16-lazy-entries.md). This keeps derived views in sync with the video and avoids rendering every paragraph at publication.

## What differs

- `aula dev` watches files, reports diagnostics and sends reload events. It serves cached assets locally and sets the isolation headers. The static app can use its service worker for isolation.
- `aula build` [checks the publication](10-the-command-catches-the-browser-reports.md). Its base path and copies of [CDN files](38-asset-host.md) depend on the target host.
- A host can request metadata and thumbnail PNGs alongside the site. These are separate outputs of the [build contract](36-cloud-v1-build-contract.md). aula-cloud keeps results for each [build](39-cloud-build-states.md) and prepares narration ahead of playback.
