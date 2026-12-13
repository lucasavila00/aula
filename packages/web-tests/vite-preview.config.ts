// The preview of the built sites in the web tests (playwright.config.ts): as `aula web` does, it
// sends the cross-origin isolation headers, so each page is isolated on its first load and needs
// no service worker (#1315: a page that is not isolated shows the error screen and plays nothing).
// isolation.spec.ts and voices-site.spec.ts use their own server with no headers, to check that
// error and the service worker of a static host.
const config = {
  appType: "mpa",
  preview: {
    headers: {
      "Cross-Origin-Opener-Policy": "same-origin",
      "Cross-Origin-Embedder-Policy": "require-corp",
      "Cross-Origin-Resource-Policy": "same-origin",
    },
  },
};
export default config;
