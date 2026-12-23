// The version of a release in each place that has it: npm, GitHub and ghcr.io. Before a release, no place
// can have the version or a newer one. After it, all of them must have it. release-versions-check.ts runs
// these rules for publish.yml. An answer that is not expected is an error, and never "not published".

/** An HTTP answer. */
export type Answer = { status: number; body: string };
/** Gets a URL. It rejects when the network fails. */
export type Get = (url: string) => Promise<Answer>;

type NpmPackage = { "dist-tags": { latest: string }; versions: Record<string, unknown> };
type Attestations = { attestations: { predicateType: string; bundle: { dsseEnvelope: { payload: string } } }[] };
type Provenance = {
  predicate: { buildDefinition: { resolvedDependencies: { digest: { gitCommit: string } }[] } };
};
type Release = { tag_name: string; assets: { name: string }[] };

const PACKAGES = ["aula", "aula-cli", "aula-method"];
const SYSTEMS = ["linux-x64", "linux-arm64", "macos-arm64"];
const NPM = "https://registry.npmjs.org";
const RELEASES = "https://api.github.com/repos/lucasavila00/aula/releases";
const IMAGE = "lucasavila00/aula-cloud";

/** The error of an answer that these rules do not know. */
function unexpected(url: string, answer: Answer): Error {
  return new Error(`${url}: unexpected answer, HTTP ${String(answer.status)}: ${answer.body.slice(0, 300)}`);
}

/** The JSON at `url`, or `null` when the server says that it is not there. */
async function find<T>(get: Get, url: string): Promise<T | null | undefined> {
  const answer = await get(url);
  if (answer.status === 404) return null;
  if (answer.status !== 200) throw unexpected(url, answer);
  const found: T = JSON.parse(answer.body);
  return found;
}

/** The npm package `@beff/<name>`. The three packages are on npm, so "not found" is an error too. */
async function npmPackage(get: Get, name: string): Promise<NpmPackage> {
  const url = `${NPM}/@beff%2f${name}`;
  const answer = await get(url);
  if (answer.status !== 200) throw unexpected(url, answer);
  const found: NpmPackage = JSON.parse(answer.body);
  return found;
}

/** The tags `v<version>` of the public releases. The repository has releases with other names too. */
async function releaseTags(get: Get): Promise<string[]> {
  const tags: string[] = [];
  for (let page = 1; ; page++) {
    const url = `${RELEASES}?per_page=100&page=${String(page)}`;
    const releases = await find<Release[]>(get, url);
    if (releases == null) throw new Error(`${url}: not found`);
    tags.push(...releases.map((release) => release.tag_name));
    if (releases.length < 100) return tags.filter((tag) => /^v\d/.test(tag));
  }
}

/** Whether ghcr.io has the image of `version`. Before the first image there is no package. */
async function hasImage(get: Get, version: string): Promise<boolean> {
  const url = `https://ghcr.io/v2/${IMAGE}/manifests/${version}`;
  const answer = await get(url);
  if (answer.status === 200) return true;
  if (answer.status === 404 && /"(?:NAME|MANIFEST)_UNKNOWN"/.test(answer.body)) return false;
  throw unexpected(url, answer);
}

/** The three numbers of `version`. */
function numbersOf(version: string): number[] {
  const match = /^(\d+)\.(\d+)\.(\d+)/.exec(version);
  if (match == null) throw new Error(`${version} is not a version`);
  return match.slice(1).map(Number);
}

/** Whether version `a` is newer than version `b`. */
function isNewer(a: string, b: string): boolean {
  const [x, y] = [numbersOf(a), numbersOf(b)];
  const at = x.findIndex((number, i) => number !== y[i]);
  return at !== -1 && x[at]! > y[at]!;
}

/** Why `version` cannot be the next release: each place that has it, or a newer one, already. */
export async function releaseProblems(get: Get, version: string): Promise<string[]> {
  const places = [{ place: "GitHub", versions: (await releaseTags(get)).map((tag) => tag.slice(1)) }];
  for (const name of PACKAGES) {
    const { versions } = await npmPackage(get, name);
    places.push({ place: `npm: @beff/${name}`, versions: Object.keys(versions) });
  }
  const problems = places.flatMap(({ place, versions }) => {
    if (versions.includes(version)) return [`${place} has ${version} already`];
    const newer = versions.find((published) => !isNewer(version, published));
    return newer == null ? [] : [`${place} has ${newer}, and ${version} is not newer`];
  });
  if (await hasImage(get, version)) problems.push(`ghcr.io: ${IMAGE} has ${version} already`);
  return problems;
}

/** The commit that npm's provenance names for `@beff/<name>` at `version`, or `null` with no provenance. */
async function npmCommit(get: Get, name: string, version: string): Promise<string | null | undefined> {
  const found = await find<Attestations>(get, `${NPM}/-/npm/v1/attestations/@beff%2f${name}@${version}`);
  const provenance = found?.attestations.find((a) => a.predicateType === "https://slsa.dev/provenance/v1");
  if (provenance == null) return null;
  const text = Buffer.from(provenance.bundle.dsseEnvelope.payload, "base64").toString();
  const { predicate }: Provenance = JSON.parse(text);
  return predicate.buildDefinition.resolvedDependencies[0]!.digest.gitCommit;
}

/** Each difference between the release of `version`, made from `commit`, and what people get. */
export async function releaseDifferences(get: Get, version: string, commit: string): Promise<string[]> {
  const differences: string[] = [];
  for (const name of PACKAGES) {
    const place = `npm: @beff/${name}`;
    const published = await npmPackage(get, name);
    const { latest } = published["dist-tags"];
    if (latest !== version) differences.push(`${place}: latest is ${latest}, not ${version}`);
    if (!Object.hasOwn(published.versions, version)) {
      differences.push(`${place} does not have ${version}`);
      continue;
    }
    const from = await npmCommit(get, name, version);
    if (from !== commit) {
      differences.push(`${place}@${version} is from ${from ?? "an unknown commit"}, not from ${commit}`);
    }
  }

  const tag = `v${version}`;
  const latest = await find<Release>(get, `${RELEASES}/latest`);
  if (latest?.tag_name !== tag) {
    differences.push(`GitHub: the latest release is ${latest?.tag_name ?? "missing"}, not ${tag}`);
  }
  const release = await find<Release>(get, `${RELEASES}/tags/${tag}`);
  if (release == null) {
    differences.push(`GitHub has no public release ${tag}`);
  } else {
    const files = release.assets.map((asset) => asset.name);
    for (const file of [...SYSTEMS.map((system) => `aula-${version}-${system}.tar.gz`), "SHA256SUMS"]) {
      if (!files.includes(file)) differences.push(`GitHub: the release ${tag} does not have ${file}`);
    }
  }

  if (!(await hasImage(get, version))) differences.push(`ghcr.io: ${IMAGE} does not have ${version}`);
  return differences;
}
