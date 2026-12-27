# ADR 44: The name of each file has a hash of its content

The name of each file that aula serves has a hash of the content of that file, for example `index-3f9a1c2b.js`. New content gets a new name, and the content of a name never changes.

- The name is `<name>-<hash>.<ext>`. The hash is the first 8 hex digits of the SHA-256.
- No code guesses a name. A file gets its name after the files that it names.
- Files can name each other in a circle: new content in one then gives each a new name.
- The saved files of a video have only the full SHA-256 as their name. A clip and a PNG file have their extension after it, because a file host gives the type by it.
- [The speech of a sentence](59-speech-is-one-sentence.md) is the one exception. Its hash is of the text and the voice, because the server looks for it before it exists.

## The two cache rules

| Name | The browser |
| --- | --- |
| With a hash | Keeps the file, and never asks again. It is `private` when a person must sign in. |
| Fixed | Asks the server each time. It keeps nothing when the answer is a secret. |

`cache_control` of [`aula-cdn`](../../crates/aula-cdn/src/lib.rs) is the one function that gives the header, from the path.

A file has a fixed name only when something outside aula must know it: a page that people share, `llms.txt`, or an answer that the server makes for each request.
