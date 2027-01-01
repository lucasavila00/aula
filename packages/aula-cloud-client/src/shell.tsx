// What each page of the web app is in: the top bar, then one column on the grey background.
import type { Capabilities } from "@beff/diy";
import type { ReactNode } from "react";

import type { CloudInertiaCapability, CloudShellCapability, TextsCapability } from "./capabilities.ts";
import { DocumentHead } from "./document-head.tsx";
import type { PageHead, TopBarData } from "./generated/contract.ts";
import { FOCUS, TopBar } from "./top-bar.tsx";

/** The look of every page of the app: the mockup's 14 px/20 px text on Kumo's light tokens. */
export const PAGE = "font-app text-[14px] leading-5 text-kumo-default";
/** The shell of the pages: one column of 1360 px with the gutter of the mockup. */
const SHELL = "mx-auto flex max-w-[1360px] flex-col gap-6 px-10 pt-8 pb-16 upto640:gap-4 upto640:px-4 upto640:pt-5";

/** Ends the session of `user` in the app and at the issuer. */
export const signOut =
  (capabilities: Capabilities<CloudInertiaCapability | TextsCapability>, { user }: TopBarData) =>
  (): void => {
    if (user != null) capabilities.texts.forget(user);
    void capabilities.inertia.post("/actions/sign-out", {}, {});
  };

/** A page of the app: the top bar, then the page on its grey background. `isolate`: the menus and the dialogs are after the
 * app in the body, with no `z-index`. With no layer of its own, a sticky header of the page (`z-10`) shows above them. */
export function Shell({
  capabilities,
  bar,
  head,
  title,
  children,
}: {
  readonly capabilities: Capabilities<CloudShellCapability>;
  readonly bar: TopBarData;
  readonly head: PageHead;
  /** What the title of the tab of the browser says before that of the server, in the language of the page. */
  readonly title?: string | null | undefined;
  readonly children: ReactNode;
}) {
  return (
    <div className="isolate min-h-dvh bg-page-canvas">
      <DocumentHead head={title == null ? head : { ...head, title: `${title} · ${head.title}` }} />
      <TopBar
        capabilities={capabilities}
        data={bar}
        onSignOut={signOut(capabilities, bar)}
        onCopy={(text) => capabilities.clipboard.writeText(text)}
      />
      <main className={`app-page ${PAGE} ${SHELL} ${FOCUS}`}>{children}</main>
    </div>
  );
}
