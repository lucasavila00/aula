# aula-inertia

## What it is

A web framework: the browser half of [Inertia](https://inertiajs.com) for React, with typed pages, links and actions. An app declares its pages and its actions one time. Each link, each form and each check of the data of a page comes from this declaration.

It knows only the words of a web framework: page, action, link, query, visit, form. The crate [`aula-inertia`](../../crates/aula-inertia/README.md) is the server half.

```tsx
import parse from "./generated/parser.js"; // Beff makes the parsers from the types.
import { defineApp } from "aula-inertia";
import { InertiaLink } from "aula-inertia/react";

const parsers = parse.buildParsers<{ Recipe: { name: string }; Cook: { people: number } }>();

export const app = defineApp({
  components: { Recipe: parsers.Recipe },
  pages: { "/recipes/{id}": { component: "Recipe" } },
  actions: { "/recipes/{id}/cook": parsers.Cook },
});

// In a component. A path that the app does not have is a type error.
<InertiaLink capabilities={capabilities} to="/recipes/{id}" params={{ id: "7" }}>
  Bread
</InertiaLink>;
```

## What it refuses

A part with a look, or a rule that only one product needs. A link that looks as a button seems right here, but its look is of a design system: `visitLink` gives the address and the click to any component that draws an `<a>`. The API has no word for a colour, for a thing of the product or for a role.

## What it exports

`.` has no React.

| Export of `.` | Why a web framework has it | The same in |
| --- | --- | --- |
| `defineApp`, `App`, `Decl` | The one declaration of the pages and the actions | The route tree of TanStack Router |
| `href`, `actionPath`, `PageLink`, `ParamsOfAction` | The URL of a page or of an action, from typed parameters | `route()` of Ziggy |
| `PropsOf`, `BodyOf` | The type of the data of a page and of an action | `PageProps` of Inertia |

| Export of `./react` | Why a web framework has it | The same in |
| --- | --- | --- |
| `inertia`, `Inertia`, `InertiaCapability`, `InertiaRouter` | The visits and the actions, over the router of Inertia. The app makes it one time, and gives it to its components. | `router` of `@inertiajs/react` |
| `InertiaLink`, `visitLink`, `pushLink`, `Target` | A link that a plain click follows with no full load | `Link` of `@inertiajs/react` |
| `navigate` | A visit from code | `router.visit` |
| `useAction` | It sends an action, and says when the action ends | `useForm` of `@inertiajs/react` |
| `resolve` | It gives the component of a page, and refuses data of the wrong type | `resolve` of `createInertiaApp` |

| Export of `./new-version` and `./missing-chunks` | Why a web framework has it | The same in |
| --- | --- | --- |
| `keepVersion` | The server has a new version: the tab loads the URL of the page in full, and the old code never reads the page | The asset version of Inertia, which checks only a visit |
| `versionCheck`, `AskVersion` | It asks the server if it has a new version | `router.reload` |
| `missingChunks`, `MissingChunks` | A file of the app that does not load is an error only when the server has no new version | The event `vite:preloadError` of Vite |

## What it does not do

| Work | Who does it |
| --- | --- |
| Write the declaration from the types of the server | The crate `aula-inertia`, in `typescript` |
| Read the JSON of a page for `keepVersion` | The app gives the function |
| Say who can open a page | The guards of the server |
| Draw a page, a button or an error screen | The app and its design system |
| Send the requests, and keep the history of the browser | `@inertiajs/core`. It also says which clicks of a link are for the browser. |

## How it works

- A path parameter `{name}` is one segment. A rest parameter `{...name}` is one or more segments, and a path has at most one. The path of an action can have them too: `useAction` and `post` take their values as texts.
- `InertiaLink`, `visitLink` and `navigate` take a typed link (`to`, `params`, `search`), or the `href` that a server gave as text. They follow that text as it is.
- `pushLink` is for another state of the page on the screen: its click makes no request.
- `visitQuery` visits another query of the page on the screen. The answer changes only the names of the query that the visit is about: the person can change the others before the answer comes.
- `post` ends when the visit ends: `router.post` of Inertia returns nothing, so the promise ends in `onFinish`.
- There is no React context, no effect and no manual memo. The app gives the capability in the prop `capabilities`.
