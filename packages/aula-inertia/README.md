# aula-inertia

The type-safe declaration of Inertia pages and actions, the Inertia protocol on the server, and the
DIY React helpers of a web app. It is a private core package. It binds no engine. It knows nothing
of aula-cloud. Nothing uses it yet.

One declaration is the source of each link, each action, each handler type and each check. A type
comes from a Beff parser. There is no code generation.

| Entry                        | Contents                                                                    |
| ---------------------------- | --------------------------------------------------------------------------- |
| `.` (`src/index.ts`)         | `defineApp`, `href`, the types. No React, no Worker API.                    |
| `./server` (`src/server.ts`) | `createServer`, `redirect`, `away`, `failure`, `pageAt`.                    |
| `./react` (`src/react.tsx`)  | `InertiaCapability`, `inertia`, `Link`, `useAction`, `navigate`, `resolve`. |

## Work on it

- The package imports `@beff/client`, `@beff/diy`, `parseJson` of `aula-engine/errors`, and React. It
  imports no shell and no app. It binds no engine.
- A path parameter `{name}` is one segment. A rest parameter `{...name}` is the rest of the path,
  and only at the end. An action path has only fixed segments.
- Path and query values convert to a number where the Beff parser schema says `number`.
- `pnpm --filter aula-inertia typecheck` checks it. The tests are in `test/`.
