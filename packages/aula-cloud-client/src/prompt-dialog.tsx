// The dialog with a prompt to copy (prompts.ts): of an item of a "…" menu, of an issue, and of a thread of a
// draft.
import type { Capabilities } from "@beff/diy";
import { Button, LayerDialog, Table, Text } from "@cloudflare/kumo";
import { RobotIcon } from "@phosphor-icons/react";
import { useState } from "react";

import type { ClipboardCapability } from "./capabilities.ts";
import { CopyText } from "./copy-text.tsx";
import type { PromptText, Ways } from "./prompts.ts";

/** The two ways of a prompt, side by side. */
function WaysTable({ ways: { names, facts } }: { readonly ways: Ways }) {
  return (
    <Table layout="fixed">
      <colgroup>
        <col className="w-[76px]" />
        <col />
        <col />
      </colgroup>
      <Table.Header>
        <Table.Row>
          <Table.Head />
          {names.map((name) => (
            <Table.Head key={name} className="align-bottom">
              {name}
            </Table.Head>
          ))}
        </Table.Row>
      </Table.Header>
      <Table.Body>
        {facts.map(({ name, values }) => (
          <Table.Row key={name} className="align-top">
            <Table.Cell className="text-kumo-subtle">{name}</Table.Cell>
            {values.map((value) => (
              <Table.Cell key={value} className="wrap-anywhere">
                {value}
              </Table.Cell>
            ))}
          </Table.Row>
        ))}
      </Table.Body>
    </Table>
  );
}

export function PromptDialog({
  capabilities,
  prompt,
  open,
  onOpenChange,
}: {
  readonly capabilities: Capabilities<ClipboardCapability>;
  /** None before the first opening. */
  readonly prompt: PromptText | null | undefined;
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
}) {
  return (
    <LayerDialog open={open} onOpenChange={onOpenChange}>
      <LayerDialog.Content>
        <LayerDialog.Title>{prompt?.title}</LayerDialog.Title>
        <LayerDialog.Description>
          {prompt?.description ?? "Your agent makes this change in a draft. You then review it and publish it."}
        </LayerDialog.Description>
        <LayerDialog.Body>
          {prompt != null && (
            <div className="flex flex-col gap-3">
              <CopyText capabilities={capabilities} text={prompt.text} label="Copy the prompt" />
              {prompt.example != null && <Text variant="secondary">{prompt.example}</Text>}
              {prompt.ways != null && <WaysTable ways={prompt.ways} />}
              {prompt.options != null && (
                <div className="text-[14px] leading-5 text-kumo-subtle">
                  <p className="m-0">You can also ask for:</p>
                  <ul className="m-0 mt-1 list-disc pl-5">
                    {prompt.options.map((option) => (
                      <li key={option}>{option}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </LayerDialog.Body>
      </LayerDialog.Content>
    </LayerDialog>
  );
}

/** The dialog of a prompt, and the function that opens it: for the items of a "…" menu. */
export function usePromptDialog(capabilities: Capabilities<ClipboardCapability>) {
  const [open, setOpen] = useState(false);
  /** The prompt of the dialog. It stays while the dialog closes. */
  const [prompt, setPrompt] = useState<PromptText | null | undefined>(null);
  return {
    ask: (next: PromptText): void => {
      setPrompt(next);
      setOpen(true);
    },
    dialog: <PromptDialog capabilities={capabilities} prompt={prompt} open={open} onOpenChange={setOpen} />,
  };
}

/** The look of **Ask agent** at each place. */
const PLACES = { page: "primary", state: "secondary" } as const;

/** The button **Ask agent** of a draft or of a download, with the dialog of its prompt. */
export function AskAgent({
  capabilities,
  prompt,
  place,
}: {
  readonly capabilities: Capabilities<ClipboardCapability>;
  readonly prompt: PromptText;
  /** The main action of a page, or what a person can do in a state. */
  readonly place: keyof typeof PLACES;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        variant={PLACES[place]}
        size="sm"
        icon={<RobotIcon size={14} aria-hidden="true" />}
        onClick={() => setOpen(true)}
      >
        Ask agent
      </Button>
      <PromptDialog capabilities={capabilities} prompt={prompt} open={open} onOpenChange={setOpen} />
    </>
  );
}
