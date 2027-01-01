// The About dialog of the top bar, Kumo's `LayerDialog`: the version of the app, the commit that it
// was built from with its link, and a button that copies both for a bug report. The top bar opens and closes it.
import { LayerDialog, Link, Text } from "@cloudflare/kumo";
import { useState } from "react";

import type { TopBarAbout } from "./generated/contract.ts";
import type { CloudStrings } from "./ui-catalog/index.ts";

export interface AboutDialogProps {
  readonly strings: CloudStrings;
  readonly about: TopBarAbout;
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  /** Puts `text` on the clipboard. A refusal goes up to the host's handler. */
  readonly onCopy: (text: string) => Promise<void>;
}

export function AboutDialog({ strings: { about: strings }, about, open, onOpenChange, onCopy }: AboutDialogProps) {
  const [copied, setCopied] = useState(false);
  const { name, version, commit } = about;
  const text = `${name} ${version}, commit ${commit.hash}`;
  return (
    <LayerDialog
      open={open}
      onOpenChange={(next) => {
        setCopied(false);
        onOpenChange(next);
      }}
    >
      <LayerDialog.Content size="sm">
        <LayerDialog.Title>{strings.title}</LayerDialog.Title>
        <LayerDialog.Body>
          <p className="m-0">
            {name} {version}
          </p>
          <Text variant="secondary">
            {strings.commit}{" "}
            <Link href={commit.href} target="_blank" rel="noreferrer" className="font-code">
              {commit.hash.slice(0, 7)}
            </Link>
          </Text>
        </LayerDialog.Body>
        <LayerDialog.Actions dismissLabel={strings.close}>
          <LayerDialog.Action
            onClick={() => {
              void onCopy(text).then(() => {
                setCopied(true);
              });
            }}
          >
            {copied ? strings.copied : strings.copy}
          </LayerDialog.Action>
        </LayerDialog.Actions>
      </LayerDialog.Content>
    </LayerDialog>
  );
}
