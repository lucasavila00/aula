// The "…" menu of a draft, a version, a commit and a build, with its last item Info. Its dialog shows the
// version of aula that made the videos, the version of the app, and the ids of the voices.
import { DropdownMenu, LayerDialog } from "@cloudflare/kumo";
import { type ReactNode, useState } from "react";

import type { Info } from "./generated/contract.ts";
import { MoreMenu } from "./more-menu.tsx";

export function InfoMenu({
  name,
  info,
  app,
  children,
}: {
  /** What the menu is about, for a screen reader. */
  readonly name: string;
  /** Null when there are no videos: the menu then has no Info. */
  readonly info: Info | null | undefined;
  /** The version of the app. */
  readonly app: string;
  /** The items above Info. */
  readonly children?: ReactNode | null | undefined;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <MoreMenu name={name}>
        {children}
        {info != null && <DropdownMenu.Item onClick={() => setOpen(true)}>Info</DropdownMenu.Item>}
      </MoreMenu>
      {info != null && (
        <LayerDialog open={open} onOpenChange={setOpen}>
          <LayerDialog.Content size="sm">
            <LayerDialog.Title>Info</LayerDialog.Title>
            <LayerDialog.Body>
              <div className="flex flex-col gap-4">
                <div>
                  <p className="m-0">Made with aula {info.aula}</p>
                  <p className="m-0 text-kumo-subtle">This app is on aula {app}</p>
                </div>
                {info.voices.map(({ videos, narrator, others }) => (
                  <div key={videos.join("\n")} className="flex flex-col gap-1">
                    {info.voices.length > 1 && <p className="m-0 font-medium wrap-anywhere">{videos.join(", ")}</p>}
                    <dl className="m-0 grid grid-cols-[max-content_minmax(0,1fr)] gap-x-4 gap-y-1 wrap-anywhere">
                      <dt className="text-kumo-subtle">Narrator</dt>
                      <dd className="m-0">{narrator}</dd>
                      {others.length > 0 && (
                        <>
                          <dt className="text-kumo-subtle">Other voices</dt>
                          <dd className="m-0">{others.join(", ")}</dd>
                        </>
                      )}
                    </dl>
                  </div>
                ))}
              </div>
            </LayerDialog.Body>
          </LayerDialog.Content>
        </LayerDialog>
      )}
    </>
  );
}
