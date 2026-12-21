# ADR 25: Private projects and a separate media origin

Signing in to an install gives a person access to all its projects. A normal project or video link requires sign-in. Code mode changes which controls the app shows. It grants no permissions.

## Two origins

The app origin serves the web app, Git, MCP and video links. A video link opens an app page with a frame on the media origin. Repository JavaScript runs in that frame. Separating the origins keeps it outside the app's session and DOM while the address bar keeps the shareable app URL.

The [media access checks](../../packages/aula-cloud-worker/src/media-auth.ts) have two paths.

- The app issues a short-lived grant for one site. The media origin exchanges it once for a cookie scoped to that site and redirects to a URL without the grant.
- A chat card cannot use that cookie. The `watch` tool supplies a signed path for one site. That path can be used repeatedly for one hour.

The [Worker](../../packages/aula-cloud-worker/src/index.ts) serves player packages and CDN assets publicly. They contain no project content. Private site files require authorization even when the caller knows the site id.

## Archive

Only a person in the web app can archive a project. The confirmation names the project so an agent cannot close it through MCP by mistake. Archiving hides it and blocks pushes and publication. Its Git history and [stored sites](33-cloud-r2-is-immutable.md) remain available for [restoration by the operator](../../packages/aula-cloud/OPERATING.md#archive-a-repository).
