// Renders an Inertia page component with fixture props in Storybook, with no server: Inertia's
// `App` provides `usePage` with the page, and the page component renders as it does in the app,
// with a fake bag that visits, posts and copies nothing. The bag stays out of the page props that Inertia keeps in the history state.
import { Capabilities } from "@beff/diy";
import { App, router } from "@inertiajs/react";
import { type ComponentType, useState } from "react";

import { cloudApp } from "aula-cloud-client/app";
import { calendar } from "aula-cloud-client/calendar";
import type { CloudAppCapability } from "aula-cloud-client/capabilities";

import { fileLinesOf } from "./repository.ts";

/** The time zone of the team of the stories, and "now": 22 December, 14:00 there. The pictures are the same on each
 * computer. */
const ZONE = "America/Sao_Paulo";
export const NOW = "2026-12-22T17:00:00.000Z";

// The page of a build that is not ended asks the server for its data again each 2 seconds. The Storybook has no server, and
// Inertia shows an answer that is not of Inertia in a dialog over the page. So no request of its router starts here: the
// visits and the actions of a story go to its bag.
router.on("before", () => false);

/** The bag of a story: links have their real `href`; a visit, an action and a copy do nothing. */
export const storyCapabilities = Capabilities.create<CloudAppCapability>({
  inertia: {
    href: (link) => cloudApp.href(link),
    visit: () => {},
    visitQuery: () => {},
    replace: () => {},
    push: () => {},
    post: async () => {},
  },
  // The changed lines of a file are the only answer of the server that the stories have by default.
  http: async (input) => {
    const { pathname, searchParams } = new URL(new Request(input).url);
    if (pathname !== "/lines") throw new Error("The Storybook has no server.");
    return Response.json(fileLinesOf(searchParams));
  },
  clipboard: { writeText: async () => {} },
  calendar: calendar(window, () => window.Date.parse(NOW), ZONE),
  // No text stays: each story starts with an empty box.
  texts: {
    read: () => "",
    write: () => {},
    send: () => {},
    taken: () => {},
    notTaken: () => {},
    keepSent: () => {},
    forget: () => {},
  },
  // The frame of a story has no player that says that it started: the error never comes.
  timer: () => () => {},
  // The toolbar of the Storybook sets the mode.
  appearance: {
    choice: () => "automatic",
    mode: () => (document.documentElement.getAttribute("data-mode") === "dark" ? "dark" : "light"),
    choose: () => {},
    subscribe: () => () => {},
  },
});

type Post = typeof storyCapabilities.inertia.post;
/** A page with the props `props` and the URL `url`. The bag of the props (the args of a story have it) stays out of
 * the page data; the page gets `storyCapabilities`, with `http`, `visit` and `post`. A click on a tab of a draft shows the
 * page at the URL of the tab. */
export function PageStory<P extends object>({
  component: Component,
  name,
  props,
  url,
  http,
  visit,
  post,
}: {
  readonly component: ComponentType<P & { readonly capabilities: Capabilities<CloudAppCapability> }>;
  readonly name: string;
  readonly props: P;
  readonly url?: string | null | undefined;
  /** The network: by default, it has only the changed lines of a file. */
  readonly http?: typeof storyCapabilities.http | null | undefined;
  /** What a visit does: by default, nothing. */
  readonly visit?: typeof storyCapabilities.inertia.visit | null | undefined;
  /** What an action does: by default, nothing. */
  readonly post?: Post | null | undefined;
}) {
  const data = Object.fromEntries(Object.entries(props).filter(([key]) => key !== "capabilities"));
  const [at, setAt] = useState(url ?? "/");
  const { inertia } = storyCapabilities;
  const bag = {
    ...storyCapabilities,
    http: http ?? storyCapabilities.http,
    inertia: {
      ...inertia,
      ...(visit != null && { visit, visitQuery: (to, _, options) => visit(to, options) }),
      ...(post != null && { post }),
      push: (link) => setAt(link.href ?? cloudApp.href(link)),
    } satisfies typeof inertia,
  };
  const Page = (pageProps: P) => <Component {...pageProps} capabilities={bag} />;
  return (
    <App
      key={at}
      initialComponent={Page}
      resolveComponent={() => Page}
      initialPage={{
        component: name,
        props: { errors: {}, ...data },
        url: at,
        version: null,
        rescuedProps: [],
        flash: {},
        rememberedState: {},
      }}
    >
      {({ renderPage }) => renderPage()}
    </App>
  );
}
