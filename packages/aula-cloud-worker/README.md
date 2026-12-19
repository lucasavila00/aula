# aula-cloud-worker

The Cloudflare Worker of aula-cloud, as TypeScript with the Workers types. It is private: `@beff/aula-cloud` ships its build, and `aula-cloud init` copies that build into each project. What the Worker does is in the README of [`@beff/aula-cloud`](../aula-cloud/README.md).

## Work on it

| File | Does |
| --- | --- |
| `src/index.ts` | The entry: the routes of the app and of the media origin. |
| `src/auth.ts` | The check of the OIDC tokens of `/mcp`. |
| `src/mcp.ts` | The MCP server and its tools `upload`, `list`, `remote` and `publish`. |
| `src/upload.ts`, `src/tar.ts` | The upload URL and the upload of a site. |
| `src/repos.ts` | The roots in Artifacts: `list`, `remote`, and the git of `publish`. |
| `src/build.ts` | The builds in Containers (the Workflow `Build`, the Durable Object `Builder`), the merge of `publish`, and the requests of the Container (`Source`, `Registry`, `Hosted`). |
| `src/guard.ts`, `src/pkt.ts` | `/git/<root>.git`: git's smart HTTP to Artifacts, with a refusal of each push that names `main`. |
| `src/memory-fs.ts` | The file system in memory of isomorphic-git, for `publish`. |

- `pnpm build` bundles `src/index.ts` with esbuild into `dist/worker.js`, and puts the license file of each bundled package into `dist/licenses/`. `pnpm --filter @beff/aula-cloud build` runs it first.
- The dependencies are pinned. `@modelcontextprotocol/server` is the version that `agents` needs.
- The test is `packages/web-tests/tests/cloud.spec.ts`: it runs the Worker in `wrangler dev`, in a project that `init` wrote from the packed `@beff/aula-cloud`.
