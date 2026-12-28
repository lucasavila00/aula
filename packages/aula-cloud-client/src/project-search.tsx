// The projects of the home page of an organization, with the search above them. The text of the search is in the URL
// (`?q=`), so Back from a video shows the same search.
import type { Capabilities } from "@beff/diy";
import { Button, Empty, InputGroup } from "@cloudflare/kumo";
import { usePage } from "@inertiajs/react";
import { MagnifyingGlassIcon, XIcon } from "@phosphor-icons/react";
import { useRef, useState } from "react";

import type { ClipboardCapability, CloudInertiaCapability } from "./capabilities.ts";
import type { ProjectRow } from "./generated/contract.ts";
import { ProjectPanel } from "./project.tsx";
import { searchProjects } from "./search.ts";

const NAME = "Search projects and videos";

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
  const [text, setText] = useState(() => new URLSearchParams(url.split("?")[1]).get("q") ?? "");
  const input = useRef<HTMLInputElement>(null);
  const change = (next: string): void => {
    setText(next);
    capabilities.inertia.replace({ to: "/{org}", params: { org }, search: { q: next === "" ? null : next } });
  };
  /** The button that clears goes away, so the field takes the focus. */
  const clear = (): void => {
    change("");
    input.current?.focus();
  };
  const result = searchProjects(projects, text);
  return (
    <>
      <InputGroup>
        <InputGroup.Addon>
          <MagnifyingGlassIcon aria-hidden="true" />
        </InputGroup.Addon>
        <InputGroup.Input
          ref={input}
          type="search"
          aria-label={NAME}
          placeholder={NAME}
          autoComplete="off"
          spellCheck={false}
          className="[&::-webkit-search-cancel-button]:hidden"
          value={text}
          onChange={(event) => change(event.target.value)}
        />
        {text !== "" && (
          <InputGroup.Addon align="end">
            <InputGroup.Button
              variant="ghost"
              shape="square"
              icon={<XIcon aria-hidden="true" />}
              aria-label="Clear the search"
              onClick={clear}
            />
          </InputGroup.Addon>
        )}
      </InputGroup>
      <div role="status" className="empty:hidden">
        {result.projects.length === 0 && (
          <Empty
            title={`No project or video matches “${text}”`}
            contents={
              <Button variant="secondary" onClick={clear}>
                Clear the search
              </Button>
            }
          />
        )}
      </div>
      {result.projects.length > 0 && (
        <ul className="flex flex-col gap-6 upto640:gap-4">
          {result.projects.map((shown) => (
            <li key={shown.project.address} aria-label={`Project ${shown.project.name}`}>
              <ProjectPanel capabilities={capabilities} codeMode={codeMode} shown={shown} found={result.found} />
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
