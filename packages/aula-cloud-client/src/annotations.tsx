// The errors and the warnings of a run, in the form of the annotations of GitHub Actions: each one has its place, what is
// wrong, how to correct it, its file and its line in the log.
import type { Capabilities } from "@beff/diy";
import { Button, Collapsible } from "@cloudflare/kumo";
import { CaretRightIcon, WarningIcon } from "@phosphor-icons/react";
import { counted, countText } from "aula-ui/numbers";
import { fill } from "aula-ui/ui-catalog";
import type { ReactNode } from "react";

import type { CloudInertiaCapability } from "./capabilities.ts";
import type { RunRow, ShownWarnings } from "./generated/contract.ts";
import type { Finding } from "aula-contract";
import { StateIcon } from "./git-parts.tsx";
import { PageControls } from "./page-controls.tsx";
import { codeLink, findingFile, findingPlace } from "./page-texts.ts";
import { RowsPart } from "./part.tsx";
import { PageLink } from "./page-link.tsx";
import { useServerList } from "./use-list-search.ts";
import type { CloudStrings } from "./ui-catalog/index.ts";

const ROWS = "m-0 list-none p-0";
const ROW = "border-t border-kumo-hairline first:border-t-0";

const ERROR = <StateIcon state="failed" size={16} />;
const WARNING = <WarningIcon size={16} weight="fill" aria-hidden="true" className="flex-none text-kumo-warning" />;

/** The run that has the annotations. */
type Of = Pick<RunRow, "org" | "address" | "run" | "step"> & { readonly commit: string };

/** The file of an annotation. It opens in the tab Code, at the commit of the run. */
function FileLink({
  capabilities,
  run: { org, address, commit },
  finding,
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly run: Of;
  readonly finding: Finding;
}) {
  const { file } = finding;
  if (file == null) return null;
  const text = findingFile(finding);
  // The project has no packages.
  if (file.startsWith("node_modules/")) return <span className="font-mono text-[13px]">{text}</span>;
  return (
    <PageLink
      capabilities={capabilities}
      {...codeLink({ org, address }, { ref: commit, file })}
      className="font-mono text-[13px]"
    >
      {text}
    </PageLink>
  );
}

function Annotation({
  capabilities,
  strings,
  icon,
  run,
  finding,
  place,
  line,
  onLine,
}: {
  readonly strings: CloudStrings;
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly icon: ReactNode;
  readonly run: Of;
  readonly finding: Finding;
  readonly place: string | null | undefined;
  /** The number of its line in the log. */
  readonly line?: number | null | undefined;
  readonly onLine?: ((line: number) => void) | null | undefined;
}) {
  const { message, fix } = finding;
  const file = finding.file != null;
  return (
    <li className={`flex gap-2.5 px-4 py-3 ${ROW}`}>
      <span className="mt-0.5 flex-none">{icon}</span>
      <div className="flex min-w-0 flex-1 gap-x-3 gap-y-1 upto640:flex-col">
        <div className="flex min-w-0 flex-1 flex-col gap-1 wrap-anywhere">
          {(place != null || file) && (
            <p className="m-0 flex flex-wrap items-baseline gap-x-2">
              {place != null && <strong className="font-medium text-kumo-strong">{place}</strong>}
              {file && <FileLink capabilities={capabilities} run={run} finding={finding} />}
            </p>
          )}
          <div className="max-h-96 overflow-y-auto whitespace-pre-wrap">{message}</div>
          {fix != null && (
            <p className="m-0 text-kumo-subtle">
              <span className="font-medium">{strings.states.fix}</span> {fix}
            </p>
          )}
        </div>
        {line != null && onLine != null && (
          <Button variant="ghost" size="sm" className="flex-none self-start upto640:-ml-2" onClick={() => onLine(line)}>
            {fill(strings.states.logLine, { line })}
          </Button>
        )}
      </div>
    </li>
  );
}

/** No group of warnings is open. */
const NO_GROUP = "none";

/** The warnings. The server gives those of one group, and an open group asks for them. */
function Warnings({
  capabilities,
  strings,
  run,
  warnings: { groups, page },
}: {
  readonly strings: CloudStrings;
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly run: Of;
  readonly warnings: ShownWarnings;
}) {
  const { shown, onChange, onCursor } = useServerList(capabilities, {
    name: strings.states.annotations,
    views: [NO_GROUP, ...groups.map((_, at) => String(at))],
    names: { view: "group" },
    only: ["warnings"],
  });
  const list = page != null && (
    <ul className={ROWS}>
      {page.items.map((finding, at) => (
        <Annotation
          key={page.start + at}
          capabilities={capabilities}
          strings={strings}
          icon={WARNING}
          run={run}
          finding={finding}
          // The group has its name above.
          place={findingPlace(strings, finding)}
        />
      ))}
    </ul>
  );
  return (
    <ul className={ROWS}>
      {groups.map(({ video, rule, count }, at) => {
        const isOpen = shown === String(at);
        return (
          // The warnings of a run do not change.
          <li key={at} className={ROW}>
            <Collapsible.Root open={isOpen} onOpenChange={(next) => onChange(next ? String(at) : NO_GROUP)}>
              <Collapsible.Trigger className="flex min-h-10 w-full items-center gap-2.5 px-4 py-2 text-left hover:bg-kumo-tint">
                <CaretRightIcon
                  size={12}
                  aria-hidden="true"
                  className={`flex-none text-kumo-subtle transition-transform ${isOpen ? "rotate-90" : ""}`}
                />
                {WARNING}
                <span className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-2 wrap-anywhere">
                  <span className="font-mono text-[13px] text-kumo-strong">{rule}</span>{" "}
                  <span className="text-kumo-subtle">{video ?? strings.states.ofProject}</span>
                </span>
                <span className="flex-none text-kumo-subtle tabular-nums">{countText(count, strings)}</span>
              </Collapsible.Trigger>
              <Collapsible.Panel>
                <div className="border-t border-kumo-hairline bg-kumo-elevated">
                  {list}
                  {page != null && page.total > page.size && (
                    <div className="border-t border-kumo-hairline px-4 py-2.5">
                      <PageControls strings={strings} page={page} onCursor={onCursor} />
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

/** The rows of the errors of a run. */
function ErrorRows({
  capabilities,
  strings,
  run,
  errors,
  lines,
  onLine,
}: Pick<Parameters<typeof Annotations>[0], "run" | "errors" | "lines" | "onLine"> & {
  readonly strings: CloudStrings;
  readonly capabilities: Capabilities<CloudInertiaCapability>;
}) {
  return (
    <ul className={ROWS}>
      {errors.map((finding, at) => (
        <Annotation
          // The errors of a run do not change.
          key={at}
          capabilities={capabilities}
          strings={strings}
          icon={ERROR}
          run={run}
          finding={finding}
          place={findingPlace(strings, finding) ?? (finding.file != null ? null : run.step)}
          line={lines?.[at]}
          onLine={onLine}
        />
      ))}
    </ul>
  );
}

/** The most errors of a build on the page of its draft. */
const MOST_ERRORS = 3;

/** The part with the first errors of the newest build of a draft, in code mode. The page of the run has all of them. The
 * banner above it has **Ask agent**. */
export function DraftErrors({
  capabilities,
  strings,
  run,
  errors,
}: {
  readonly strings: CloudStrings;
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly run: Of;
  readonly errors: readonly Finding[];
}) {
  const { org, address } = run;
  return (
    <RowsPart level={2} title={strings.states.errors}>
      <ErrorRows capabilities={capabilities} strings={strings} run={run} errors={errors.slice(0, MOST_ERRORS)} />
      {errors.length > MOST_ERRORS && (
        <p className="m-0 border-t border-kumo-hairline px-4 py-3">
          <PageLink
            capabilities={capabilities}
            to="/{org}/projects/{address}/runs/{run}"
            params={{ org, address, run: run.run }}
          >
            {fill(strings.states.allErrors, { count: countText(errors.length, strings) })}
          </PageLink>
        </p>
      )}
    </RowsPart>
  );
}

/** The part with the errors, then the warnings. With none of them, it is not on the page. */
export function Annotations({
  capabilities,
  strings,
  run,
  errors,
  warnings,
  lines,
  onLine,
}: {
  readonly strings: CloudStrings;
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly run: Of;
  readonly errors: readonly Finding[];
  readonly warnings: ShownWarnings;
  /** For each error, the number of its line in the log. Null: the log does not have it. */
  readonly lines?: readonly (number | null | undefined)[] | null | undefined;
  /** Shows a line of the log. */
  readonly onLine?: ((line: number) => void) | null | undefined;
}) {
  const count = warnings.groups.reduce((sum, group) => sum + group.count, 0);
  if (errors.length === 0 && count === 0) return null;
  const ofErrors = counted(strings.states.errorCount, errors.length, strings);
  const ofWarnings = counted(strings.states.warnings, count, strings);
  return (
    <RowsPart
      level={2}
      title={strings.states.annotations}
      count={
        errors.length === 0
          ? ofWarnings
          : count === 0
            ? ofErrors
            : fill(strings.states.both, { errors: ofErrors, warnings: ofWarnings })
      }
    >
      {errors.length > 0 && (
        <ErrorRows
          capabilities={capabilities}
          strings={strings}
          run={run}
          errors={errors}
          lines={lines}
          onLine={onLine}
        />
      )}
      {count > 0 && (
        <div className={ROW}>
          <Warnings capabilities={capabilities} strings={strings} run={run} warnings={warnings} />
        </div>
      )}
    </RowsPart>
  );
}
