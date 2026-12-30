// What each page of the web app is in: the top bar, then one column on the grey background.
import type { Capabilities } from "@beff/diy";
import { usePage } from "@inertiajs/react";
import type { ReactNode } from "react";

import type { CloudInertiaCapability, CloudShellCapability, TextsCapability } from "./capabilities.ts";
import { DocumentHead } from "./document-head.tsx";
import type { PageHead, TopBarData } from "./generated/contract.ts";
import { FOCUS, TopBar, type TopBarProps } from "./top-bar.tsx";

/** The look of every page of the app: the mockup's 14 px/20 px text on Kumo's light tokens. */
export const PAGE = "font-app text-[14px] leading-5 text-kumo-default";
/** The shell of the pages: one column of 1360 px with the gutter of the mockup. */
const SHELL = "mx-auto flex max-w-[1360px] flex-col gap-6 px-10 pt-8 pb-16 upto640:gap-4 upto640:px-4 upto640:pt-5";

/** What the profile menu of the bar does. A page of no organization of the person has no settings. After a change of a
 * setting, the server sends the browser back to the page `back` (303): Inertia loads its new props and keeps the open
 * menu. */
export const profileActions = (
  capabilities: Capabilities<CloudInertiaCapability | TextsCapability>,
  { org, user }: TopBarData,
  back: string,
): Pick<TopBarProps, "onSignOut" | "onCodeModeChange"> => {
  /** Ends the session in the app and at the issuer. */
  const onSignOut = (): void => {
    if (user != null) capabilities.texts.forget(user);
    void capabilities.inertia.post("/actions/sign-out", {}, {});
  };
  if (org == null) return { onSignOut };
  const stays = { preserveState: true, preserveScroll: true };
  return {
    onSignOut,
    onCodeModeChange: (codeMode) =>
      void capabilities.inertia.post("/{org}/actions/code-mode", { org }, { codeMode, back }, stays),
  };
};

/** A page of the app: the top bar, then the page on its grey background. `isolate`: the menus and the dialogs are after the
 * app in the body, with no `z-index`. With no layer of its own, a sticky header of the page (`z-10`) shows above them. */
export function Shell({
  capabilities,
  bar,
  head,
  children,
}: {
  readonly capabilities: Capabilities<CloudShellCapability>;
  readonly bar: TopBarData;
  readonly head: PageHead;
  readonly children: ReactNode;
}) {
  const { url } = usePage();
  return (
    <div className="isolate min-h-dvh bg-page-canvas">
      <DocumentHead head={head} />
      <TopBar
        capabilities={capabilities}
        data={bar}
        {...profileActions(capabilities, bar, url)}
        onCopy={(text) => capabilities.clipboard.writeText(text)}
      />
      <main className={`app-page ${PAGE} ${SHELL} ${FOCUS}`}>{children}</main>
    </div>
  );
}
