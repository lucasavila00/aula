// Renders an Inertia page component with fixture props in Storybook, with no server: Inertia's
// `App` provides `usePage` with the page, and the page component renders as it does in the app,
// with a fake bag that visits, posts and copies nothing, and reads the git views from the fixture
// repositories. The bag stays out of the page props that Inertia keeps in the history state.
import type { Capabilities } from "@beff/diy";
import { App } from "@inertiajs/react";
import { cloudApp } from "aula-cloud-core";
import type { ComponentType } from "react";

import type { CloudAppCapability } from "../../../aula-cloud-client/src/capabilities.ts";
import { storyHttp } from "./fixtures.ts";

/** The bag of a story: links have their real `href`; a visit, an action and a copy do nothing. */
export const storyCapabilities: Capabilities<CloudAppCapability> = {
  inertia: {
    href: (link) => cloudApp.href(link),
    visit: () => {},
    post: async () => {},
  },
  http: storyHttp,
  clipboard: { writeText: async () => {} },
};

/** A page with the props `props` and their bag, `storyCapabilities` when they have none. */
export function PageStory<P extends { readonly capabilities?: Capabilities<CloudAppCapability> | null | undefined }>({
  component: Component,
  name,
  props,
  url,
}: {
  readonly component: ComponentType<P & { readonly capabilities: Capabilities<CloudAppCapability> }>;
  readonly name: string;
  readonly props: P;
  readonly url?: string | null | undefined;
}) {
  const data = Object.fromEntries(Object.entries(props).filter(([key]) => key !== "capabilities"));
  const capabilities = props.capabilities ?? storyCapabilities;
  const Page = (pageProps: P) => <Component {...pageProps} capabilities={capabilities} />;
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
