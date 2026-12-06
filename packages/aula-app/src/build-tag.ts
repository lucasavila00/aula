// The build tag in the web app footer: which aula and aula-voice versions this page was built
// with. Vite's `appBuild` (vite.ts) inlines the string at build time from packages/aula/package.json
// and `AULA_VOICE_RELEASE` (the pinned narrator model).

/** The footer label for the given aula package version and aula-voice release tag. */
export function buildTag(aulaVersion: string, voiceRelease: string): string {
  const voice = voiceRelease.startsWith("v") ? voiceRelease.slice(1) : voiceRelease;
  return `aula v${aulaVersion} · aula-voice v${voice}`;
}

/** The build tag shown in the page footer. Vite sets `import.meta.env.AULA_BUILD_TAG` in `appBuild`. */
export const BUILD_TAG: string =
  typeof import.meta.env.AULA_BUILD_TAG === "string" ? import.meta.env.AULA_BUILD_TAG : "";
