// The loading screen of the page (skeleton.ts), as the page's script sees it: it starts, and it leaves the document for
// good when the page shows its content and React has rendered. A page with no loading screen (a document that did not come
// from the build) has none: every call does nothing.

import type { Capabilities } from "@beff/diy";
import { once, type RunStorageCapability } from "aula-engine";

import type { DocumentCapability } from "../capabilities.ts";

/** The loading screen of the page's document, made on its first use. It is in the page's HTML, and shows the load of
 * the page. */
export const getSplashMemoized = (capabilities: Capabilities<DocumentCapability | RunStorageCapability>): Splash =>
  once(capabilities, "splash", () => new Splash(capabilities.document));

export class Splash {
  private readonly root: HTMLElement | null | undefined;
  /** The page shows its content. */
  private ended = false;
  /** React has rendered its part of the page. */
  private rendered = false;
  /** The picture of the video that a host put in the loading screen is gone (skeleton.ts). */
  private faded = false;

  constructor(document: Document) {
    this.root = document.getElementById("splash");
  }

  /** The page's script started: the loading screen is the page's now. */
  start(): void {
    this.root?.setAttribute("data-live", "");
  }

  /** An error stopped the page: the loading screen says it until the error screen takes the place of the page. */
  fail(): void {
    this.root?.setAttribute("data-failed", "");
  }

  /** The page shows its content: the loading screen shows only what React has not rendered yet (skeleton.ts). */
  end(): void {
    this.root?.setAttribute("data-state", "done");
    this.ended = true;
    const still = this.root?.querySelector(".splash-still img");
    if (still == null) this.faded = true;
    else
      still.addEventListener("transitionend", () => {
        this.faded = true;
        this.leave();
      });
    this.leave();
  }

  /** React has rendered its part of the page. */
  mounted(): void {
    this.rendered = true;
    this.leave();
  }

  /** Removes the loading screen from the document, after `end`, the fade of its picture and `mounted`, in any order. */
  private leave(): void {
    if (this.ended && this.faded && this.rendered) this.root?.remove();
  }
}
