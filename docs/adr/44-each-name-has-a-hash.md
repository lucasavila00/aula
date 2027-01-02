# ADR 44: The name of each file has a hash of its content

The name of each file that aula serves has a hash of the content of that file, for example `index-3f9a1c2b.js`. New content gets a new name, and the content of a name never changes.

- The name is `<name>-<hash>.<ext>`. The hash is the first 8 hex digits of the SHA-256.
- No code guesses a name. A file gets its name after the files that it names.
- Files can name each other in a cycle: new content in one then gives each a new name.
- The saved files of a video have only the full SHA-256 as their name. A clip and a PNG file have their extension after it, because a file host gives the type by it.
- [The speech of a sentence](59-speech-is-one-sentence.md) is the one exception. Its hash is of the text and the voice, because the server looks for it before it exists.
- Some old files of [aula's CDN](../contracts/cdn.md#file-keys) have no hash in their name. They never change either: the manifest has the SHA-256 of each file, and a file of the CDN is never replaced. `never_changes` of `aula-cdn` decides this for aula's host and for aula-cloud.

## Who can keep an answer of aula-cloud

| Who can keep it | `Cache-Control` | Answers |
| --- | --- | --- |
| Anyone, so a CDN too | `public, max-age=31536000, immutable` | A file with a hash in its name that needs no sign-in, and each file of [aula's CDN](../contracts/cdn.md) |
| Only the browser | `private, max-age=31536000, immutable` | A file with a hash in its name that needs a sign-in or the token of a card |
| Nobody | `private, no-store` | Each other answer: a page, an action, an error, a redirect, each other file |

- Each scope of [the table of the routes](../../crates/aula-cloud-contract/src/routes.rs) says who can keep the files of its rows: `cache: CdnAndBrowser`, `BrowserOnly` or `Nobody`.
- `Routes::answer` of [`aula-cloud-bff`](../../crates/aula-cloud-bff/src/routes.rs) is the one place that writes the header.
- So [a CDN](../cloud/install.md#a-cdn) needs one rule for the whole host name.

A file has a fixed name only when something outside aula must know it: a page that people share, `llms.txt`, or an answer that the server makes for each request.
