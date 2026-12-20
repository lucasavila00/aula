# ADR 38: aula's asset host is append-only

## Decision

aula downloads its large files (voice weights, models, music stems) from one asset host. For aula, the host is only a CDN at one URL: aula knows nothing of how it stores the files. aula needs one thing from it: each file is written one time and never changed or deleted.

This host is not the storage of an aula-cloud install, which has its own rule ([ADR 33](33-cloud-r2-is-immutable.md)).

- **A key names its content.** A file that aula loads is at `<prefix><sha256>/<name>`. A new version of a file (new weights, new stems) is a new file with a new key.
- **A write never replaces.** An upload fails when the key exists.
- **Nothing deletes.** No script, workflow or person deletes a file of the host. A file that no aula names any more stays.
- **Served as immutable.** Each file is served with `Cache-Control: public, max-age=31536000, immutable`.

## Why

A released aula, a site and a video pin the files they use by SHA-256. A file that never changes and never goes away keeps every one of them working, and can be cached anywhere with no check.

No delete means no decision about which old aula is still in use, and no broken video after a wrong one.

## Consequences

- The host grows with each new file. Storage is cheap next to a broken release.
- A mistake in an uploaded file is fixed with a new file and a new key, never by a replacement.
