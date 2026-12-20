# Contract: aula-cloud stored data

| Binding | Kind | Kept |
| --- | --- | --- |
| `DB` | D1 | Records |
| `BUNDLES` | R2 | Sites, jobs, players, CDN mirror, cues. Immutable (ADR 33). |
| `ARTIFACTS` | Artifacts | One git repository for each repository |
| `CACHE` | KV | A cache of git. Rebuilt from `ARTIFACTS`. |
| `OAUTH_KV` | KV | OAuth clients, grants and tokens (`@cloudflare/workers-oauth-provider`) |

## D1

```sql
CREATE TABLE jobs (
  id TEXT PRIMARY KEY,          -- JobId
  kind TEXT NOT NULL,           -- JobKind
  repository TEXT NOT NULL,
  branch TEXT NOT NULL,
  "commit" TEXT NOT NULL,
  video TEXT,                   -- null for "build"
  n INTEGER NOT NULL,           -- 1, 2, … for each run of one input
  state TEXT NOT NULL,          -- JobState
  step TEXT,
  site TEXT,                    -- SiteId
  error TEXT,
  pushed_by TEXT,               -- email; null when no push started it
  created_at TEXT NOT NULL,     -- ISO 8601
  queued_at TEXT,
  ended_at TEXT
);
CREATE UNIQUE INDEX jobs_input_n ON jobs (kind, repository, "commit", COALESCE(video, ''), n);
CREATE INDEX jobs_repository_created_at ON jobs (repository, created_at);
CREATE INDEX jobs_pushed_by_queued_at ON jobs (pushed_by, queued_at);
CREATE INDEX jobs_site ON jobs (site);

CREATE TABLE archived_repositories (
  repository TEXT PRIMARY KEY,
  archived_by TEXT NOT NULL,    -- email
  archived_at TEXT NOT NULL     -- ISO 8601
);

CREATE TABLE drafts (
  repository TEXT NOT NULL,
  branch TEXT NOT NULL,
  name TEXT NOT NULL,
  PRIMARY KEY (repository, branch)
);

CREATE TABLE preferences (
  "user" TEXT PRIMARY KEY,      -- email
  code_mode INTEGER NOT NULL
);

CREATE TABLE starts (           -- hourly limits; rows older than 1 hour are deleted
  kind TEXT NOT NULL,
  person TEXT NOT NULL,
  at INTEGER NOT NULL           -- ms
);
CREATE INDEX starts_kind_person_at ON starts (kind, person, at);
```

```ts
type JobKind = "build";
type JobState = "accepted" | "queued" | "running" | "passed" | "failed" | "refused" | "stopped";
type JobId = `${string}@${string}/${JobKind}/${number}`; // <repository>@<commit>/<kind>/<n>
type SiteId = string; // sha256(JobId), lowercase base32, 52 characters
```

## R2

| Key | Bytes | Type |
| --- | --- | --- |
| `jobs/<JobId>.json` | Job result | `Built` |
| `jobs/<JobId>.snapshot.json` | Snapshot of a passed build | `Snapshot` (`aula-cloud-core/src/diff.ts`) |
| `jobs/<JobId>/<video>/thumbnail.png` | Thumbnail | PNG |
| `sites/<SiteId>.tar` | User content of a site | tar |
| `sites/<SiteId>.json` | Index of the tar | `SiteRecord` |
| `npm/<npm id>.json` | Files of a player | `Player` |
| `npm/blobs/<sha256>` | One player file | bytes |
| `cdn/<key>` | Mirror of a CDN file | bytes (`docs/contracts/cdn.md`) |
| `cues/<hash>` | One finished cue | audio |

Every key is written once and never changed or deleted.

```ts
type Built = (
  | { site: SiteId; videos: string[] }
  | { errors: string; state: "failed" | "refused" | "stopped" }
) & { steps?: { step: string; ms: number }[] | null };

interface SiteRecord {
  contract: number;
  aula: string;
  site: BuildSite; // docs/contracts/build-play.md
  videos: BuildVideo[];
  player: string; // npm id
  lite: string;
  narration: BuildNarration;
  files: Record<string, { offset: number; size: number; type: string }>; // path → place in the tar
}

type Player = Record<string, { sha256: string; size: number; type: string }>; // path in aula-npm/ → file
```

## Artifacts

| Ref | Meaning |
| --- | --- |
| `refs/heads/main` | Published versions. Only publish moves it. |
| `refs/heads/<draft>` | A draft |
| `refs/archive/<draft>/published-<version>` | The draft head at publish |
| `refs/archive/<draft>/closed-<unix seconds>` | The draft head at close |

No ref is deleted. No ref is force-moved.

## KV `CACHE`

| Key | Value |
| --- | --- |
| `ref:<repository>:<ref>` | `""`, metadata: commit and push time |
| `filled:<repository>` | `""` |
| `versions:<repository>:<main commit>` | JSON list of versions |

May be emptied at any time.
