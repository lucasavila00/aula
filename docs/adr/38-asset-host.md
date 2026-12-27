# ADR 38: aula's asset host only grows

aula downloads its large files, for example the voices and the music, from one asset host. A released aula, a site and a video name these files by their hash. So a file never changes and never goes away.

- **The host is a CDN at one URL.** A file is at `<origin>/aula-cdn/<key>`.
- **A file is written one time.** The key has a [hash of the content](44-each-name-has-a-hash.md), so new content is a new file with a new key. An upload fails when the key exists.
- **Nothing deletes a file:** no code, no workflow and no person. A file that no aula names any more stays.
- The hash in the key is too short to check the bytes. After each download, aula checks the full SHA-256.
- **[`hosted.tsv`](../../crates/aula-cdn/hosted.tsv) is the one list of the files**, and it only grows. aula does not compile when it names a file that is not in the list.
- **`aula-cdn upload` is the only way to write to the bucket.** Its key is not in CI, not in the repository and not in a doc.

[The contract of the CDN](../contracts/cdn.md) has the form of a key and of the list. [The README of `aula-cdn`](../../crates/aula-cdn/README.md) says how to add a file, and where each one comes from.

## With aula-cloud, the files come from the install

When `aula.json` sets `cloud`, each page of the project loads these files from that install. No page names aula's CDN. So a company allows only its install in its network.

- An install that builds a commit uses its own address, not the `cloud` of the commit.
- A site with `cloud` needs the install to play. For a site that has all its files, use `aula build --copy-cdn`.
