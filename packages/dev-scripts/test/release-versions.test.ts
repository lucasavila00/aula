// The rules of the version of a release in npm, GitHub and ghcr.io (release-versions.ts), with fake servers.
import { expect, test } from "vitest";

import { type Answer, type Get, releaseDifferences, releaseProblems } from "../release-versions.ts";

const NPM = "https://registry.npmjs.org";
const RELEASES = "https://api.github.com/repos/lucasavila00/aula/releases";
const IMAGE = "https://ghcr.io/v2/lucasavila00/aula-cloud/manifests";
const COMMIT = "d04c28ee7488de9084a556cb2710c0e9c4f8d1e5";

type Answers = Record<string, Answer>;

const json = (value: unknown): Answer => ({ status: 200, body: JSON.stringify(value) });
const noImage = (code: string): Answer => ({ status: 404, body: JSON.stringify({ errors: [{ code }] }) });

/** The servers that give `answers`. The network fails for any other URL. */
const servers =
  (answers: Answers): Get =>
  async (url) => {
    const answer = answers[url];
    if (answer == null) throw new Error(`no network: ${url}`);
    return answer;
  };

/** The answer of npm for one package, with its `versions` from old to new. */
const npm = (name: string, ...versions: string[]): Answers => ({
  [`${NPM}/@beff%2f${name}`]: json({
    "dist-tags": { latest: versions.at(-1) },
    versions: Object.fromEntries(versions.map((version) => [version, {}])),
  }),
});

/** npm's provenance of `@beff/<name>` 0.49.0, from `commit`. */
const provenance = (name: string, commit: string): Answers => {
  const statement = { predicate: { buildDefinition: { resolvedDependencies: [{ digest: { gitCommit: commit } }] } } };
  const payload = Buffer.from(JSON.stringify(statement)).toString("base64");
  return {
    [`${NPM}/-/npm/v1/attestations/@beff%2f${name}@0.49.0`]: json({
      attestations: [{ predicateType: "https://slsa.dev/provenance/v1", bundle: { dsseEnvelope: { payload } } }],
    }),
  };
};

/** The places before the release 0.49.0. There is no package of the image yet. */
const before: Answers = {
  ...npm("aula", "0.9.0", "0.48.0"),
  ...npm("aula-cli", "0.9.0", "0.48.0"),
  ...npm("aula-method", "0.9.0", "0.48.0"),
  [`${RELEASES}?per_page=100&page=1`]: json([{ tag_name: "v0.48.0" }, { tag_name: "kokoro-v1.0-durations" }]),
  [`${IMAGE}/0.49.0`]: noImage("NAME_UNKNOWN"),
  [`${IMAGE}/0.100.0`]: noImage("MANIFEST_UNKNOWN"),
};

const release = {
  tag_name: "v0.49.0",
  assets: [
    { name: "aula-0.49.0-linux-x64.tar.gz" },
    { name: "aula-0.49.0-linux-arm64.tar.gz" },
    { name: "aula-0.49.0-macos-arm64.tar.gz" },
    { name: "SHA256SUMS" },
  ],
};

/** The places after the release 0.49.0. */
const after: Answers = {
  ...npm("aula", "0.48.0", "0.49.0"),
  ...npm("aula-cli", "0.48.0", "0.49.0"),
  ...npm("aula-method", "0.48.0", "0.49.0"),
  ...provenance("aula", COMMIT),
  ...provenance("aula-cli", COMMIT),
  ...provenance("aula-method", COMMIT),
  [`${RELEASES}/latest`]: json(release),
  [`${RELEASES}/tags/v0.49.0`]: json(release),
  [`${IMAGE}/0.49.0`]: json({}),
};

test("a version that is newer than each published one can be released, also after a half release", async () => {
  expect(await releaseProblems(servers(before), "0.49.0")).toEqual([]);
  const half = { ...before, ...npm("aula", "0.48.0", "0.49.0") };
  expect(await releaseProblems(servers(half), "0.100.0")).toEqual([]);
});

test("a version that a place has, or that is older, cannot be released", async () => {
  const half = { ...before, ...npm("aula", "0.48.0", "0.49.0"), [`${IMAGE}/0.49.0`]: json({}) };
  expect(await releaseProblems(servers(half), "0.49.0")).toEqual([
    "npm: @beff/aula has 0.49.0 already",
    "ghcr.io: lucasavila00/aula-cloud has 0.49.0 already",
  ]);
  const newer = {
    ...before,
    ...npm("aula-cli", "0.48.0", "0.100.0"),
    [`${RELEASES}?per_page=100&page=1`]: json([{ tag_name: "v0.50.0" }]),
  };
  expect(await releaseProblems(servers(newer), "0.49.0")).toEqual([
    "GitHub has 0.50.0, and 0.49.0 is not newer",
    "npm: @beff/aula-cli has 0.100.0, and 0.49.0 is not newer",
  ]);
});

test("a network error or an unexpected answer fails both checks", async () => {
  const { [`${IMAGE}/0.49.0`]: _image, ...noNetwork } = before;
  await expect(releaseProblems(servers(noNetwork), "0.49.0")).rejects.toThrow("no network");
  for (const [url, status] of [
    [`${NPM}/@beff%2faula`, 404],
    [`${RELEASES}?per_page=100&page=1`, 403],
    [`${IMAGE}/0.49.0`, 404],
  ] as const) {
    const get = servers({ ...before, [url]: { status, body: "{}" } });
    await expect(releaseProblems(get, "0.49.0")).rejects.toThrow(url);
  }
  const down = servers({ ...after, [`${RELEASES}/latest`]: { status: 503, body: "" } });
  await expect(releaseDifferences(down, "0.49.0", COMMIT)).rejects.toThrow("HTTP 503");
});

test("a complete release has no differences", async () => {
  expect(await releaseDifferences(servers(after), "0.49.0", COMMIT)).toEqual([]);
});

test("each difference after a release is named", async () => {
  const get = servers({
    ...after,
    ...npm("aula", "0.48.0"),
    ...npm("aula-cli", "0.49.0", "0.48.0"),
    ...provenance("aula-cli", "0000000"),
    [`${NPM}/-/npm/v1/attestations/@beff%2faula-method@0.49.0`]: { status: 404, body: "{}" },
    [`${RELEASES}/latest`]: json({ tag_name: "v0.48.0", assets: [] }),
    [`${RELEASES}/tags/v0.49.0`]: json({ ...release, assets: release.assets.slice(1, 3) }),
    [`${IMAGE}/0.49.0`]: noImage("MANIFEST_UNKNOWN"),
  });
  expect(await releaseDifferences(get, "0.49.0", COMMIT)).toEqual([
    "npm: @beff/aula: latest is 0.48.0, not 0.49.0",
    "npm: @beff/aula does not have 0.49.0",
    "npm: @beff/aula-cli: latest is 0.48.0, not 0.49.0",
    `npm: @beff/aula-cli@0.49.0 is from 0000000, not from ${COMMIT}`,
    `npm: @beff/aula-method@0.49.0 is from an unknown commit, not from ${COMMIT}`,
    "GitHub: the latest release is v0.48.0, not v0.49.0",
    "GitHub: the release v0.49.0 does not have aula-0.49.0-linux-x64.tar.gz",
    "GitHub: the release v0.49.0 does not have SHA256SUMS",
    "ghcr.io: lucasavila00/aula-cloud does not have 0.49.0",
  ]);
  const draft = servers({ ...after, [`${RELEASES}/tags/v0.49.0`]: { status: 404, body: "{}" } });
  expect(await releaseDifferences(draft, "0.49.0", COMMIT)).toEqual(["GitHub has no public release v0.49.0"]);
});
