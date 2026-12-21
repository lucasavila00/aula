// The About dialog of the top bar: the version of the app, the commit that it was built from with
// its link, and a button that copies both for a bug report. A build with no commit shows only the
// version. The top bar opens and closes it.
import { type Ref, useState } from "react";

import { Dialog } from "./dialog.tsx";
import type { TopBarAbout } from "./parsers.ts";

export interface AboutDialogProps {
  readonly ref: Ref<HTMLDialogElement>;
  readonly about: TopBarAbout;
  /** The dialog closed, or its close button or its backdrop got a click: the host closes it. */
  readonly onClosed: () => void;
  /** Puts `text` on the clipboard. A refusal goes up to the host's handler. */
  readonly onCopy: (text: string) => Promise<void>;
}

export function AboutDialog({ ref, about, onClosed, onCopy }: AboutDialogProps) {
  const [copied, setCopied] = useState(false);
  const { name, version, commit } = about;
  const text = `${name} ${version}${commit == null ? "" : `, commit ${commit.hash}`}`;
  return (
    <Dialog
      ref={ref}
      name="about"
      title="About"
      close="Close"
      onClosed={() => {
        setCopied(false);
        onClosed();
      }}
    >
      <div className="flex items-center gap-aula-4 p-aula-4 leading-[1.5]">
        <div className="min-w-0 flex-1">
          <p className="m-0">
            {name} {version}
          </p>
          {commit != null && (
            <p className="m-0 text-fg-2">
              commit{" "}
              <a className="font-code text-focus underline" href={commit.href} target="_blank" rel="noreferrer">
                {commit.hash.slice(0, 7)}
              </a>
            </p>
          )}
        </div>
        <button
          type="button"
          className="min-h-control flex-none cursor-pointer rounded-m border border-fg-2 bg-transparent px-aula-4 text-inherit hover:bg-menu-hover focus-visible:bg-menu-hover"
          onClick={() => {
            void onCopy(text).then(() => {
              setCopied(true);
            });
          }}
        >
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
    </Dialog>
  );
}
