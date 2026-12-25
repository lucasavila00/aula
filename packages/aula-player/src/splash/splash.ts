// The loading screen of the page (the card or the skeleton: markup.ts), as the page's script sees it: it starts, and it
// ends when the first picture is drawn, or when the load failed and the page shows why. What the card says while the page
// loads is in card.ts. A page with no loading screen (a document that did not come from the build) has none: every call
// does nothing.

import type { Capabilities } from "@beff/diy";
import { once, type RunStorageCapability } from "aula-engine";

import type { DocumentCapability } from "../capabilities.ts";

/** The loading screen of the page's document, made on its first use. It is in the page's HTML and stays: it shows the load
 * of the page. */
export const getSplashMemoized = (capabilities: Capabilities<DocumentCapability | RunStorageCapability>): Splash =>
  once(capabilities, "splash", () => new Splash(capabilities.document));

export class Splash {
  private readonly root: HTMLElement | null | undefined;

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

  /** The first picture is drawn, or the load failed and the page shows why: the loading screen goes away. */
  end(): void {
    this.root?.setAttribute("data-state", "done");
  }
}
