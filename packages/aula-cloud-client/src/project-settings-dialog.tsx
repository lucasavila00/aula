// The dialog Settings of a project, with the setting Public. Only an admin changes it: another person sees its
// value. Before a project gets public, a second dialog asks one time, with the name of the project. The new value
// comes from the server, with the page.
import type { Capabilities } from "@beff/diy";
import { LayerDialog, Switch } from "@cloudflare/kumo";
import { usePage } from "@inertiajs/react";
import { useAction } from "aula-inertia/react";
import { useId, useState } from "react";

import type { CloudInertiaCapability } from "./capabilities.ts";
import type { TopBarData } from "./generated/contract.ts";

export function ProjectSettingsDialog({
  capabilities,
  level,
  address,
  name,
  isPublic,
  open,
  onOpenChange,
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  /** The level of the signed-in person. */
  readonly level: TopBarData["level"];
  readonly address: string;
  readonly name: string;
  /** Whether a person with no sign-in can watch the published videos. */
  readonly isPublic: boolean;
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
}) {
  const { url } = usePage();
  const change = useAction(capabilities, "/actions/project/visibility");
  const [asks, setAsks] = useState(false);
  const label = useId();
  const about = useId();
  const set = (next: boolean): void => {
    void change.submit(
      { address, public: next, back: url },
      { preserveScroll: true, preserveState: true, onSuccess: () => setAsks(false) },
    );
  };
  return (
    <>
      <LayerDialog open={open} onOpenChange={onOpenChange}>
        <LayerDialog.Content size="sm">
          <LayerDialog.Title>Settings of {name}</LayerDialog.Title>
          <LayerDialog.Body>
            <div className="flex items-start justify-between gap-4">
              <div className="flex min-w-0 flex-col gap-1">
                <span id={label} className="font-medium">
                  Public
                </span>
                <span id={about} className="text-[14px] leading-5 text-kumo-subtle">
                  Anyone can watch the published videos, with no sign-in.
                  {level !== "admin" && <span className="block">Only an admin changes this.</span>}
                </span>
              </div>
              <Switch
                checked={isPublic}
                disabled={level !== "admin" || change.pending}
                aria-labelledby={label}
                aria-describedby={about}
                className="aria-checked:bg-accent-fill aria-checked:ring-accent-fill"
                onCheckedChange={(next) => {
                  if (next) setAsks(true);
                  else set(false);
                }}
              />
            </div>
          </LayerDialog.Body>
        </LayerDialog.Content>
      </LayerDialog>
      <LayerDialog.Alert open={asks} onOpenChange={setAsks} dismissDisabled={change.pending}>
        <LayerDialog.Content size="sm">
          <LayerDialog.Title>Make {name} public?</LayerDialog.Title>
          <LayerDialog.Description>
            Anyone with a link can then watch each published video of this project, with no sign-in.
          </LayerDialog.Description>
          <LayerDialog.Body>Its drafts, its comments and its code stay private.</LayerDialog.Body>
          <LayerDialog.Actions dismissLabel="Cancel">
            <LayerDialog.Action variant="primary" loading={change.pending} onClick={() => set(true)}>
              Make public
            </LayerDialog.Action>
          </LayerDialog.Actions>
        </LayerDialog.Content>
      </LayerDialog.Alert>
    </>
  );
}
