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

/** Fills the footer with the version tag and, when `commitSha` is set, a short link to that
 * commit. An empty `commitSha` (npm and local builds) leaves the versions alone. */
export function fillBuildTag(footer: HTMLElement, tag: string, commitSha: string): void {
  footer.textContent = tag;
  if (commitSha === "") return;
  footer.append(" · ");
  const link = footer.ownerDocument.createElement("a");
  link.href = commitUrl(commitSha);
  link.textContent = shortCommit(commitSha);
  link.rel = "noopener noreferrer";
  link.target = "_blank";
  footer.append(link);
}
