# aula-inertia

The type-safe declaration of Inertia pages and actions, and the DIY React helpers of a web app. The server
half of the protocol is [`crates/aula-inertia`](../../crates/aula-inertia/README.md). It is a private core package. It binds no engine. It knows nothing
of aula-cloud. The web app of aula-cloud uses it (`cloudApp` of `aula-cloud-client`).

One declaration is the source of each link, each action and each check. A type
comes from a Beff parser. There is no code generation.

| Entry                        | Contents                                                                    |
| ---------------------------- | --------------------------------------------------------------------------- |
| `.` (`src/index.ts`)         | `defineApp`, `href`, the types. No React.                                   |
| `./react` (`src/react.tsx`)  | `InertiaCapability`, `inertia`, `InertiaLink`, `visitLink`, `pushLink`, `useAction`, `navigate`, `resolve`. |

## Work on it

- The package imports `@beff/client`, `@beff/diy`, React, the plain click of a link (`aula-ui/plain-click`), and
  the types of `@inertiajs/core`. It imports no shell and no app. It binds no engine.
- A path parameter `{name}` is one segment. A rest parameter `{...name}` is the rest of the path,
  and only at the end. The path of an action can have them too: `useAction` and
  `post` take their values as texts.
- `visitLink` gives the address and the click of a link to a component that draws its own `<a>`. `pushLink` does the same for
  another state of the page on the screen: its click makes no request.
- `inertia().visitQuery` visits another query of the page on the screen. The answer changes only the names of the query that the
  visit is about: the person can change the others before the answer comes.
- `InertiaLink`, `visitLink` and `navigate` take a typed link (`to`, `params`, `search`), or the `href` that a server gave as text. They follow
  that text as it is.
- `inertia().post` ends when the visit ends: Inertia's `router.post` returns nothing, so the
  promise ends in `onFinish`.
- `pnpm --filter aula-inertia typecheck` checks it. The tests are in `test/`.
