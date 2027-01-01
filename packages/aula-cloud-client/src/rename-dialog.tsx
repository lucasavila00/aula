// The dialog that renames a draft. Only the name changes: the branch and the links stay.
import type { Capabilities } from "@beff/diy";
import { usePage } from "@inertiajs/react";
import { useRef, useState } from "react";

import type { CloudInertiaCapability } from "./capabilities.ts";
import { FormDialog } from "./form-dialog.tsx";
import { type BranchProps, type NameErrors, nameErrorsParser } from "./generated/contract.ts";
import { useAction } from "aula-inertia/react";
import { fill } from "aula-ui/ui-catalog";
import { NameField } from "./name-fields.tsx";
import type { CloudStrings } from "./ui-catalog/index.ts";

export function RenameDialog({
  capabilities,
  strings,
  draft: { org, address, branch, name },
  open,
  onOpenChange,
}: {
  readonly strings: CloudStrings;
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly draft: Pick<BranchProps, "org" | "address" | "branch" | "name">;
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
}) {
  const { url } = usePage();
  const field = useRef<HTMLInputElement>(null);
  const rename = useAction(capabilities, "/{org}/actions/draft/rename", { org });
  /** The name that the person types, or null while it is the name of the draft. */
  const [typed, setTyped] = useState<string | null | undefined>(null);
  const [error, setError] = useState<NameErrors["name"]>(null);
  const change = (next: boolean): void => {
    setTyped(null);
    setError(null);
    onOpenChange(next);
  };
  const submit = (): void => {
    const next = (typed ?? name).trim();
    if (next === name) {
      change(false);
      return;
    }
    void rename.submit(
      { address, branch, name: next, back: url },
      {
        preserveScroll: true,
        onSuccess: () => change(false),
        onError: (refused) => {
          setError(nameErrorsParser.parse(refused).name);
          field.current?.focus();
        },
      },
    );
  };
  return (
    <FormDialog
      strings={strings}
      title={fill(strings.draft.renameTitle, { name })}
      action={strings.draft.rename}
      pending={rename.pending}
      open={open}
      onOpenChange={change}
      field={field}
      onSubmit={submit}
    >
      <NameField
        strings={strings}
        ref={field}
        value={typed ?? name}
        onChange={(value) => {
          setTyped(value);
          setError(null);
        }}
        error={error}
        readOnly={rename.pending}
      />
    </FormDialog>
  );
}
