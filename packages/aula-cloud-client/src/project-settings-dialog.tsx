// The dialog Settings of a project, with the setting Visibility. Only an admin changes it: another person sees its
// value. Before more people can watch, a second dialog asks one time, with the name of the project. The new value
// comes from the server, with the page.
import type { Capabilities } from "@beff/diy";
import { LayerDialog, Select } from "@cloudflare/kumo";
import { usePage } from "@inertiajs/react";
import { useAction } from "aula-inertia/react";
import { useId, useState } from "react";

import type { CloudInertiaCapability } from "./capabilities.ts";
import type { TopBarData, Visibility } from "./generated/contract.ts";
import { VISIBILITY } from "./visibility.ts";

/** What each value means. */
const MEANS: Readonly<Record<Visibility, string>> = {
  private: "Only people who sign in can watch.",
  "public-unlisted": "Anyone with the link can watch, with no sign-in. Nothing lists the videos.",
  "public-listed": "Anyone can find and watch the published videos, with no sign-in.",
};

/** What the second dialog asks before a project named `name` gets the value. Null: it does not ask. */
const ASKS: Readonly<
  Record<Visibility, { readonly title: (name: string) => string; readonly button: string } | null | undefined>
> = {
  private: null,
  "public-unlisted": { title: (name) => `Make ${name} public?`, button: "Make public" },
  "public-listed": { title: (name) => `List ${name} for everyone?`, button: "List for everyone" },
};

export function ProjectSettingsDialog({
  capabilities,
  level,
  address,
  name,
  visibility,
  open,
  onOpenChange,
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  /** The level of the signed-in person. */
  readonly level: TopBarData["level"];
  readonly address: string;
  readonly name: string;
  readonly visibility: Visibility;
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
}) {
  const { url } = usePage();
  const change = useAction(capabilities, "/actions/project/visibility");
  const [asks, setAsks] = useState(false);
  /** The value that the second dialog asks for. It stays while the dialog closes. */
  const [asked, setAsked] = useState<Visibility>("public-unlisted");
  const label = useId();
  const about = useId();
  const set = (next: Visibility): void => {
    void change.submit(
      { address, visibility: next, back: url },
      { preserveScroll: true, preserveState: true, onSuccess: () => setAsks(false) },
    );
  };
  return (
    <>
      <LayerDialog open={open} onOpenChange={onOpenChange}>
        <LayerDialog.Content size="sm">
          <LayerDialog.Title>Settings of {name}</LayerDialog.Title>
          <LayerDialog.Body>
            <div className="flex flex-col gap-2">
              <span id={label} className="font-medium">
                Visibility
              </span>
              <Select
                aria-labelledby={label}
                aria-describedby={about}
                className="w-full"
                items={VISIBILITY}
                value={visibility}
                disabled={level !== "admin" || change.pending}
                onValueChange={(next) => {
                  if (next == null || next === visibility) return;
                  // From listed to unlisted, fewer people can find the videos.
                  if (ASKS[next] == null || visibility === "public-listed") {
                    set(next);
                    return;
                  }
                  setAsked(next);
                  setAsks(true);
                }}
              />
              <span id={about} className="text-[14px] leading-5 text-kumo-subtle">
                {MEANS[visibility]}
                {level !== "admin" && <span className="block">Only an admin changes this.</span>}
              </span>
            </div>
          </LayerDialog.Body>
        </LayerDialog.Content>
      </LayerDialog>
      <LayerDialog.Alert open={asks} onOpenChange={setAsks} dismissDisabled={change.pending}>
        <LayerDialog.Content size="sm">
          <LayerDialog.Title>{ASKS[asked]?.title(name)}</LayerDialog.Title>
          <LayerDialog.Description>{MEANS[asked]}</LayerDialog.Description>
          <LayerDialog.Body>Its drafts and its comments stay private.</LayerDialog.Body>
          <LayerDialog.Actions dismissLabel="Cancel">
            <LayerDialog.Action variant="primary" loading={change.pending} onClick={() => set(asked)}>
              {ASKS[asked]?.button}
            </LayerDialog.Action>
          </LayerDialog.Actions>
        </LayerDialog.Content>
      </LayerDialog.Alert>
    </>
  );
}
