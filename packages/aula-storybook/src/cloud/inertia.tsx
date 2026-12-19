// Renders an Inertia page component with fixture props in Storybook, with no server: Inertia's
// `App` provides `usePage` and `Link` with the page, and the page component renders as it does in
// the app. The optional Artifacts fake fetch stays out of the page props that Inertia keeps in the
// history state.
import { App } from "@inertiajs/react";
import type { ComponentType } from "react";

import type { StoryArtifacts } from "../../../aula-cloud-client/src/pages.tsx";

export function PageStory<P extends Record<string, unknown>>({
  component: Component,
  name,
  props,
  url,
  artifacts,
}: {
  readonly component: ComponentType<P & StoryArtifacts>;
  readonly name: string;
  readonly props: P;
  readonly url?: string | null | undefined;
  readonly artifacts?: StoryArtifacts["artifacts"] | null | undefined;
}) {
  return (
    <App
      initialComponent={Component}
      resolveComponent={() => Component}
      initialPage={{
        component: name,
        props: { errors: {}, ...props },
        url: url ?? "/",
        version: null,
        rescuedProps: [],
        flash: {},
        rememberedState: {},
      }}
    >
      {({ Component: Page, props: pageProps, renderPage }) =>
        artifacts == null ? renderPage() : <Page {...pageProps} artifacts={artifacts} />
      }
    </App>
  );
}
