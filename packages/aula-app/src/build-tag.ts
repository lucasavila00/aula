// The build tag in the web app footer: which aula and aula-voice versions this page was built
// with. Vite's `appBuild` (vite.ts) inlines the string at build time from packages/aula/package.json
// and `AULA_VOICE_RELEASE` (the pinned narrator model).

/** The footer label for the given aula package version and aula-voice release tag. */
export function buildTag(aulaVersion: string, voiceRelease: string): string {
  const voice = voiceRelease.startsWith("v") ? voiceRelease.slice(1) : voiceRelease;
  return `aula v${aulaVersion} · aula-voice v${voice}`;
}

/** Inlined by Vite (`define` in `appBuild`). Absent in unit tests that do not run a Vite build. */
declare const __AULA_BUILD_TAG__: string;

/** The build tag shown in the page footer. */
export const BUILD_TAG: string = typeof __AULA_BUILD_TAG__ === "string" ? __AULA_BUILD_TAG__ : "";
