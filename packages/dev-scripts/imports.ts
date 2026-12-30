// What each crate and each workspace package can use. The boundary test (test/boundary.test.ts) fails on every other
// use, and on a name here that nothing uses. A name is a folder: `aula-cli`, `aula-engine` and `aula-inertia` are
// each a crate and a package. Add a name to a line only when the use belongs to the job of that crate or package.

/** What one crate or package uses. */
export type Line = {
  /** A crate: `[dependencies]` and `[build-dependencies]`. A package: the import lines outside its `test/` folder. */
  imports: readonly string[];
  /** What only the tests use. A crate: `[dev-dependencies]`. A package: the import lines in its `test/` folder. */
  tests?: readonly string[] | null | undefined;
  /** What the code uses today, and nobody decided yet if it is right. The comment of a name is the number of its
   * issue. Never add a new use here. A decision moves the name to `imports`, or removes the use. */
  undecided?: readonly string[] | null | undefined;
  /** The same for what only the tests use. A decision moves the name to `tests`, or removes the use. */
  undecidedTests?: readonly string[] | null | undefined;
};

/** The line of each crate and each package. `"all"` is a tool: it can use each package, and no line names it. */
export const IMPORTS: Readonly<Record<string, Line | "all">> = {
  "crates/aula-bench": {
    imports: ["crates/aula-mobject", "crates/aula-render", "crates/aula-scene", "crates/aula-stage"],
  },
  "crates/aula-browser-voice": {
    imports: ["crates/aula-script", "crates/aula-voice-tts"],
    undecided: [
      "crates/aula-stage", // #3912
    ],
  },
  "crates/aula-caption": {
    imports: ["crates/aula-contract", "crates/aula-mobject", "crates/aula-scene"],
    undecided: [
      "crates/aula-voice-g2p", // #3917
    ],
  },
  "crates/aula-cdn": {
    imports: [],
  },
  "crates/aula-check": {
    imports: [
      "crates/aula-caption",
      "crates/aula-contract",
      "crates/aula-diagnostic",
      "crates/aula-mobject",
      "crates/aula-narration",
      "crates/aula-scene",
      "crates/aula-script",
      "crates/aula-site",
      "crates/aula-stage",
      "crates/aula-typescript",
    ],
    undecided: [
      "crates/aula-command", // #3919
    ],
  },
  "crates/aula-cli": {
    imports: [
      "crates/aula-command",
      "crates/aula-contract",
      "crates/aula-daemon",
      "crates/aula-daemon-contract",
      "crates/aula-diagnostic",
      "crates/aula-machine",
      "crates/aula-runtime",
    ],
    undecided: [
      "crates/aula-site", // #3919
    ],
  },
  "crates/aula-cloud-bff": {
    imports: [
      "crates/aula-cdn",
      "crates/aula-cloud-contract",
      "crates/aula-cloud-s2s-contract",
      "crates/aula-cloud-store",
      "crates/aula-contract",
      "crates/aula-diagnostic",
      "crates/aula-inertia",
      "crates/aula-site",
    ],
    tests: ["crates/aula-cloud-build", "crates/aula-git-server", "crates/aula-results"],
    undecidedTests: [
      "crates/aula-cloud-git-build", // #3919
    ],
  },
  "crates/aula-cloud-build": {
    imports: ["crates/aula-contract", "crates/aula-diagnostic", "crates/cached-dag"],
  },
  "crates/aula-cloud-contract": {
    imports: ["crates/aula-contract", "crates/aula-inertia", "crates/aula-typescript"],
  },
  "crates/aula-cloud-git-build": {
    imports: [
      "crates/aula-cloud-build",
      "crates/aula-cloud-contract",
      "crates/aula-cloud-s2s-contract",
      "crates/aula-cloud-store",
      "crates/aula-contract",
      "crates/aula-diagnostic",
      "crates/aula-git-server",
      "crates/aula-machine",
      "crates/aula-site",
      "crates/cached-dag",
    ],
    undecided: [
      "crates/aula-narration", // #3919
      "crates/aula-results", // #3919
      "crates/aula-speech", // #3919
    ],
  },
  "crates/aula-cloud-s2s-contract": {
    imports: ["crates/aula-cloud-contract", "crates/aula-contract"],
  },
  "crates/aula-cloud-store": {
    imports: ["crates/aula-contract", "crates/aula-diagnostic"],
    undecided: [
      "crates/aula-cloud-contract", // #3919
      "crates/aula-cloud-s2s-contract", // #3919
      "crates/aula-site", // #3918
    ],
  },
  "crates/aula-command": {
    imports: ["crates/aula-diagnostic"],
  },
  "crates/aula-contract": {
    imports: ["crates/aula-diagnostic", "crates/aula-typescript"],
  },
  "crates/aula-daemon": {
    imports: [
      "crates/aula-cdn",
      "crates/aula-command",
      "crates/aula-contract",
      "crates/aula-daemon-contract",
      "crates/aula-machine",
      "crates/aula-results",
      "crates/aula-runtime",
      "crates/cached-dag",
    ],
    tests: ["crates/aula-mobject", "crates/aula-scene"],
  },
  "crates/aula-daemon-contract": {
    imports: ["crates/aula-command"],
  },
  "crates/aula-diagnostic": {
    imports: [],
  },
  "crates/aula-engine": {
    imports: [
      "crates/aula-caption",
      "crates/aula-cdn",
      "crates/aula-contract",
      "crates/aula-diagnostic",
      "crates/aula-media",
      "crates/aula-mobject",
      "crates/aula-narration",
      "crates/aula-scene",
      "crates/aula-script",
      "crates/aula-site",
      "crates/aula-stage",
    ],
  },
  "crates/aula-git-server": {
    imports: ["crates/aula-cloud-s2s-contract"],
    undecided: [
      "crates/aula-cloud-contract", // #3919
    ],
  },
  "crates/aula-highlight": {
    imports: [],
  },
  "crates/aula-inertia": {
    imports: [],
  },
  "crates/aula-kernels": {
    imports: [],
  },
  "crates/aula-machine": {
    imports: [],
  },
  "crates/aula-media": {
    imports: [],
  },
  "crates/aula-mobject": {
    imports: [],
  },
  "crates/aula-narration": {
    imports: [
      "crates/aula-contract",
      "crates/aula-diagnostic",
      "crates/aula-media",
      "crates/aula-script",
      "crates/aula-typescript",
      "crates/aula-voice-g2p",
      "crates/aula-voice-tts",
    ],
    undecided: [
      "crates/aula-caption", // #3912
      "crates/aula-mobject", // #3912
      "crates/aula-site", // #3918
      "crates/aula-stage", // #3912
    ],
  },
  "crates/aula-render": {
    imports: ["crates/aula-mobject", "crates/aula-scene", "crates/aula-stage", "crates/aula-texture"],
  },
  "crates/aula-results": {
    imports: ["crates/aula-contract", "crates/cached-dag"],
  },
  "crates/aula-runtime": {
    imports: [
      "crates/aula-cdn",
      "crates/aula-check",
      "crates/aula-command",
      "crates/aula-contract",
      "crates/aula-diagnostic",
      "crates/aula-highlight",
      "crates/aula-media",
      "crates/aula-narration",
      "crates/aula-render",
      "crates/aula-scene",
      "crates/aula-script",
      "crates/aula-site",
      "crates/aula-speech",
      "crates/aula-stage",
      "crates/cached-dag",
    ],
    tests: ["crates/aula-mobject", "crates/aula-results"],
  },
  "crates/aula-sampler": {
    imports: [
      "crates/aula-caption",
      "crates/aula-contract",
      "crates/aula-media",
      "crates/aula-scene",
      "crates/aula-stage",
      "crates/aula-texture",
    ],
    tests: ["crates/aula-mobject"],
  },
  "crates/aula-scene": {
    imports: ["crates/aula-mobject", "crates/aula-stage"],
  },
  "crates/aula-script": {
    imports: [],
    undecided: [
      "crates/aula-stage", // #3912
      "crates/aula-voice-g2p", // #3917
    ],
  },
  "crates/aula-site": {
    imports: [
      "crates/aula-cdn",
      "crates/aula-contract",
      "crates/aula-diagnostic",
      "crates/aula-media",
      "crates/aula-typescript",
    ],
    tests: ["crates/aula-voice-tts"],
    undecided: [
      "crates/aula-stage", // #3912
    ],
  },
  "crates/aula-speech": {
    imports: [
      "crates/aula-contract",
      "crates/aula-diagnostic",
      "crates/aula-narration",
      "crates/aula-script",
      "crates/aula-voice-g2p",
      "crates/aula-voice-tts",
      "crates/cached-dag",
    ],
    undecided: [
      "crates/aula-site", // #3918
    ],
  },
  "crates/aula-stage": {
    imports: ["crates/aula-diagnostic", "crates/aula-mobject"],
    undecided: [
      "crates/aula-kernels", // #3919
    ],
  },
  "crates/aula-texture": {
    imports: ["crates/aula-mobject", "crates/aula-scene"],
  },
  "crates/aula-typescript": {
    imports: [],
  },
  "crates/aula-voice-g2p": {
    imports: ["crates/aula-kernels"],
    undecidedTests: [
      "crates/aula-bench", // #3916
    ],
  },
  "crates/aula-voice-tts": {
    imports: ["crates/aula-kernels"],
    undecidedTests: [
      "crates/aula-bench", // #3916
    ],
  },
  "crates/cached-dag": {
    imports: [],
  },
  "packages/aula": {
    imports: ["packages/aula-engine"],
  },
  "packages/aula-cli": {
    imports: ["packages/aula", "packages/aula-engine", "packages/aula-project"],
  },
  "packages/aula-cloud-client": {
    imports: ["packages/aula-engine", "packages/aula-inertia", "packages/aula-ui"],
  },
  "packages/aula-engine": {
    imports: [],
  },
  "packages/aula-homepage": {
    imports: ["packages/aula-engine", "packages/aula-ui"],
  },
  "packages/aula-inertia": {
    imports: [],
    undecided: [
      "packages/aula-ui", // #3919
    ],
  },
  "packages/aula-method": {
    imports: ["packages/aula"],
    tests: ["packages/aula-engine"],
  },
  "packages/aula-player": {
    imports: ["packages/aula", "packages/aula-engine", "packages/aula-ui"],
    tests: ["packages/aula-project"],
  },
  "packages/aula-project": {
    imports: ["packages/aula", "packages/aula-engine"],
  },
  "packages/aula-storybook": "all",
  "packages/aula-ui": {
    imports: [],
  },
  "packages/dev-scripts": "all",
  "packages/tts-tests": "all",
  "packages/web-tests": "all",
  examples: {
    imports: ["packages/aula"],
  },
  fixtures: {
    imports: ["examples", "packages/aula", "packages/aula-engine", "packages/aula-method"],
  },
  "projects/en": {
    imports: ["examples", "packages/aula", "packages/aula-method"],
  },
  "projects/es": {
    imports: ["examples", "packages/aula", "packages/aula-method"],
  },
  "projects/pt-br": {
    imports: ["examples", "packages/aula", "packages/aula-method"],
  },
};
