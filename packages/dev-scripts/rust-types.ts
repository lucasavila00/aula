// The types that the other crates can reach in a crate: each `struct`, `enum`, `union`, `trait` and `type` that is public
// through `pub mod` and `pub use`. The boundary test checks with it that two crates do not export one name.
// It reads the text of the sources and not the JSON of rustdoc, as api-surface.ts does: rustdoc compiles the crates first,
// which takes more than one minute, and the CI job of the boundary test has no Rust.
// The items in a macro call such as `data! { pub struct … }`, and in a `macro_rules!`, count as items of their module. It does
// not see a type whose name is a variable of a macro, or a type that a `pub use` takes from a crate outside this repository.
import path from "node:path";

/** The `pub use` of one name (`*` for all), with its path. */
type Use = { from: string[]; name: string; at: string };
type Module = {
  crate: string;
  parent: Module | null | undefined;
  /** Where each public type is: `file:line`. */
  types: Map<string, string>;
  modules: Map<string, { module: Module; isPublic: boolean }>;
  uses: Use[];
};

const COMMENT_OR_TEXT =
  /\/\/[^\n]*|\/\*[\s\S]*?\*\/|(?<!\w)b?r(#*)"[\s\S]*?"\1|b?"(?:\\[\s\S]|[^"\\])*"|b?'(?:\\.[^'\n]*|[^\\'\n])'/g;
const ONLY_TESTS = /#\[cfg\((?:test\)|all\(test\b)/;
const TYPE = /(?:^|\s)pub\s+(?:unsafe\s+)?(?:struct|enum|union|trait|type)\s+(\w+)/;
const MODULE = /(?:^|\s)(pub\s+|pub\([^)]*\)\s+)?mod\s+(\w+)\s*$/;
const USE = /(?:^|\s)pub\s+use\s/;
/** The start of a macro call, of a `macro_rules!`, or of what one of its rules makes. */
const MACRO = /(?:^|\s)[\w:]+!\s*(?:\w+\s*)?$|=>\s*$/;

/** The names of the text after `pub use`: `a::{b, c as d}` has two. `before` is the path in front of the text. */
function usedNames(text: string, at: string, before: readonly string[]): Use[] {
  const open = text.indexOf("{");
  if (open === -1) {
    const [whole = "", alias] = text.trim().split(/\s+as\s+/);
    const from = [...before, ...whole.split("::").map((part) => part.trim())].filter((part) => part !== "");
    if (from.at(-1) === "self") from.pop();
    const name = alias ?? from.at(-1);
    return name == null ? [] : [{ from, name, at }];
  }
  const own = text.slice(0, open).split("::");
  const parts: string[] = [""];
  let depth = 0;
  for (const char of text.slice(open + 1, text.lastIndexOf("}"))) {
    if (char === "{") depth++;
    if (char === "}") depth--;
    if (char === "," && depth === 0) parts.push("");
    else parts.push(`${parts.pop() ?? ""}${char}`);
  }
  const outer = [...before, ...own.map((part) => part.trim()).filter((part) => part !== "")];
  return parts.flatMap((part) => usedNames(part, at, outer));
}

/** The modules of a crate whose `src/lib.rs` is in `files`, a map from the path of a file to its text. */
function readCrate(files: ReadonlyMap<string, string>, crate: string): Module {
  const newModule = (parent: Module | null | undefined): Module => ({
    crate,
    parent,
    types: new Map(),
    modules: new Map(),
    uses: [],
  });

  /** Adds the items of `file` to `module`. `folder` has the files of its modules. */
  function readFile(file: string, folder: string, module: Module): void {
    const text = (files.get(file) ?? "").replaceAll(COMMENT_OR_TEXT, (found) => found.replaceAll(/[^\n]/g, " "));
    const brackets = /[{}()[\];]/g;

    /** Reads items up to the `}` that closes them, or to the end of the file. */
    function readItems(into: Module, below: string): void {
      let start = brackets.lastIndex;
      let depth = 0;
      for (let found = brackets.exec(text); found != null; found = brackets.exec(text)) {
        const [mark] = found;
        const head = text.slice(start, found.index);
        if (depth > 0 || "([".includes(mark)) {
          depth += "{([".includes(mark) ? 1 : "})]".includes(mark) ? -1 : 0;
          if (depth === 0 && mark === "}" && !USE.test(head)) start = brackets.lastIndex;
          continue;
        }
        if (mark === "}") return;
        if (mark === "{" && USE.test(head)) {
          depth = 1;
          continue;
        }
        const isOnlyForTests = ONLY_TESTS.test(head);
        const name = TYPE.exec(head);
        const child = MODULE.exec(head);
        const line = (at: number): string => `${file}:${text.slice(0, start + at).split("\n").length}`;
        if (name?.[1] != null && !isOnlyForTests) {
          into.types.set(name[1], line(name.index + name[0].length));
        } else if (child?.[2] != null) {
          const made = newModule(into);
          const own = path.join(below, child[2]);
          if (!isOnlyForTests) into.modules.set(child[2], { module: made, isPublic: child[1]?.trim() === "pub" });
          if (mark === "{") readItems(made, own);
          else if (!isOnlyForTests)
            readFile(files.has(`${own}.rs`) ? `${own}.rs` : path.join(own, "mod.rs"), own, made);
          start = brackets.lastIndex;
          continue;
        } else if (USE.test(head)) {
          const at = head.search(USE);
          into.uses.push(...usedNames(head.slice(at).replace(USE, ""), line(head.indexOf("pub", at)), []));
        } else if (mark === "{" && MACRO.test(head)) {
          readItems(into, below);
          start = brackets.lastIndex;
          continue;
        }
        if (mark === "{") depth = 1;
        else start = brackets.lastIndex;
      }
    }
    readItems(module, folder);
  }

  const root = newModule(null);
  readFile(`${crate}/src/lib.rs`, `${crate}/src`, root);
  return root;
}

/** Where each type is that another crate can reach, by its name, for each crate of `crates` (folders such as
 * `crates/aula-scene`) with a library. The place of a type that a crate passes along is its `pub use`. */
export function exportedRustTypes(
  files: ReadonlyMap<string, string>,
  crates: readonly string[],
): Map<string, Map<string, string>> {
  const roots = new Map(
    crates
      .filter((crate) => files.has(`${crate}/src/lib.rs`))
      .map((crate) => [path.basename(crate).replaceAll("-", "_"), readCrate(files, crate)]),
  );

  function rootOf(module: Module): Module {
    return module.parent == null ? module : rootOf(module.parent);
  }

  /** What `name` is in `module`: a module, or the place of a type. */
  function find(module: Module, name: string): Module | string | null | undefined {
    const own = module.types.get(name) ?? module.modules.get(name)?.module;
    if (own != null) return own;
    const use = module.uses.find((one) => one.name === name);
    return use == null ? null : target(module, use.from);
  }

  function target(module: Module, from: readonly string[]): Module | string | null | undefined {
    let at: Module | string | null | undefined = module;
    for (const [i, part] of from.entries()) {
      if (at == null || typeof at === "string") return null;
      if (part === "crate") at = rootOf(at);
      else if (part === "super") at = at.parent;
      else if (part !== "self") at = find(at, part) ?? (i === 0 ? roots.get(part) : null);
    }
    return at;
  }

  return new Map(
    [...roots.values()].map((root) => {
      const types = new Map<string, string>();
      const seen = new Set<Module>();
      const visit = (module: Module): void => {
        if (seen.has(module)) return;
        seen.add(module);
        for (const [name, at] of module.types) if (!types.has(name)) types.set(name, at);
        for (const child of module.modules.values()) if (child.isPublic) visit(child.module);
        for (const { from, name, at } of module.uses) {
          const found = target(module, name === "*" ? from.slice(0, -1) : from);
          if (found == null) continue;
          if (typeof found !== "string") visit(found);
          else if (!types.has(name)) types.set(name, found.startsWith(`${root.crate}/`) ? found : at);
        }
      };
      visit(root);
      return [root.crate, types];
    }),
  );
}
