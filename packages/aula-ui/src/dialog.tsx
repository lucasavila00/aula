// The one dialog of the player (the voices and Info) and of the About item of the top bar: a native
// `<dialog>`, modal, in the colors of the player's menu. Its head has the title and the close
// button. On a narrow or a short viewport it covers the viewport. It has no state: the host opens
// and closes the element with its `ref`, and hears of each close with `onClosed`.
import type { ReactNode, Ref } from "react";

import { Icon } from "./icon.tsx";

const DIALOG =
  "m-auto w-[min(480px,calc(100vw_-_var(--aula-space-4)*2))] max-h-[min(640px,calc(100vh_-_var(--aula-space-4)*2))] rounded-lg border-0 bg-menu p-0 text-[14px] text-fg backdrop:bg-caption-bg [&[open]]:flex [&[open]]:flex-col sheet:box-border sheet:h-dvh sheet:max-h-dvh sheet:w-screen sheet:max-w-screen sheet:rounded-none sheet:pt-[env(safe-area-inset-top,0px)] sheet:pr-[var(--aula-inset-right)] sheet:pb-[var(--aula-inset-bottom)] sheet:pl-[var(--aula-inset-left)] wide:[--aula-control:40px]";
/** The focus ring of a control of the dialog: the one of the player box (focus.ts of aula-player). */
const FOCUS =
  "[:where(&)_:focus-visible]:outline-2 [:where(&)_:focus-visible]:outline-solid [:where(&)_:focus-visible]:outline-offset-2 [:where(&)_:focus-visible]:outline-focus";

export interface DialogProps {
  readonly ref: Ref<HTMLDialogElement>;
  /** The class of the dialog, and the start of the names of its parts: `<name>-title`, `<name>-close`. */
  readonly name: string;
  readonly title: string;
  /** The name of the close button, in the language of the page. */
  readonly close: string;
  /** The close button, a click on the backdrop, or a close by the browser (Escape, `close()`). The
   * host closes the element. */
  readonly onClosed: () => void;
  readonly children: ReactNode;
}

/** The React props of a native `dialog` that call `closed` when the browser closes it (Escape, or
 * a `close()` of the host) and on a click on the dialog itself (its backdrop). */
const closing = (closed: () => void) => ({
  onClose: closed,
  onClick: (event: { target: EventTarget; currentTarget: EventTarget }) => {
    if (event.target === event.currentTarget) closed();
  },
});

export function Dialog({ ref, name, title, close, onClosed, children }: DialogProps) {
  return (
    <dialog ref={ref} className={`${name} ${DIALOG} ${FOCUS}`} aria-labelledby={`${name}-title`} {...closing(onClosed)}>
      <div className={`${name}-head flex items-center border-b border-b-menu-hover py-aula-2 pr-aula-2 pl-aula-4`}>
        <h2 id={`${name}-title`} className="m-0 flex-1 text-[16px] font-semibold">
          {title}
        </h2>
        <button
          type="button"
          className={`${name}-close grid size-control min-h-control cursor-pointer place-items-center rounded-m border-0 bg-transparent p-0 text-inherit hover:bg-menu-hover focus-visible:bg-menu-hover`}
          aria-label={close}
          onClick={onClosed}
        >
          <Icon name="close" className="size-5" />
        </button>
      </div>
      {children}
    </dialog>
  );
}
