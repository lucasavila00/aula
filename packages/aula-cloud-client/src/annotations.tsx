// The errors and the warnings of a build, in the form of the annotations of GitHub Actions: each one has its place, what is
// wrong and how to correct it. Code mode adds its file and its line in the log.
import type { Capabilities } from "@beff/diy";
import { Button, Collapsible, Link } from "@cloudflare/kumo";
import { CaretRightIcon, WarningIcon } from "@phosphor-icons/react";
import { InertiaLink } from "aula-inertia/react";
import { type ReactNode, useState } from "react";

import type { ClipboardCapability, CloudInertiaCapability } from "./capabilities.ts";
import type { BuildRow, Finding, ShownWarnings } from "./generated/contract.ts";
import { StateIcon } from "./git-parts.tsx";
import { PageControls } from "./page-controls.tsx";
import { codeLink, findingFile, findingPlace, plural } from "./page-texts.ts";
import { RowsPart } from "./part.tsx";
import { AskAgent } from "./prompt-dialog.tsx";
import { buildPrompt } from "./prompts.ts";

const ROWS = "m-0 list-none p-0";
const ROW = "border-t border-kumo-hairline first:border-t-0";

const ERROR = <StateIcon state="failed" size={16} />;
const WARNING = <WarningIcon size={16} weight="fill" aria-hidden="true" className="flex-none text-kumo-warning" />;

/** The build that has the annotations. */
type Of = Pick<BuildRow, "space" | "address" | "commit" | "n" | "step">;

/** The file of an annotation. It opens in the tab Code, at the commit of the build. */
function FileLink({
  capabilities,
  build: { space, address, commit },
  finding,
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly build: Of;
  readonly finding: Finding;
}) {
  const { file } = finding;
  if (file == null) return null;
  const text = findingFile(finding);
  // The project has no packages.
  if (file.startsWith("node_modules/")) return <span className="font-mono text-[13px]">{text}</span>;
  return (
    <Link
      variant="plain"
      className="font-mono text-[13px]"
      render={<InertiaLink capabilities={capabilities} {...codeLink({ space, address }, { ref: commit, file })} />}
    >
      {text}
    </Link>
  );
}

function Annotation({
  capabilities,
  icon,
  build,
  codeMode,
  finding,
  place,
  line,
  onLine,
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly icon: ReactNode;
  readonly build: Of;
  readonly codeMode: boolean;
  readonly finding: Finding;
  readonly place: string | null | undefined;
  /** The number of its line in the log. */
  readonly line?: number | null | undefined;
  readonly onLine?: ((line: number) => void) | null | undefined;
}) {
  const { message, fix } = finding;
  const file = codeMode && finding.file != null;
  return (
    <li className={`flex gap-2.5 px-4 py-3 ${ROW}`}>
      <span className="mt-0.5 flex-none">{icon}</span>
      <div className="flex min-w-0 flex-1 gap-x-3 gap-y-1 upto640:flex-col">
        <div className="flex min-w-0 flex-1 flex-col gap-1 wrap-anywhere">
          {(place != null || file) && (
            <p className="m-0 flex flex-wrap items-baseline gap-x-2">
              {place != null && <strong className="font-medium text-kumo-strong">{place}</strong>}
              {file && <FileLink capabilities={capabilities} build={build} finding={finding} />}
            </p>
          )}
          <div className="max-h-96 overflow-y-auto whitespace-pre-wrap">{message}</div>
          {fix != null && (
            <p className="m-0 text-kumo-subtle">
              <span className="font-medium">Fix:</span> {fix}
            </p>
          )}
        </div>
        {line != null && onLine != null && (
          <Button variant="ghost" size="sm" className="flex-none self-start upto640:-ml-2" onClick={() => onLine(line)}>
            Log line {String(line)}
          </Button>
        )}
      </div>
    </li>
  );
}

/** The warnings. The server gives those of one group, and an open group asks for them. */
function Warnings({
  capabilities,
  build,
  codeMode,
  warnings: { groups, group, page },
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly build: Of;
  readonly codeMode: boolean;
  readonly warnings: ShownWarnings;
}) {
  /** Whether the group `group` is open. The other groups are closed. */
  const [open, setOpen] = useState(false);
  const { space, address, commit, n } = build;
  const show = (next: number, cursor: string | null | undefined): void => {
    void capabilities.inertia.post(
      "/{space}/actions/build/warnings",
      { space },
      { address, commit, n, group: next, cursor },
      { only: ["warnings"], preserveScroll: true, preserveState: true, onSuccess: () => setOpen(true) },
    );
  };
  const list = (
    <ul className={ROWS}>
      {page.items.map((finding, at) => (
        <Annotation
          key={page.start + at}
          capabilities={capabilities}
          icon={WARNING}
          build={build}
          codeMode={codeMode}
          finding={finding}
          // A group has its name above.
          place={findingPlace(finding) ?? (groups.length === 0 ? "project" : null)}
        />
      ))}
    </ul>
  );
  if (groups.length === 0) return list;
  return (
    <ul className={ROWS}>
      {groups.map(({ video, rule, count }, at) => {
        const isOpen = open && at === group;
        return (
          // The warnings of a build do not change.
          <li key={at} className={ROW}>
            <Collapsible.Root
              open={isOpen}
              onOpenChange={(next) => {
                if (next && at !== group) show(at, null);
                else setOpen(next);
              }}
            >
              <Collapsible.Trigger className="flex min-h-10 w-full items-center gap-2.5 px-4 py-2 text-left hover:bg-kumo-tint">
                <CaretRightIcon
                  size={12}
                  aria-hidden="true"
                  className={`flex-none text-kumo-subtle transition-transform ${isOpen ? "rotate-90" : ""}`}
                />
                {WARNING}
                <span className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-2 wrap-anywhere">
                  <span className="font-mono text-[13px] text-kumo-strong">{rule}</span>{" "}
                  <span className="text-kumo-subtle">{video ?? "project"}</span>
                </span>
                <span className="flex-none text-kumo-subtle tabular-nums">{count}</span>
              </Collapsible.Trigger>
              <Collapsible.Panel>
                <div className="border-t border-kumo-hairline bg-kumo-elevated">
                  {list}
                  {page.total > page.size && (
                    <div className="border-t border-kumo-hairline px-4 py-2.5">
                      <PageControls page={page} onCursor={(cursor) => show(at, cursor)} />
                    </div>
                  )}
                </div>
              </Collapsible.Panel>
            </Collapsible.Root>
          </li>
        );
      })}
    </ul>
  );
}

/** The rows of the errors of a build. */
function ErrorRows({
  capabilities,
  build,
  codeMode,
  errors,
  lines,
  onLine,
}: Pick<Parameters<typeof Annotations>[0], "build" | "codeMode" | "errors" | "lines" | "onLine"> & {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
}) {
  return (
    <ul className={ROWS}>
      {errors.map((finding, at) => (
        <Annotation
          // The errors of a build do not change.
          key={at}
          capabilities={capabilities}
          icon={ERROR}
          build={build}
          codeMode={codeMode}
          finding={finding}
          place={findingPlace(finding) ?? (codeMode && finding.file != null ? null : build.step)}
          line={lines?.[at]}
          onLine={onLine}
        />
      ))}
    </ul>
  );
}

/** The most errors of a build on the page of its draft. */
const MOST_ERRORS = 3;

/** The part with the first errors of the newest build of a draft, in code mode. The page of the build has all of them. */
export function DraftErrors({
  capabilities,
  build,
  archived,
  errors,
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability | ClipboardCapability>;
  /** Nobody changes an archived project: it has no **Ask agent**. */
  readonly archived: boolean;
  readonly build: Of & Pick<BuildRow, "id" | "branch">;
  readonly errors: readonly Finding[];
}) {
  const { space, address, commit, n } = build;
  return (
    <RowsPart
      title="Errors"
      action={
        archived ? null : <AskAgent capabilities={capabilities} prompt={buildPrompt(build, errors)} place="card" />
      }
    >
      <ErrorRows capabilities={capabilities} build={build} codeMode={true} errors={errors.slice(0, MOST_ERRORS)} />
      {errors.length > MOST_ERRORS && (
        <p className="m-0 border-t border-kumo-hairline px-4 py-3">
          <Link
            variant="plain"
            render={
              <InertiaLink
                capabilities={capabilities}
                to="/{space}/projects/{address}/builds/{commit}/{n}"
                params={{ space, address, commit, n }}
              />
            }
          >
            All {String(errors.length)} errors in the build
          </Link>
        </p>
      )}
    </RowsPart>
  );
}

/** The part with the errors, then the warnings. With none of them, it is not on the page. */
export function Annotations({
  capabilities,
  build,
  codeMode,
  errors,
  warnings,
  lines,
  onLine,
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly build: Of;
  readonly codeMode: boolean;
  readonly errors: readonly Finding[];
  readonly warnings: ShownWarnings;
  /** For each error, the number of its line in the log. Null: the log does not have it. */
  readonly lines?: readonly (number | null | undefined)[] | null | undefined;
  /** Shows a line of the log. */
  readonly onLine?: ((line: number) => void) | null | undefined;
}) {
  const { groups, page } = warnings;
  const count = groups.length === 0 ? page.total : groups.reduce((sum, group) => sum + group.count, 0);
  if (errors.length === 0 && count === 0) return null;
  const counts = [
    ...(errors.length === 0 ? [] : [plural(errors.length, "error", "errors")]),
    ...(count === 0 ? [] : [plural(count, "warning", "warnings")]),
  ];
  return (
    <RowsPart title={codeMode ? "Annotations" : "Errors and warnings"} count={counts.join(" and ")}>
      {errors.length > 0 && (
        <ErrorRows
          capabilities={capabilities}
          build={build}
          codeMode={codeMode}
          errors={errors}
          lines={lines}
          onLine={onLine}
        />
      )}
      {count > 0 && (
        <div className={ROW}>
          <Warnings capabilities={capabilities} build={build} codeMode={codeMode} warnings={warnings} />
        </div>
      )}
    </RowsPart>
  );
}
