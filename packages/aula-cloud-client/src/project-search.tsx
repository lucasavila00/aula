// The projects of the home page of an organization, with the search and the choice above them. The text of the search is in
// the URL (`?q=`), so Back from a video shows the same search.
import type { Capabilities } from "@beff/diy";
import { usePage, useRemember } from "@inertiajs/react";

import type { ClipboardCapability, CloudInertiaCapability } from "./capabilities.ts";
import type { ProjectRow } from "./generated/contract.ts";
import { EmptyList, ListHead } from "./list-head.tsx";
import { ProjectPanel } from "./project.tsx";
import { searchProjects } from "./search.ts";
import { useListSearch } from "./use-list-search.ts";

export function ProjectSearch({
  capabilities,
  codeMode,
  org,
  projects,
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability | ClipboardCapability>;
  readonly codeMode: boolean;
  readonly org: string;
  readonly projects: readonly ProjectRow[];
}) {
  const { url } = usePage();
  const [chosen, setChosen] = useRemember<"active" | "archived">("active", "projects");
  const search = useListSearch("Search projects and videos", new URLSearchParams(url.split("?")[1]).get("q"), (text) =>
    capabilities.inertia.replace({ to: "/{org}", params: { org }, search: { q: text === "" ? null : text } }),
  );
  const { projects: found, found: parts } = searchProjects(projects, search.text);
  // Only an admin gets archived projects. With none, there is nothing to choose.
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
        search={search}
        choice={
          hasArchived
            ? {
                name: "Which projects",
                value,
                options: [
                  { id: "active", word: "Active", count: active.length },
                  { id: "archived", word: "Archived", count: archived.length },
                ],
                onChange: setChosen,
              }
            : null
        }
      />
      {shown.length === 0 ? (
        <EmptyList
          search={search}
          what={hasArchived ? `${value} project or video` : "project or video"}
          title="No active project"
        />
      ) : (
        <ul className="flex flex-col gap-6 upto640:gap-4">
          {shown.map((one) => (
            <li key={one.project.address} aria-label={`Project ${one.project.name}`}>
              <ProjectPanel capabilities={capabilities} codeMode={codeMode} shown={one} found={parts} />
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
