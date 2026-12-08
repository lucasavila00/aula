# ADR 04: `aula web` and `aula site` are the same app

## Context

aula has two ways to show videos in a browser: `aula web` (a local server for an author) and `aula site` (a static website for viewers). They share the app, but they grew apart: `aula web` opened a video from `?video=<name>`, and a site opened it from its path, `/<video>/`. A bug can then show in one and not in the other, and a test of one did not cover the other.

## Decision

1. **Equal by construction.** `aula web` and `aula site` serve one page, one router, one path layout and one asset layout, made by the same code. They do not keep two copies in step. A video is at `<root>/<video>/` in both, and the same router (the History API) opens it. Media files are at `media/<path>` in both.

2. **A difference needs a reason.** Only these differences are allowed:
   - **Live rebuild and reload.** `aula web` builds `bundle.json` when a file changes, and tells the page with server-sent events (`/changes`). A site has a fixed `bundle.json`.
   - **Offline assets.** The page of `aula web` loads the voice and music files from its server, which reads them from the CLI's asset cache. A site loads them from their hosts, or from its own copies (`--copy-assets`).
   - **Cross-origin isolation.** `aula web` sends the isolation headers. A static host cannot, so the site's page registers a service worker that adds them.
   - **Options of `aula site`:** the title, the base path, the voice, and a page with Open Graph tags for each video. `aula web` answers each other path with its page instead.

## Why

A difference that has no reason costs time: a bug shows in one place only, and each test must run on both. One structure lets a test of one cover the other.

## Consequences

A new feature of the page works the same in `aula web` and on a site, or it names its reason here.
