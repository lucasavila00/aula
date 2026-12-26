// Renders an Inertia page component with fixture props in Storybook, with no server: Inertia's
// `App` provides `usePage` with the page, and the page component renders as it does in the app,
// with a fake bag that visits, posts and copies nothing. The bag stays out of the page props that Inertia keeps in the history state.
import { Capabilities } from "@beff/diy";
import { App, router } from "@inertiajs/react";
import type { ComponentType } from "react";

import { cloudApp } from "../../../aula-cloud-client/src/app.ts";
import { calendar } from "../../../aula-cloud-client/src/calendar.ts";
import type { CloudAppCapability } from "../../../aula-cloud-client/src/capabilities.ts";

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
    post: async () => {},
  },
  http: () => Promise.reject(new Error("The Storybook has no server.")),
  clipboard: { writeText: async () => {} },
  calendar: calendar(window, () => window.Date.parse(NOW), ZONE),
  // The toolbar of the Storybook sets the mode.
  appearance: { choice: () => "automatic", mode: () => "light", choose: () => {}, subscribe: () => () => {} },
});

type Post = typeof storyCapabilities.inertia.post;
/** An action that the server did. `props` are those of the page that it gives. */
export const doneWith =
  (props: object): Post =>
  async (_action, _body, options) => {
    options?.onSuccess?.({
      component: "",
      props: { errors: {}, ...props },
      url: "/",
      version: null,
      rescuedProps: [],
      flash: {},
      rememberedState: {},
    });
  };
/** An action that the server did: the page has what it gives already. */
export const done = doneWith({});

/** A page with the props `props`. The bag of the props (the args of a story have it) stays out of
 * the page data; the page gets `storyCapabilities`, with `http` and `post`. */
export function PageStory<P extends { readonly capabilities?: object | null | undefined }>({
  component: Component,
  name,
  props,
  url,
  http,
  post,
}: {
  readonly component: ComponentType<P & { readonly capabilities: Capabilities<CloudAppCapability> }>;
  readonly name: string;
  readonly props: P;
  readonly url?: string | null | undefined;
  /** The network: by default, none. */
  readonly http?: typeof storyCapabilities.http | null | undefined;
  /** What an action does: by default, nothing. */
  readonly post?: Post | null | undefined;
}) {
  const data = Object.fromEntries(Object.entries(props).filter(([key]) => key !== "capabilities"));
  const { inertia } = storyCapabilities;
  const bag = {
    ...storyCapabilities,
    http: http ?? storyCapabilities.http,
    inertia: post == null ? inertia : { ...inertia, post },
  };
  const Page = (pageProps: P) => <Component {...pageProps} capabilities={bag} />;
  return (
    <App
      initialComponent={Page}
      resolveComponent={() => Page}
      initialPage={{
        component: name,
        props: { errors: {}, ...data },
        url: url ?? "/",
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
