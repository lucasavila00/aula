// The site build's files module. The page opens two kinds of input:
// - The prebuilt bundle that `aula site` wrote beside the page (`siteBundle` of aula-app):
//   `bundle.json` and `media/`. The page opens it at start without loading `esbuild-wasm`.
// - A zip at a link, `?src=<url>`: the page shows the host and opens the zip after one click,
//   because the zip's code runs in this page.
// A zip that the viewer drops or opens is the app's own control (aula-app).

import { type FilesModule, siteBundle, zipName } from "aula-app";

/** The browser's downloads and link parameter, from the entry file. */
export interface PageAccess {
  /** The bytes at `url` (relative to the page); an HTTP error throws. */
  download: (url: string) => Promise<Uint8Array>;
  /** The `src` parameter of the page's URL, resolved against the page, or null. */
  src: URL | null;
}

const BIG_BUTTON = "w-full rounded-xl bg-[#0b57d0] px-4 py-3 text-base font-semibold text-white hover:bg-[#0842a0]";

/** The prebuilt bundle of the site; a zip from `?src=` opens through the app's `open`. */
export function pageFiles(access: PageAccess): FilesModule {
  const files = siteBundle(access.download);
  return {
    files: () => files,
    mount: ({ notice }, controls) => {
      const src = access.src;
      if (!src) return;
      const document = notice.ownerDocument;
      const element = <K extends keyof HTMLElementTagNameMap>(
        tag: K,
        className: string,
        text: string,
      ): HTMLElementTagNameMap[K] => {
        const made = document.createElement(tag);
        made.className = className;
        made.textContent = text;
        return made;
      };
      const question = element(
        "p",
        "mx-1 my-2 text-sm",
        `This link opens a video from ${src.host}. Its code runs in this page. Open it only if you trust ${src.host}.`,
      );
      const confirm = element("button", `mb-3 ${BIG_BUTTON}`, `Open the video from ${src.host}`);
      confirm.addEventListener("click", () => {
        question.remove();
        confirm.remove();
        // An error goes up to the page's error listener, which shows it.
        void access
          .download(src.href)
          .then((bytes) => controls.open(bytes, zipName(src.pathname.split("/").pop() ?? "")));
      });
      notice.append(question, confirm);
    },
  };
}
