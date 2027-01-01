// The projects of the home page of an organization, with the search and the choice above them. The two are in
// the URL, so Back from a video shows the same projects.
import type { Capabilities } from "@beff/diy";

import type { CalendarCapability, ClipboardCapability, CloudInertiaCapability } from "./capabilities.ts";
import type { ProjectRow, Right } from "./generated/contract.ts";
import { EmptyList, ListHead } from "./list-head.tsx";
import { ProjectPanel } from "./project.tsx";
import { searchProjects } from "./search.ts";
import { usePageList } from "./use-list-search.ts";
import { fill } from "aula-ui/ui-catalog";
import type { CloudStrings } from "./ui-catalog/index.ts";

export function ProjectSearch({
  capabilities,
  strings,
  codeMode,
  rights,
  projects,
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability | ClipboardCapability | CalendarCapability>;
  readonly strings: CloudStrings;
  readonly codeMode: boolean;
  readonly rights: readonly Right[];
  readonly projects: readonly ProjectRow[];
}) {
  const {
    search,
    value: chosen,
    onChange,
  } = usePageList(capabilities, { name: strings.home.search, views: ["active", "archived"] });
  const { projects: found, words } = searchProjects(projects, search.text);
  // Only an organization admin gets archived projects. With none, there is nothing to choose.
  const hasArchived = projects.some(({ archived }) => archived != null);
  const value = hasArchived ? chosen : "active";
  const [active, archived] = [
    found.filter(({ project }) => project.archived == null),
    found.filter(({ project }) => project.archived != null),
  ];
  const shown = value === "active" ? active : archived;
  return (
    <>
      <ListHead
        strings={strings}
        search={search}
        choice={
          hasArchived
            ? {
                name: strings.home.which,
                value,
                options: [
                  { id: "active", word: strings.home.active, count: active.length },
                  { id: "archived", word: strings.home.archived, count: archived.length },
                ],
                onChange,
              }
            : null
        }
      />
      {shown.length === 0 ? (
        <EmptyList strings={strings} search={search} title={strings.home.noActive} />
      ) : (
        <ul className="flex flex-col gap-6 upto640:gap-4">
          {shown.map((one) => (
            <li key={one.project.address} aria-label={fill(strings.project.named, { name: one.project.name })}>
              <ProjectPanel
                capabilities={capabilities}
                strings={strings}
                codeMode={codeMode}
                rights={rights}
                shown={one}
                words={words}
              />
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
