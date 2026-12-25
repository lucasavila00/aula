// The errors of a build. Code mode shows each one alone, with the link of its file.
import type { Capabilities } from "@beff/diy";
import { Link } from "@cloudflare/kumo";
import { Link as InertiaLink } from "aula-inertia/react";

import type { CloudInertiaCapability } from "./capabilities.ts";
import type { Finding } from "./generated/contract.ts";
import { StateIcon } from "./git-parts.tsx";
import { pageLink } from "./links.ts";
import { codeUrl } from "./page-texts.ts";
import { Part } from "./part.tsx";

/** The video and the chapter of a finding, or null when it is of the repository. */
const videoOf = ({ video, chapterNumber }: Finding): string | null | undefined =>
  video == null ? null : `${video}${chapterNumber == null ? "" : `, chapter ${String(chapterNumber)}`}`;

const fileOf = ({ file, line }: Finding): string | null | undefined =>
  file == null ? null : `${file}${line == null ? "" : `:${String(line)}`}`;

/** The errors of a build as one text, for a person who does not see the code. */
export const errorsText = (errors: readonly Finding[]): string =>
  errors
    .map((error) => {
      const place = videoOf(error) ?? fileOf(error);
      return `${place == null ? "" : `${place}: `}${error.message}${error.fix == null ? "" : `\n  fix: ${error.fix}`}`;
    })
    .join("\n");

/** The errors of the build of `commit`. An error with no place is the end of the output of `step`. */
export function Errors({
  capabilities,
  address,
  commit,
  step,
  errors,
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly address: string;
  readonly commit: string;
  readonly step: string | null | undefined;
  readonly errors: readonly Finding[];
}) {
  return (
    <Part title="Errors">
      <ul className="m-0 flex list-none flex-col gap-4 p-0">
        {errors.map((error, at) => {
          const { message, fix, rule, file } = error;
          const place = fileOf(error);
          const name = videoOf(error) ?? (place == null && rule == null ? step : null);
          return (
            // The list of an ended build does not change.
            <li key={at} className="flex gap-2">
              <span className="mt-0.5 flex-none">
                <StateIcon state="failed" size={16} />
              </span>
              <div className="flex min-w-0 flex-col gap-1 text-[14px] leading-5 wrap-anywhere">
                {(name != null || place != null) && (
                  <p className="m-0 flex flex-wrap items-baseline gap-x-2">
                    {name != null && <strong className="font-medium">{name}</strong>}
                    {/* The repository has no packages. */}
                    {file != null && file.startsWith("node_modules/") && (
                      <span className="font-mono text-[13px]">{place}</span>
                    )}
                    {file != null && !file.startsWith("node_modules/") && (
                      <Link
                        variant="plain"
                        className="font-mono text-[13px]"
                        render={
                          <InertiaLink
                            capabilities={capabilities}
                            {...pageLink(codeUrl(address, { ref: commit, file }))}
                          />
                        }
                      >
                        {place}
                      </Link>
                    )}
                  </p>
                )}
                <div className="max-h-96 overflow-y-auto whitespace-pre-wrap">
                  {message}
                  {rule != null && <span className="font-mono text-[13px] text-kumo-subtle"> ({rule})</span>}
                </div>
                {fix != null && <p className="m-0 text-kumo-subtle">Fix: {fix}</p>}
              </div>
            </li>
          );
        })}
      </ul>
    </Part>
  );
}
