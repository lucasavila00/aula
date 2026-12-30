// The crates and the workspace packages whose imports are right today, each with all that it can use. The boundary test
// (test/boundary.test.ts) fails on every other use, and on a name here that nothing uses. A crate or a package with no
// line is not checked: correct its imports, then add its line. A name is a folder: `aula-cli`, `aula-engine` and
// `aula-inertia` are each a crate and a package. Add a name to a line only when the use belongs to the job of that
// crate or package.

/** What one crate or package uses. */
type Line = {
  /** A crate: `[dependencies]` and `[build-dependencies]`. A package: the import lines outside its `test/` folder. */
  imports: readonly string[];
  /** What only the tests use. A crate: `[dev-dependencies]`. A package: the import lines in its `test/` folder. */
  tests?: readonly string[] | null | undefined;
};

/** The lines of the crates and the packages. `"all"` is a tool: it can use each package, and no line names it. */
export const IMPORTS: Readonly<Record<string, Line | "all">> = {
  "crates/aula-alloc": {
    imports: [],
  },
  "crates/aula-bench": {
    imports: [
      "crates/aula-alloc",
      "crates/aula-mobject",
      "crates/aula-render",
      "crates/aula-scene",
      "crates/aula-stage",
    ],
  },
  "crates/aula-caption": {
    imports: ["crates/aula-contract", "crates/aula-mobject", "crates/aula-scene", "crates/aula-spoken"],
  },
  "crates/aula-cdn": {
    imports: [],
  },
  "crates/aula-cloud-build": {
    imports: ["crates/aula-contract", "crates/aula-diagnostic", "crates/cached-dag"],
  },
  "crates/aula-cloud-contract": {
    imports: ["crates/aula-contract", "crates/aula-inertia", "crates/aula-typescript"],
  },
  "crates/aula-cloud-s2s-contract": {
    imports: ["crates/aula-cloud-contract", "crates/aula-contract"],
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
  "crates/aula-spoken": {
    imports: [],
  },
  "crates/aula-texture": {
    imports: ["crates/aula-mobject", "crates/aula-scene"],
  },
  "crates/aula-typescript": {
    imports: [],
  },
  "crates/aula-voice-g2p": {
    imports: ["crates/aula-kernels", "crates/aula-spoken"],
    tests: ["crates/aula-alloc"],
  },
  "crates/aula-voice-tts": {
    imports: ["crates/aula-kernels"],
    tests: ["crates/aula-alloc"],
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
