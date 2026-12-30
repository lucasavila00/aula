// `pnpm api-surface <crate>`: writes target/api-surface/<crate>.md, all that other crates can reach in a crate, so that
// a person or an agent can read all of it and say why the crate exports it (docs/adr/21-every-boundary-is-chosen.md).
//
// Each module has a section, and each item has one block of Rust: its documentation, its declaration, its methods, and
// one line for each trait implementation that is written by hand. The declarations are the text of the source. An item
// with more than one path is at its shortest one, and a comment gives the others. A private field, a private method and
// a derived trait are not there. `// test-support` is on what only the feature `test-support` gives. The WIT files of a
// WebAssembly module are at the end.
//
// The data is the JSON of rustdoc, which is unstable: RUSTC_BOOTSTRAP permits it in the stable Rust of
// rust-toolchain.toml. The types below are the part of it that this file reads. The crate `rustdoc-types` describes all
// of it. When a new Rust has another FORMAT, compare the types with it, then change the number.
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const FORMAT = 61;
const FEATURE = "test-support";
const DERIVED = "automatically_derived";

type Maybe<T> = T | null | undefined;
type Span = { filename: string; begin: [number, number]; end: [number, number] };
type Item = {
  id: number;
  name: Maybe<string>;
  docs: Maybe<string>;
  attrs: unknown[];
  span: Maybe<Span>;
  inner: Inner;
};
type Fields = { tuple: Maybe<number>[] } | { plain: { fields: number[]; has_stripped_fields: boolean } };
/** What an item is: the JSON has one of these keys, or the key of a kind that this file does not need. */
type Inner = {
  module: Maybe<{ items: number[] }>;
  use: Maybe<{ source: string; name: string; id: Maybe<number>; is_glob: boolean }>;
  struct: Maybe<{ kind: "unit" | Fields; impls: number[] }>;
  enum: Maybe<{ impls: number[] }>;
  union: Maybe<{ impls: number[] }>;
  trait: Maybe<{ items: number[] }>;
  impl: Maybe<{ trait: Maybe<{ path: string }>; blanket_impl: Maybe<object>; items: number[] }>;
  function: Maybe<object>;
  constant: Maybe<object>;
  static: Maybe<object>;
  assoc_const: Maybe<object>;
  macro: Maybe<string>;
};
type Doc = { root: number; format_version: number; index: Record<string, Item> };
type Metadata = {
  workspace_root: string;
  target_directory: string;
  packages: {
    name: string;
    manifest_path: string;
    features: Record<string, string[]>;
    targets: { name: string; kind: string[] }[];
  }[];
};

function stop(message: string): never {
  console.error(message);
  process.exit(1);
}

const crate = process.argv[2] ?? stop("Give the name of a crate: pnpm api-surface <crate>");
const metadata: Metadata = JSON.parse(
  execFileSync("cargo", ["metadata", "--locked", "--no-deps", "--format-version", "1"], {
    encoding: "utf8",
    maxBuffer: Infinity,
  }),
);
const root = metadata.workspace_root;
const found =
  metadata.packages.find((p) => p.name === crate) ??
  stop(`No crate has the name "${crate}". The crates: ${metadata.packages.map((p) => p.name).join(", ")}`);
const library =
  found.targets.find((t) => t.kind.some((kind) => ["lib", "rlib", "cdylib"].includes(kind))) ??
  stop(`${crate} is a program with no library: it has no API for other crates.`);

function rustdoc(features: readonly string[]): Doc {
  const { status, error } = spawnSync(
    "cargo",
    ["rustdoc", "--locked", "-p", crate, "--lib", ...features, "--", "-Zunstable-options", "--output-format", "json"],
    { cwd: root, stdio: "inherit", env: { ...process.env, RUSTC_BOOTSTRAP: "1" } },
  );
  if (error != null) throw error;
  if (status !== 0) process.exit(status ?? 1);
  const file = path.join(metadata.target_directory, "doc", `${library.name.replaceAll("-", "_")}.json`);
  const doc: Doc = JSON.parse(readFileSync(file, "utf8"));
  if (doc.format_version !== FORMAT)
    stop(`The JSON of rustdoc has the format ${doc.format_version}, and api-surface.ts reads the format ${FORMAT}.`);
  return doc;
}

function place(item: Item): string {
  return JSON.stringify([item.name, item.span]);
}

const always = rustdoc([]);
const doc = FEATURE in found.features ? rustdoc(["--features", FEATURE]) : always;
const placesAlways = new Set(Object.values(always.index).map(place));

function itemsOf(ids: readonly Maybe<number>[]): Item[] {
  return ids.flatMap((id) => (id == null ? [] : (doc.index[id] ?? [])));
}

const files = new Map<string, string[]>();

/** The source of an item, with no indentation. It starts after the documentation and the attributes. */
function source({ span }: Item): string {
  if (span == null) return "";
  const lines = files.get(span.filename) ?? readFileSync(path.resolve(root, span.filename), "utf8").split("\n");
  files.set(span.filename, lines);
  const [[first, start], [last, end]] = [span.begin, span.end];
  const indentation = new RegExp(`^ {0,${start - 1}}`);
  return lines
    .slice(first - 1, last)
    .map((line, i, all) => (i === all.length - 1 ? line.slice(0, end - 1) : line))
    .map((line, i) => (i === 0 ? line.slice(start - 1) : line.replace(indentation, "")))
    .join("\n");
}

/** The text before the first `mark` that is not in `<…>`, or all of it. */
function before(text: string, mark: string): string {
  let depth = 0;
  for (let i = 0; i < text.length; i++) {
    if (depth === 0 && text[i] === mark) return text.slice(0, i).trimEnd();
    if (text[i] === "<") depth++;
    if (text[i] === ">" && text[i - 1] !== "-") depth--;
  }
  return text;
}

function indented(text: string): string {
  return text.replaceAll(/^(?=.)/gm, "    ");
}

/** `{ … }` with the members, each with its documentation. */
function body(members: readonly string[]): string {
  return members.length === 0 ? " {}" : ` {\n${members.map(indented).join("\n")}\n}`;
}

function structure(item: Item, { kind }: NonNullable<Inner["struct"]>): string {
  const text = source(item);
  if (kind === "unit") return text;
  if ("tuple" in kind) {
    const fields = kind.tuple.map((id) => itemsOf([id]).map(source)[0] ?? "_");
    return `${before(text, "(")}(${fields.join(", ")});`;
  }
  const { fields, has_stripped_fields } = kind.plain;
  const members = itemsOf(fields).map((field) => `${documented(field)},`);
  return before(text, "{") + body([...members, ...(has_stripped_fields ? ["// private fields"] : [])]);
}

const isMacroCall = (item: Item): boolean => /^[\w:]+!\s*[({[]/.test(source(item));
const macroCalls = new Set<string>();

/** What a macro makes has the call of the macro as its source. The call is there one time. */
function macroCall(what: string, item: Item): string {
  const at = `${item.span?.filename}:${item.span?.begin[0]}`;
  if (macroCalls.has(at)) return `// \`${what}\` comes from the macro call at ${at}.`;
  macroCalls.add(at);
  return `// \`${what}\` comes from the macro call at ${at}:\n${source(item)}`;
}

function declaration(item: Item): string {
  const { inner } = item;
  if (inner.macro != null) return inner.macro;
  if (isMacroCall(item)) return macroCall(item.name ?? "", item);
  if (inner.struct != null) return structure(item, inner.struct);
  const text = source(item);
  if (inner.trait != null) return before(text, "{") + body(itemsOf(inner.trait.items).map(documented));
  if (inner.function != null) return `${before(text, "{").replace(/;$/, "")};`;
  const isValue = inner.constant != null || inner.static != null || inner.assoc_const != null;
  return isValue && text.split("\n").length > 3 ? `${before(text, "=")} = …;` : text;
}

function documented(item: Item): string {
  const docs = item.docs?.split("\n").map((line) => `/// ${line}`.trimEnd()) ?? [];
  const mark = placesAlways.has(place(item)) ? [] : [`// ${FEATURE}`];
  return [...mark, ...docs, declaration(item)].join("\n");
}

function rust(text: string): string {
  return `\`\`\`rust\n${text}\n\`\`\``;
}

/** The trait implementations that a person wrote, or a macro of the crate: not the derived and not the automatic ones. */
const traits = new Map(
  Object.values(doc.index)
    .filter(
      ({ inner: { impl }, attrs }) => impl?.trait != null && impl.blanket_impl == null && !attrs.includes(DERIVED),
    )
    .filter((item) => /^(unsafe )?impl\b/.test(source(item)) || isMacroCall(item))
    .map((item) => [item.id, item]),
);

function traitLine(item: Item): string {
  traits.delete(item.id);
  const mark = placesAlways.has(place(item)) ? "" : `// ${FEATURE}\n`;
  if (isMacroCall(item)) return mark + macroCall(`impl ${item.inner.impl?.trait?.path}`, item);
  return `${mark}${before(source(item), "{").replaceAll(/\s+/g, " ")};`;
}

/** An item with its methods, then its trait implementations. */
function block(item: Item, others: readonly string[]): string {
  const { inner } = item;
  const lines = [...others.map((other) => `// also ${other}`), documented(item)];
  const impls = (inner.struct ?? inner.enum ?? inner.union)?.impls ?? [];
  for (const impl of itemsOf(impls)) {
    if (impl.inner.impl?.trait != null) continue;
    const members = itemsOf(impl.inner.impl?.items ?? []).map(documented);
    if (isMacroCall(impl)) lines.push(...members);
    else if (members.length > 0) lines.push(before(source(impl), "{") + body(members));
  }
  lines.push(...impls.flatMap((id) => traits.get(id) ?? []).map(traitLine));
  return rust(lines.join("\n"));
}

type Module = { path: string; item: Item; items: Set<Item>; reexports: string[] };
const modules: Module[] = [];
const paths = new Map<Item, string[]>();

function visit(ids: readonly number[], module: Module): void {
  for (const id of ids) {
    const item = doc.index[id];
    if (item == null) continue;
    const { use } = item.inner;
    const target = use == null ? item : itemsOf([use.id])[0];
    const renamed = use == null || use.source.split("::").at(-1) === use.name ? "" : ` as ${use.name}`;
    if (use != null && (target == null || (use.is_glob && target.inner.module == null)))
      module.reexports.push(`pub use ${use.source}${use.is_glob ? "::*" : renamed};`);
    else if (use?.is_glob === true) visit(target?.inner.module?.items ?? [], module);
    else if (target != null) {
      const name = `${module.path}::${use?.name ?? target.name}`;
      if (target.inner.module != null) open(target, name);
      else {
        module.items.add(target);
        paths.set(target, [...(paths.get(target) ?? []), name]);
      }
    }
  }
}

function open(item: Item, name: string): void {
  const module: Module = { path: name, item, items: new Set(), reexports: [] };
  modules.push(module);
  visit(item.inner.module?.items ?? [], module);
}

const [top] = itemsOf([doc.root]);
if (top != null) open(top, top.name ?? crate);

const out: string[] = [];
for (const module of modules) {
  out.push(`## ${module.path}`);
  if (!placesAlways.has(place(module.item))) out.push(`Only with the feature \`${FEATURE}\`.`);
  if (module.item.docs != null) out.push(module.item.docs.replaceAll(/^/gm, "> "));
  if (module.reexports.length > 0) out.push(rust(module.reexports.join("\n")));
  for (const item of module.items) {
    const [name = "", ...others] = (paths.get(item) ?? []).toSorted(
      (a, b) => a.split("::").length - b.split("::").length,
    );
    if (name.slice(0, name.lastIndexOf("::")) !== module.path) continue;
    out.push(`### ${name}`, block(item, others));
  }
}
const noPath = Object.values(doc.index).filter(
  (item) => !paths.has(item) && (item.inner.struct ?? item.inner.enum ?? item.inner.union ?? item.inner.trait) != null,
);
if (noPath.length > 0)
  out.push("## Types with no path", "The API uses these types, but another crate cannot name them.");
for (const item of noPath) out.push(`### ${item.name}`, block(item, []));
if (traits.size > 0)
  out.push("## Trait implementations for other types", rust([...traits.values()].map(traitLine).join("\n")));

const wit = path.join(path.dirname(found.manifest_path), "wit");
for (const name of existsSync(wit) ? readdirSync(wit) : [])
  out.push(`## wit/${name}`, `\`\`\`wit\n${readFileSync(path.join(wit, name), "utf8")}\`\`\``);

const file = path.join(metadata.target_directory, "api-surface", `${crate}.md`);
mkdirSync(path.dirname(file), { recursive: true });
writeFileSync(file, `# The API of ${crate}\n\n${out.join("\n\n")}\n`);
console.log(file);
