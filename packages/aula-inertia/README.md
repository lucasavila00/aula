# aula-inertia

The type-safe declaration of Inertia pages and actions, the Inertia protocol on the server, and the
DIY React helpers of a web app. It is a private core package. It binds no engine. It knows nothing
of aula-cloud. The web app of aula-cloud uses it (`cloudApp` of `aula-cloud-core`).

One declaration is the source of each link, each action, each handler type and each check. A type
comes from a Beff parser. There is no code generation.

| Entry                        | Contents                                                                    |
| ---------------------------- | --------------------------------------------------------------------------- |
| `.` (`src/index.ts`)         | `defineApp`, `href`, `linkAt`, the types. No React, no Worker API.          |
| `./server` (`src/server.ts`) | `createServer`, `redirect`, `away`, `failure`, `pageAt`.                    |
| `./react` (`src/react.tsx`)  | `InertiaCapability`, `inertia`, `Link`, `useAction`, `navigate`, `resolve`. |

## Work on it

- The package imports `@beff/client`, `@beff/diy`, `parseJson` of `aula-engine/errors`, React, and
  the types of `@inertiajs/core`. It imports no shell and no app. It binds no engine.
- A path parameter `{name}` is one segment. A rest parameter `{...name}` is the rest of the path,
  and only at the end. An action path has only fixed segments.
- Path and query values convert to a number where the Beff parser schema says `number`.
- `linkAt` reads a URL back into its link: for a link that a server gives as text.
- `inertia().post` ends when the visit ends: Inertia's `router.post` returns nothing, so the
  promise ends in `onFinish`.
- `pnpm --filter aula-inertia typecheck` checks it. The tests are in `test/`. `server.test.ts` and the test of
  the Rust server (`crates/aula-inertia`) send the same requests: `crates/aula-inertia/tests/requests.json`.
