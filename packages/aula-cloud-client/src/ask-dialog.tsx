// The dialog that asks before an action: a person confirms it or cancels.
import { LayerDialog } from "@cloudflare/kumo";
import type { ReactNode } from "react";

export function AskDialog({
  title,
  action,
  tone,
  pending,
  open,
  onOpenChange,
  onConfirm,
  children,
}: {
  /** The question. */
  readonly title: string;
  /** The text of the button that confirms. */
  readonly action: string;
  readonly tone: "primary" | "destructive";
  /** The action runs: the dialog stays open. */
  readonly pending: boolean;
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly onConfirm: () => void;
  /** What happens. */
  readonly children: ReactNode;
}) {
  return (
    <LayerDialog.Alert open={open} onOpenChange={onOpenChange} dismissDisabled={pending}>
      <LayerDialog.Content size="sm">
        <LayerDialog.Title>
          <span className="wrap-anywhere">{title}</span>
        </LayerDialog.Title>
        <LayerDialog.Body>{children}</LayerDialog.Body>
        <LayerDialog.Actions dismissLabel="Cancel">
          <LayerDialog.Action variant={tone} loading={pending} onClick={onConfirm}>
            {action}
          </LayerDialog.Action>
        </LayerDialog.Actions>
      </LayerDialog.Content>
    </LayerDialog.Alert>
  );
}
