// The About dialog of the top bar, Kumo's `LayerDialog`: the version of the app, the commit that it
// was built from with its link, and a button that copies both for a bug report. A build with no
// commit shows only the version. The top bar opens and closes it.
import { LayerDialog, Link } from "@cloudflare/kumo";
import { useState } from "react";

import type { TopBarAbout } from "./parsers.ts";

export interface AboutDialogProps {
  readonly about: TopBarAbout;
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  /** Puts `text` on the clipboard. A refusal goes up to the host's handler. */
  readonly onCopy: (text: string) => Promise<void>;
}

export function AboutDialog({ about, open, onOpenChange, onCopy }: AboutDialogProps) {
  const [copied, setCopied] = useState(false);
  const { name, version, commit } = about;
  const text = `${name} ${version}${commit == null ? "" : `, commit ${commit.hash}`}`;
  return (
    <LayerDialog
      open={open}
      onOpenChange={(next) => {
        setCopied(false);
        onOpenChange(next);
      }}
    >
      <LayerDialog.Content size="sm">
        <LayerDialog.Title>About</LayerDialog.Title>
        <LayerDialog.Body>
          <p className="m-0">
            {name} {version}
          </p>
          {commit != null && (
            <p className="m-0 text-kumo-subtle">
              commit{" "}
              <Link href={commit.href} target="_blank" rel="noreferrer" className="font-code">
                {commit.hash.slice(0, 7)}
              </Link>
            </p>
          )}
        </LayerDialog.Body>
        <LayerDialog.Actions dismissLabel="Close">
          <LayerDialog.Action
            onClick={() => {
              void onCopy(text).then(() => {
                setCopied(true);
              });
            }}
          >
            {copied ? "Copied" : "Copy"}
          </LayerDialog.Action>
        </LayerDialog.Actions>
      </LayerDialog.Content>
    </LayerDialog>
  );
}
