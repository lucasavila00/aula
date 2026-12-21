// Renders an Inertia page component with fixture props in Storybook, with no server: Inertia's
// `App` provides `usePage` with the page, and the page component renders as it does in the app,
// with a fake bag that visits, posts and copies nothing. The bag and the optional
// Artifacts fake fetch stay out of the page props that Inertia keeps in the history state.
import type { Capabilities } from "@beff/diy";
import { App } from "@inertiajs/react";
import { cloudApp } from "aula-cloud-core";
import type { ComponentType } from "react";

import type { CloudAppCapability } from "../../../aula-cloud-client/src/capabilities.ts";
import type { StoryArtifacts } from "../../../aula-cloud-client/src/pages.tsx";

/** The bag of a story: links have their real `href`; a visit, an action and a copy do nothing. */
export const storyCapabilities: Capabilities<CloudAppCapability> = {
  inertia: {
    href: (link) => cloudApp.href(link),
    visit: () => {},
    post: async () => {},
  },
  clipboard: { writeText: async () => {} },
};

/** A page with the props `props`. The bag of the props (the args of a story have it) stays out of
 * the page data; the page gets `storyCapabilities`. */
export function PageStory<P extends { readonly capabilities?: Capabilities<CloudAppCapability> | null | undefined }>({
  component: Component,
  name,
  props,
  url,
  artifacts,
}: {
  readonly component: ComponentType<P & StoryArtifacts & { readonly capabilities: Capabilities<CloudAppCapability> }>;
  readonly name: string;
  readonly props: P;
  readonly url?: string | null | undefined;
  readonly artifacts?: StoryArtifacts["artifacts"] | null | undefined;
}) {
  const data = Object.fromEntries(Object.entries(props).filter(([key]) => key !== "capabilities"));
  const Page = (pageProps: P & StoryArtifacts) => <Component {...pageProps} capabilities={storyCapabilities} />;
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
      {({ Component: Shown, props: pageProps, renderPage }) =>
        artifacts == null ? renderPage() : <Shown {...pageProps} artifacts={artifacts} />
      }
    </App>
  );
}
