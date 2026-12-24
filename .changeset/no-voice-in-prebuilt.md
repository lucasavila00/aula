---
"@beff/aula-cli": minor
"@beff/aula-method": patch
---

A site of `aula build --prebuilt` has no code and no model that makes speech in the browser: no Phonon program, no weight file, no G2P, no music stem and no `isolation-<hash>.js`, also with `--copy-cdn`. Its pages need no cross-origin isolation, so they load one time on a host with no special headers. On aula-cloud, the full player asks for none of these files, and the app sends no `Cross-Origin-Opener-Policy` and no `Cross-Origin-Embedder-Policy`.

The npm package does not have the files that make speech in the browser. The metadata file of `aula build` and `aula-host.json` have no `cdn`, and a build of aula-cloud has no step "hosted files".
