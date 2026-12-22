# aula-cloud infrastructure

An install of aula-cloud runs on one Cloudflare account. ([Install aula-cloud with Docker](install.md) is for the server that needs no Cloudflare.) This document lists each Cloudflare product that an install uses, and the resources that a deploy makes. `wrangler d1 create` makes the D1 database, `wrangler d1 migrations apply` makes its tables, and `wrangler deploy` makes the other resources ([the commands of a deploy](../../packages/aula-cloud/OPERATING.md#the-commands-of-a-deploy)). The Wrangler config of the release (`packages/aula-cloud/wrangler.base.jsonc`) declares all of them.

## Terms

| Term | Meaning | Example |
| --- | --- | --- |
| install | One deploy of aula-cloud: the settings of a company and the resources on its Cloudflare account. | `videos.example.com` |
| binding | The name with which the code of the Worker reaches a resource. | `BUNDLES` |
| resource name | The name of the resource on the Cloudflare account. The Wrangler config gives the name of the D1 database. Wrangler makes the names of the R2 bucket and the KV namespaces from the names of the Worker and the binding. | `aula-cloud-bundles` |

## The products

| Product | Binding | Resource name | What the install keeps or does with it |
| --- | --- | --- | --- |
| Workers | | `aula-cloud` | The Worker: the web app, the MCP server, the git server, the media origin and the API of the builds. It has two custom domains, the hosts of `app` and `media`. It runs near each person, or near the region that `placement` of `aula-cloud.jsonc` names. |
| Workers Static Assets | | (in the Worker) | The script and the style of the web app. Cloudflare serves them, and the Worker does not run. |
| Workers Logs | | (in the Worker) | The logs of the Worker, its Durable Objects and its Workflow. The traces too, when `aula-cloud.jsonc` sets `traces`. |
| R2 | `BUNDLES` | `aula-cloud-bundles` | The sites of the builds, the players, the results of the builds, the narration cues and the copies of aula's CDN files. |
| D1 | `DB` | `aula-cloud-db` | The builds, the preferences of each person and the archived repositories. |
| Workers KV | `OAUTH_KV` | `aula-cloud-oauth-kv` | The MCP clients, their grants and their tokens, and the single-use ids of media grants. |
| Workers KV | `CACHE` | `aula-cloud-cache` | A copy of the refs and the versions of each repository. The Worker can make it again from git. |
| Artifacts | `ARTIFACTS` | the namespace `default` | One git repository for each repository of videos. |
| Durable Objects | `BUILDER` | the class `Builder` | One object for each build: it owns the state of the build and runs its Container. |
| Durable Objects | `PUBLISHER` | the class `Publisher` | One object for each repository: it runs one publish at a time. |
| Durable Objects | `BUILD_GATE` | the class `BuildGate` | One object for the install: it gives the slots of `buildsAtOnce`. |
| Containers | | `aula-cloud-builder` | The Container of the `Builder` object. It runs `npm ci` and `aula build` for a build, and `aula narrate` for the narration. The deploy builds its image from `packages/aula-cloud/container/Dockerfile`. |
| Workflows | | `aula-cloud-build` | The Workflow `Build`. Each push to a git repository of the install starts it (the event `cf.artifacts.repo.pushed`). |
| Workers AI | `AI` | | The cloud voices of the builds (`docs/contracts/cloud-narrators.md`). The Cloudflare account of the install pays for each call. |

## Delete an install

Until aula v1, a release can need a new install (`packages/aula-cloud/OPERATING.md`, "Upgrade"). Delete these resources, in this order, and then deploy again:

1. The Worker `aula-cloud`, with its Durable Objects.
2. The D1 database `aula-cloud-db`.
3. The KV namespaces `aula-cloud-oauth-kv` and `aula-cloud-cache`.
4. Each object of the R2 bucket `aula-cloud-bundles`, and then the bucket.
5. Each git repository of the Artifacts namespace `default`.
6. The Container application `aula-cloud-builder`, and each other Container application whose name starts with `aula-cloud-`.
7. The Workflow `aula-cloud-build`.

A deploy cannot make a resource while an old resource has the same name. Cloudflare can keep the name of a deleted R2 bucket for about one minute: if the deploy stops at the bucket, wait and deploy again.
