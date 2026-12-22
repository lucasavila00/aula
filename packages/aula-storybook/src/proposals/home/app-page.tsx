// The frame of a page of the mock: the real top bar of the app on made-up data, an optional row of
// tabs, and the column of the page on its grey background.
import { TopBar, type TopBarData } from "aula-ui";
import type { ReactNode } from "react";

const BAR: Omit<TopBarData, "path"> = {
  home: "#",
  projects: [],
  user: "ana@acme.test",
  email: "ana@acme.test",
  codeMode: false,
  about: { name: "aula-cloud", version: "0.0.0", commit: null },
  signIn: null,
};

export function AppPage({
  project,
  tabs,
  onHome,
  children,
}: {
  /** The name of the project of the page. Without it, the page is the home page. */
  readonly project?: string | null | undefined;
  readonly tabs?: ReactNode | null | undefined;
  /** Called on a link of the top bar. */
  readonly onHome?: (() => void) | null | undefined;
  readonly children: ReactNode;
}) {
  const path: TopBarData["path"] = [
    project == null
      ? { kind: "projects", name: "Projects", href: "#" }
      : { kind: "project", name: project, href: "#project" },
  ];
  return (
    <div className="min-h-dvh bg-kumo-tint font-app text-[14px] leading-5 text-kumo-default">
      <TopBar
        data={{ ...BAR, path }}
        onNavigate={(href) => {
          if (href === BAR.home) onHome?.();
        }}
        onCopy={() => Promise.resolve()}
      />
      {tabs}
      <main className="mx-auto flex max-w-[1360px] flex-col gap-6 px-10 pt-8 pb-16 upto640:gap-4 upto640:px-4 upto640:pt-5">
        {children}
      </main>
    </div>
  );
}
