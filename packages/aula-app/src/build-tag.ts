// The build tag in the web app footer: which aula and aula-voice versions this page was built
// with. Vite's `appBuild` (vite.ts) inlines the string at build time from packages/aula/package.json
// and `AULA_VOICE_RELEASE` (the pinned narrator model). An optional commit hash (Pages builds only,
// from `AULA_COMMIT_SHA`) can follow it as a link; npm and local builds leave that unset.

/** The footer label for the given aula package version and aula-voice release tag. */
export function buildTag(aulaVersion: string, voiceRelease: string): string {
  const voice = voiceRelease.startsWith("v") ? voiceRelease.slice(1) : voiceRelease;
  return `aula v${aulaVersion} · aula-voice v${voice}`;
}

/** The short form of a full git commit SHA for the footer (seven hex digits). */
export function shortCommit(sha: string): string {
  return sha.slice(0, 7);
}

/** The GitHub commit page for a SHA of this repository. */
export function commitUrl(sha: string): string {
  return `https://github.com/lucasavila00/aula/commit/${sha}`;
}
