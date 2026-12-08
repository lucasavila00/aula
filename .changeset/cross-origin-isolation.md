---
"@beff/aula-cli": minor
---

The web player is cross-origin isolated on each host (#933), so a narrator can use WebAssembly threads (`SharedArrayBuffer`).

- `aula web` sends the headers `Cross-Origin-Opener-Policy: same-origin`, `Cross-Origin-Embedder-Policy: require-corp` and `Cross-Origin-Resource-Policy: same-origin` on each response. Its page is isolated on its first load.
- `aula site` writes `isolation.js` beside `index.html`: a small service worker that adds the same headers on a static host, such as GitHub Pages. On the first visit, the page loads again one time. The weight file downloads one time.
- When the page cannot be isolated (a hard reload, a private window of Firefox, a page in a frame of another site), the page loads one time and plays as before.
- A page loads only files of its own origin. A chapter cannot name a URL: `m.Image`, `embed` and `asset` refuse it (`asset-path`).
