// The build tag of the bug report: which aula and aula-voice versions this page was built
// with. Vite's `appBuild` (vite.ts) inlines the string at build time from packages/aula/package.json
// and `AULA_VOICE_RELEASE` (the pinned narrator model).

/** The build tag for the given aula package version and aula-voice release tag. */
export function buildTag(aulaVersion: string, voiceRelease: string): string {
  const voice = voiceRelease.startsWith("v") ? voiceRelease.slice(1) : voiceRelease;
  return `aula v${aulaVersion} · aula-voice v${voice}`;
}
