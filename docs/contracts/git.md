# Contract: aula-cloud git

| | |
| --- | --- |
| Remote | `<app>/git/<repository>.git` (git smart HTTP) |
| Auth | `Authorization: Bearer <token>` on `/git/` paths only; one header per request |
| Token | From the MCP tool `remote`; write; 1 hour |
| Storage | One Artifacts repository for each repository (`docs/contracts/stored-data.md`) |
| Decision | ADR 31 |

## Names

```ts
type Repository = string; // /^[A-Za-z0-9][A-Za-z0-9_-]*$/, 1 to 63 characters
type Draft = string; // a branch: refs/heads/<draft>, not main
```

## Refs

| Ref | Who moves it |
| --- | --- |
| `refs/heads/main` | Publish only |
| `refs/heads/<draft>` | A push |
| `refs/archive/<draft>/published-<version>` | Publish |
| `refs/archive/<draft>/closed-<unix seconds>` | Close |

## Push

| Rule | Refused when |
| --- | --- |
| One ref | The push updates more than one ref |
| Drafts only | The ref is `main` or not under `refs/heads/` |
| Append-only | The push deletes a draft |
| Fast-forward | The new commit does not have the old head in its history (force push, or a taken draft name) |
| Committer | A new commit's committer email is not the email of the token's person (author is not checked) |
| One token | The request has two `Authorization` headers |

A refusal is a git `ERR` line with its fix.

## Publish

One commit on `main`: parent = previous `main`, tree = the draft (or its merge with `main`), author = publisher, committer = aula-cloud.

```text
<title>

Draft: <draft>
Source: <draft commit id>
Published-by: <email>
Aula: <aula version of the build>
Squashed: <commit id> <subject>
Squashed: <commit id> <subject>
```

```ts
interface Version {
  number: number; // 1 = first commit of main (first-parent)
  title: string;
  draft: string;
  source: string; // commit id
  publishedBy: string;
  aula: string;
  squashed: { commit: string; subject: string }[]; // oldest first, 1 or more
  date: string; // ISO 8601, committer time
  commit: string; // commit of main
} // aula-cloud-core/src/version.ts: versionMessage, parseVersion
```

| Trailer | Count | Order |
| --- | --- | --- |
| `Draft`, `Source`, `Published-by`, `Aula` | 1 each | This order |
| `Squashed` | 1 or more | Last |
