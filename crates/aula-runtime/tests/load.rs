//! `host.project`: the modules of a project, which load when an import asks for them (ADR 16), and the errors of their
//! imports.

#[path = "support/project.rs"]
mod project;
mod support;

use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};

use aula_runtime::Folders;
use serde_json::{Value, json};

/// A repository in the folder `<name>/videos` of the tests, with files by their paths from it.
struct Repository {
    root: PathBuf,
    /// The folder of `aula.json`, from the root of the tree.
    folder: &'static str,
}

impl Repository {
    fn new(name: &str, files: &[(&str, &str)]) -> Self {
        let root = Path::new(env!("CARGO_TARGET_TMPDIR")).join("load").join(name).join("videos");
        let _ = fs::remove_dir_all(&root);
        for (path, text) in project::PROJECT.iter().chain(files) {
            let path = root.join(path);
            fs::create_dir_all(path.parent().expect("a folder")).expect("the folder");
            fs::write(path, text).expect("the file");
        }
        Self { root: root.canonicalize().expect("the root"), folder: "" }
    }

    /// Runs `body`, which has `load(host)`, `failed(loading)` and `shown(error)`: the text that it returns. No types are
    /// checked. The code of the run
    /// reaches only the root. In the other isolates, `serve` gives what `other` returns.
    fn run_with(&self, body: &str, other: &str) -> String {
        let main = format!(
            r#"export const provided = {{ "@beff/aula": {{ m: "the m of aula" }} }};
            const load = async (host) => (await host.project.load()).default;
            const shown = (error) => {{
                const {{ code, message, location: at }} = error.diagnostic ?? {{ message: error.stack }};
                return `${{at?.file}}:${{at?.line}}:${{at?.col}} ${{code}}: ${{message}}`;
            }};
            const failed = (loading) => loading.then(() => "it loads", shown);
            export async function run(command, host) {{
                const opened = host.project.open({folder:?}, "mix");
                if (opened._tag === "Left") throw new Error(JSON.stringify(opened.left));
                host.stdout(String(await (async () => {{ {body} }})()));
                return 0;
            }}
            export async function serve(start, host) {{
                return async () => ({{ value: await (async () => {{ {other} }})(), last: false }});
            }}"#,
            folder = self.root.join(self.folder),
        );
        let folders = Folders::open([&self.root]).expect("the folder opens");
        let modules = BTreeMap::from([("main.js".to_owned(), main.into())]);
        let (mut host, output) = support::host(folders);
        host.cwd = self.root.display().to_string();
        support::program(&modules).run(&support::command(), host).expect("the run ends");
        output.stdout.take()
    }

    fn run(&self, body: &str) -> String {
        self.run_with(body, "return null")
    }

    /// The error of the load of the entry: its place, its code and its message.
    fn error(&self) -> String {
        self.run("return await failed(load(host))")
    }
}

#[test]
fn a_module_loads_when_an_import_asks_for_it() {
    let index =
        "export default { one: () => import(\"./one.ts\"), two: () => import(\"./two.ts\") };\n";
    let one = "import { SIZE } from \"./shared.ts\";\nexport default SIZE;\n";
    let repository = Repository::new(
        "lazy",
        &[
            ("index.ts", index),
            ("one.ts", one),
            // Nothing asks for it: its error does not show.
            ("two.ts", "export default (;\n"),
            ("shared.ts", "export const SIZE: number = 2;\n"),
        ],
    );
    let ran = repository.run(
        "const video = await load(host);
        const before = host.project.graph();
        const { default: size } = await video.one();
        return JSON.stringify({ size, before, after: host.project.graph() });",
    );
    let ran: Value = serde_json::from_str(&ran).expect("JSON");
    assert_eq!(ran["size"], 2);
    let entry = json!({ "loads": ["aula-entry.ts", "index.ts", "theme.ts"] });
    assert_eq!(ran["before"]["parts"], json!([entry]));
    let lazy = json!({ "module": "one.ts", "loads": ["one.ts", "shared.ts"] });
    assert_eq!(ran["after"]["parts"], json!([entry, lazy]));
    // Each statement has its place, and an `import()` is no statement.
    let place = json!({ "file": "one.ts", "line": 1, "col": 22 });
    assert_eq!(
        ran["after"]["imports"].as_array().expect("the modules")[..],
        [
            json!({ "module": "index.ts", "packageModule": false, "imports": [] }),
            json!({ "module": "one.ts", "packageModule": false, "imports": [{ "module": "shared.ts", "place": place }] }),
            json!({ "module": "shared.ts", "packageModule": false, "imports": [] }),
            json!({ "module": "theme.ts", "packageModule": false, "imports": [] }),
        ]
    );
}

#[test]
fn the_types_go_and_each_kind_of_file_has_its_value() {
    let index = "import { m } from \"@beff/aula\";
import { twice } from \"./shared/twice\";
import type { Gone } from \"./gone.ts\";
import logo from \"./pictures/logo.svg\";
import font from \"./a font.ttf\";
import sizes from \"./sizes.json\";
enum Side { Left = 1, Right }
type Unused = { a: Gone };
export default [m, twice(2), Side.Right, logo.file, logo[Symbol.for(\"aula.asset\")], font.file, sizes.a];
";
    let files = [
        ("index.ts", index),
        ("shared/twice.ts", "export const twice = (x: number): number => x * 2;\n"),
        ("pictures/logo.svg", "<svg/>"),
        ("a font.ttf", ""),
        ("sizes.json", "{ \"a\": 5 }"),
    ];
    let values = Repository::new("kinds", &files).run("return JSON.stringify(await load(host))");
    let expected =
        json!(["the m of aula", 4, 2, "pictures/logo.svg", true, "a font.ttf", 5]).to_string();
    assert_eq!(values, expected);
}

#[test]
fn modules_that_import_each_other_load() {
    let files = [
        (
            "index.ts",
            "import { two } from \"./two.ts\";\nexport const one = 1;\nexport default () => two() + 1;\n",
        ),
        ("two.ts", "import { one } from \"./index.ts\";\nexport const two = () => one + 1;\n"),
    ];
    let cycle = Repository::new("cycle", &files);
    assert_eq!(cycle.run("return (await load(host))()"), "3");
}

#[test]
fn an_import_call_with_a_path_in_a_variable_loads_the_file() {
    let index = "export default (name: string) => import(`./${name}.ts`);\n";
    let files = [("index.ts", index), ("one.ts", "export default 1;\n")];
    let repository = Repository::new("variable", &files);
    let ran = repository.run(
        "const get = await load(host);
        return `${(await get('one')).default}, ${await failed(get('gone'))}`;",
    );
    let gone = "import-missing: no file \"./gone.ts\" (looked for gone.ts)";
    assert_eq!(ran, format!("1, undefined:undefined:undefined {gone}"));
}

#[test]
fn the_isolates_run_the_same_text_and_have_their_own_modules() {
    let index = "import { count } from \"./count.ts\";\nexport default () => count.now++;\n";
    let count = "export const count = { now: 0 };\n";
    let repository = Repository::new("isolates", &[("index.ts", index), ("count.ts", count)]);
    let file = repository.root.join("count.ts");
    // The file changes while the run goes on.
    let body = format!(
        "const next = await load(host);
        next();
        host.fs.writeFile({file:?}, new TextEncoder().encode('export const count = {{ now: 50 }};'));
        const other = (await host.isolates.run(host.isolates.add(null), null)).value;
        return `${{next()}} ${{other}}`;"
    );
    let ran = repository.run_with(&body, "return (await load(host))()");
    assert_eq!(ran, "1 0");
}

#[test]
fn an_import_with_an_error_has_its_code_and_its_place() {
    let error = |name: &str, import: &str| {
        let index =
            format!("export const é = \"é\"; import x from \"{import}\";\nexport default x;\n");
        Repository::new(name, &[("index.ts", &index), ("notes.txt", "notes")]).error()
    };
    assert_eq!(
        error("missing", "./gone.png"),
        "index.ts:1:37 import-missing: no file \"./gone.png\" (looked for gone.png)"
    );
    assert_eq!(
        error("kind", "./notes.txt"),
        "index.ts:1:37 import-kind: \"./notes.txt\" is not a module or a file that aula loads"
    );
    assert_eq!(
        error("package", "lodash"),
        "index.ts:1:37 module-error: cannot find the package \"lodash\" in node_modules"
    );
    let files = [
        ("index.ts", "import { a, gone } from \"./a.ts\";\nexport default [a, gone];\n"),
        ("a.ts", "export const a = 1;\n"),
    ];
    assert_eq!(
        Repository::new("name", &files).error(),
        "index.ts:1:13 module-error: The requested module './a.ts' does not provide an export named 'gone'"
    );
}

#[test]
fn an_error_in_a_file_has_its_place() {
    let error = |name: &str, file: &str, text: &str| {
        let index = format!("import first from \"./{file}\";\nexport default first;\n");
        Repository::new(name, &[("index.ts", &index), (file, text)]).error()
    };
    let syntax = error("syntax", "first.ts", "const é = \"é\";\nexport default (;\n");
    assert_eq!(syntax, "first.ts:2:17 module-error: Unexpected token");
    let json = error("json", "first.json", "{\n  \"a\": ,\n}\n");
    assert!(json.starts_with("first.json:2:8 module-error: expected value"), "{json}");
}

#[test]
fn a_common_js_module_is_an_error_at_its_import() {
    let error = |name: &str, manifest: &str, files: &[(&str, &str)]| {
        let index = "import x from \"old/a\";\nexport default x;\n";
        let mut all = vec![("index.ts", index), ("node_modules/old/package.json", manifest)];
        all.extend_from_slice(files);
        Repository::new(name, &all).error()
    };
    let expected =
        "index.ts:1:15 module-error: the package \"old\" is CommonJS: aula loads only ES modules";
    let a = r#"{ "exports": { "./a": "./a.js" } }"#;
    for (name, text) in [
        ("exports", "exports.a = 1;\n"),
        ("module", "module.exports = require(\"./b\");\n"),
        (
            "umd",
            "(function (root) { if (typeof module === \"object\") module.exports = 1; })(this);\n",
        ),
    ] {
        let name = format!("cjs-{name}");
        assert_eq!(error(&name, a, &[("node_modules/old/a.js", text)]), expected);
    }
    let cjs = r#"{ "exports": { "./a": "./a.cjs" } }"#;
    assert_eq!(error("cjs-end", cjs, &[("node_modules/old/a.cjs", "exports.a = 1;\n")]), expected);
    // A script that uses none of the names of CommonJS is an ES module with no exports.
    let index = "import \"./plain.js\";\nexport default globalThis.plain;\n";
    let files = [("index.ts", index), ("plain.js", "globalThis.plain = 1;\n")];
    assert_eq!(Repository::new("plain", &files).run("return await load(host)"), "1");
}

#[test]
fn an_import_cannot_leave_the_folder_of_aula_json() {
    let outside = "goes out of the folder of aula.json";
    for (at, name, what) in [
        (0, "../out.ts", outside),
        (1, "/etc/passwd", "is an absolute path"),
        (2, "kit/../../out.ts", outside),
        (3, "wrong", outside),
    ] {
        let index = format!("export {{ default }} from \"{name}\";\n");
        let mut repository = Repository::new(
            &format!("outside-{at}"),
            &[
                ("in/index.ts", &index),
                ("in/aula.json", project::PROJECT[0].1),
                ("in/theme.ts", project::PROJECT[1].1),
                ("out.ts", "export default 1;\n"),
                ("node_modules/wrong/package.json", "{ \"main\": \"../../out.ts\" }"),
                ("node_modules/kit/package.json", "{}"),
            ],
        );
        repository.folder = "in";
        assert_eq!(
            repository.error(),
            format!("in/index.ts:1:25 import-outside: \"{name}\" {what}")
        );
    }
}

#[test]
fn a_package_is_found_as_node_finds_it() {
    let module = "export { default } from \"./b.js\";\n";
    let of = |name: &str, import: &str, manifest: &str, file: &str| {
        let index = format!("import x from \"{import}\";\nexport default x;\n");
        let folder = format!("node_modules/{name}");
        let path = Path::new(file);
        let beside = path.parent().expect("a folder").join("b.js");
        let files = [
            ("index.ts", &*index),
            (&format!("{folder}/package.json"), manifest),
            (&format!("{folder}/{file}"), module),
            (&format!("{folder}/{}", beside.display()), "export default \"found it\";\n"),
        ];
        Repository::new(&name.replace('/', "-"), &files)
    };
    let subpath = r#"{ "exports": { ".": "./index.js", "./runtime": { "types": "./r.d.ts", "import": "./esm/runtime.js" } } }"#;
    let list = r#"{ "exports": { ".": ["./first.js", "./second.js"] } }"#;
    for (name, import, manifest, file) in [
        ("@scope/lib", "@scope/lib/runtime", subpath, "esm/runtime.js"),
        ("listed", "listed", list, "first.js"),
        ("plain", "plain", r#"{ "main": "./main.mjs" }"#, "main.mjs"),
        ("path", "path/a.js", "{}", "a.js"),
    ] {
        let repository = of(name, import, manifest, file);
        assert_eq!(repository.run("return await load(host)"), "found it", "{name}");
    }
    for (name, manifest, expected) in [
        ("empty", "{}", "node_modules/empty/package.json gives no target for \".\""),
        (
            "wrong",
            r#"{ "exports": { ".": 3 } }"#,
            "node_modules/wrong/package.json: exports: 3 is not a target",
        ),
    ] {
        let error = of(name, name, manifest, "a.js").error();
        assert_eq!(error, format!("index.ts:1:15 module-error: {expected}"));
    }
}

#[test]
fn only_a_file_that_an_import_loaded_is_media() {
    let index = "import logo from \"./pictures/logo.svg\";\nexport default logo;\n";
    let files =
        [("index.ts", index), ("pictures/logo.svg", "<svg/>"), ("pictures/other.svg", "<svg/>")];
    let ran = Repository::new("media", &files).run(
        "const { file } = await load(host);
        const { project } = host;
        const text = new TextDecoder().decode(project.readMedia(file));
        const sizes = [file, 'pictures/other.svg', 'pictures/../pictures/logo.svg', 'index.ts', 'aula.json'];
        return JSON.stringify([text, sizes.map(project.mediaSize), project.file(file).endsWith('/' + file)]);",
    );
    assert_eq!(ran, r#"["<svg/>",[6,null,null,null,null],true]"#);
}

#[test]
fn a_place_in_the_code_has_its_place_in_the_file() {
    let index = "type A = { a: string };

export default (): never => {
  const a: A = { a: \"é\" }; throw new Error(a.a);
};
";
    let ran = Repository::new("places", &[("index.ts", index)]).run(
        "const fail = await load(host);
        try { fail(); } catch (error) {
            const [, line, col] = /tree:...index.ts:(\\d+):(\\d+)/.exec(error.stack);
            const place = host.project.place('tree:///index.ts', Number(line), Number(col));
            return JSON.stringify([place, host.project.place('file:///main.js', 1, 1)]);
        }",
    );
    assert_eq!(ran, r#"[["index.ts",4,34],null]"#);
}
