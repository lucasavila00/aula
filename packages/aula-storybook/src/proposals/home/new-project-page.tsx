// The page of a project with no video: its tabs and its name, then the two steps to the first
// video, as rows in a panel with the look of the home page.
import { Icon, type IconName } from "aula-ui/icon";
import type { ReactNode } from "react";

import { INSTALL } from "./address.ts";
import { AppPage } from "./app-page.tsx";
import { CopyText } from "./copy-text.tsx";
import { PageHeader } from "./page-header.tsx";
import { ProjectMenu } from "./project-menu.tsx";

const TABS: readonly { readonly label: string; readonly icon: IconName }[] = [
  { label: "Videos", icon: "video" },
  { label: "Drafts", icon: "draft" },
  { label: "History", icon: "version" },
];

/** The row of tabs of a project page, as `RepositoryTabs` of the app draws it: Videos is open. */
function ProjectTabs() {
  return (
    <div className="border-b border-kumo-line bg-kumo-base">
      <nav aria-label="Project tabs" className="mx-auto flex max-w-[1360px] gap-1 px-7 upto640:px-1">
        {TABS.map(({ label, icon }, at) => (
          <a
            key={label}
            href={`#${label.toLowerCase()}`}
            aria-current={at === 0 ? "page" : undefined}
            className={`-mb-px inline-flex min-h-10 items-center gap-1.5 border-b-2 px-3 pt-2 pb-2.5 font-medium no-underline ${
              at === 0
                ? "border-kumo-brand text-kumo-strong"
                : "border-transparent text-kumo-subtle hover:border-kumo-line hover:text-kumo-default"
            }`}
          >
            <Icon name={icon} className="size-4" />
            {label}
          </a>
        ))}
      </nav>
    </div>
  );
}

function Step({
  title,
  text,
  children,
}: {
  readonly title: string;
  readonly text: string;
  readonly children: ReactNode;
}) {
  return (
    <li className="flex flex-col gap-3 border-t border-kumo-interact p-6 first:border-t-0 upto640:p-4">
      <div className="flex flex-col gap-1">
        <h2 className="m-0 text-[17px] leading-6 font-semibold">{title}</h2>
        <p className="m-0 text-kumo-subtle">{text}</p>
      </div>
      {children}
    </li>
  );
}

export function NewProjectPage({
  name,
  onHome,
  onCopy,
}: {
  readonly name: string;
  readonly onHome?: (() => void) | null | undefined;
  readonly onCopy: (text: string) => Promise<void>;
}) {
  return (
    <AppPage project={name} tabs={<ProjectTabs />} onHome={onHome}>
      <PageHeader title={name}>
        <ProjectMenu name={name} />
      </PageHeader>
      <ol className="m-0 max-w-[720px] list-none rounded-xl border border-page-fg-2/40 bg-kumo-base p-0">
        <Step
          title="1. Connect Claude"
          text="In Claude, add a custom connector with this address. You do this one time for all projects."
        >
          <CopyText text={`https://${INSTALL}/mcp`} label="Copy the address" onCopy={onCopy} />
        </Step>
        <Step title="2. Ask for a video" text="Change the subject to yours. The new video goes to Drafts.">
          <CopyText
            text={`Make a video about strong passwords in the project “${name}”.`}
            label="Copy the sentence"
            onCopy={onCopy}
          />
        </Step>
      </ol>
    </AppPage>
  );
}
