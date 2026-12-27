---
"@beff/aula-cli": patch
---

- An error of a download, and of the speech server, has the URL and the full cause: `error sending request for url (…): client error (Connect): tcp connect error: Connection refused`. It was only a code such as `ECONNREFUSED`.
- `NO_PROXY` takes a network, such as `10.0.0.0/8`, and has a comma between its hosts. A port in it has no effect, and `*` is each host with a name.
- A proxy can have no `http://` before it: `HTTP_PROXY=proxy:8080`.
