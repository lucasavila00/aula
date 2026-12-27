//! `host.project`: the modules of a project, which load when an import asks for them (ADR 16), and the errors of their
//! imports.

#[path = "support/project.rs"]
mod project;
#[path = "support/seen.rs"]
mod seen;
#[path = "support/steps.rs"]
mod steps;
mod support;

use std::fs;
use std::path::Path;

use aula_command::{Command, CommandName};
use aula_runtime::{Folders, Program};
use seen::Seen;
use serde_json::json;
use tempfile::TempDir;

/// The package of the types of aula.
const TYPES: [(&str, &str); 1] = [(
    "types/node_modules/@beff/aula/package.json",
    r#"{ "exports": { ".": { "types": "./index.d.ts" } } }"#,
)];

/// A project in a new temporary folder, with files by their paths from it.
struct Project {
    root: TempDir,
    /// The folder of `aula.json`, from the root of the tree.
    folder: &'static str,
}

impl Project {
    fn new(files: &[(&str, &str)]) -> Self {
        let root = TempDir::new().expect("a folder");
        for (path, text) in project::PROJECT.iter().chain(&TYPES).chain(files) {
            let path = root.path().join(path);
            fs::create_dir_all(path.parent().expect("a folder")).expect("the folder");
            fs::write(path, text).expect("the file");
        }
        Self { root, folder: "." }
    }

    /// Runs `aula check` with a `tsc` that finds no error. `serve` is the body of the function `serve` of the program, with `host`,
    /// `load()`, `failed(loading)` and `shown(error)`: the message of the error of the run. The code reaches only the root,
    /// through `Seen` with `read`.
    fn check(&self, serve: &str, read: impl Fn(&Path) + Send + Sync + 'static) -> String {
        let mut modules = steps::modules(&format!(
            r#"
            provided["@beff/aula"] = {{ m: "the m of aula" }};
            const shown = (error) => {{
                const {{ code, message, location: at }} = error.diagnostic ?? {{ message: error.stack }};
                return `${{at?.file}}:${{at?.line}}:${{at?.col}} ${{code}}: ${{message}}`;
            }};
            const failed = (loading) => loading.then(() => "it loads", shown);
            export const serve = (declared, host) => {{
                const load = async () => (await host.project.load()).default;
                {serve}
            }};"#
        ));
        let files = Folders::open([self.root.path()]).expect("the folder opens");
        let (mut host, output) = support::host(Seen { files, read });
        host.cwd = self.root.path().display().to_string();
        host.tsc = concat!(env!("CARGO_MANIFEST_DIR"), "/tests/support/no-errors-tsc.sh").into();
        // The types of aula are next to its module.
        let entry = &format!("{}/main.js", host.cwd.trim_start_matches('/'));
        let main = modules.remove("main.js").expect("the program");
        modules.insert(entry.clone(), main);
        let project = Some(self.folder.to_owned());
        let command = Command { project, ..Command::new(CommandName::Check) };
        Program { entry, ..support::program(&modules) }.run(&command, host).expect("the run ends");
        // The error of a chapter is in the report.
        let messages = output.stderr.take() + &output.stdout.take();
        let error = messages.split_once("error[step]: ").unwrap_or_else(|| panic!("{messages}")).1;
        serde_json::from_str(error.lines().next().unwrap_or_default()).expect("JSON")
    }

    /// Runs `body` in a step of the first isolate: the text that it returns.
    fn run(&self, body: &str) -> String {
        let list = format!("left(JSON.stringify(String(await (async () => {{ {body} }})())))");
        self.check(&format!("return steps([], null, {{ list: async () => {list} }});"), |_| ())
    }

    /// The error of the load of the entry: its place, its code and its message.
    fn error(&self) -> String {
        self.run("return await failed(load())")
    }
}

#[test]
fn a_module_loads_when_an_import_asks_for_it() {
    let index =
        "export default { one: () => import(\"./one.ts\"), two: () => import(\"./two.ts\") };\n";
    let one = "import { SIZE } from \"./shared.ts\";\nexport default SIZE;\n";
    let project = Project::new(&[
        ("index.ts", index),
        ("one.ts", one),
        // Nothing asks for it: its error does not show.
        ("two.ts", "export default (;\n"),
        ("shared.ts", "export const SIZE: number = 2;\n"),
    ]);
    assert_eq!(project.run("return (await (await load()).one()).default"), "2");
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
    let values = Project::new(&files).run("return JSON.stringify(await load())");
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
    let cycle = Project::new(&files);
    assert_eq!(cycle.run("return (await load())()"), "3");
}

#[test]
fn an_import_call_with_a_path_in_a_variable_loads_the_file() {
    let index = "export default (name: string) => import(`./${name}.ts`);\n";
    let files = [("index.ts", index), ("one.ts", "export default 1;\n")];
    let project = Project::new(&files);
    let ran = project.run(
        "const get = await load();
        return `${(await get('one')).default}, ${await failed(get('gone'))}`;",
    );
    let gone = "import-missing: no file \"./gone.ts\" (looked for gone.ts)";
    assert_eq!(ran, format!("1, undefined:undefined:undefined {gone}"));
}

#[test]
fn the_isolates_run_the_same_text_and_have_their_own_modules() {
    let index = "import { count } from \"./count.ts\";\nexport default () => count.now++;\n";
    let count = "export const count = { now: 0 };\n";
    let project = Project::new(&[("index.ts", index), ("count.ts", count)]);
    let file = project.root.path().join("count.ts");
    // The file changes while the run goes on.
    let serve =
        "return steps(['v'], async () => ({ value: `${(await load())()} in the other one` }), {
        load: async () => {
            const next = await load();
            next();
            try { host.wasm('file:///change') } catch {}
            if (next() !== 1) throw new Error('the module of the first isolate is another one');
            return right([{ _tag: 'Right', right: loaded }]);
        },
    });";
    let ran = project.check(serve, move |path| {
        if path == Path::new("/change") {
            fs::write(&file, "export const count = { now: 50 };").expect("the file changes");
        }
    });
    assert_eq!(ran, "0 in the other one");
}

#[test]
fn an_import_with_an_error_has_its_code_and_its_place() {
    let error = |import: &str| {
        let index =
            format!("export const é = \"é\"; import x from \"{import}\";\nexport default x;\n");
        Project::new(&[("index.ts", &index), ("notes.txt", "notes")]).error()
    };
    assert_eq!(
        error("./gone.png"),
        "index.ts:1:37 import-missing: no file \"./gone.png\" (looked for gone.png)"
    );
    assert_eq!(
        error("./notes.txt"),
        "index.ts:1:37 import-kind: \"./notes.txt\" is not a module or a file that aula loads"
    );
    assert_eq!(
        error("lodash"),
        "index.ts:1:37 module-error: cannot find the package \"lodash\" in node_modules"
    );
    let files = [
        ("index.ts", "import { a, gone } from \"./a.ts\";\nexport default [a, gone];\n"),
        ("a.ts", "export const a = 1;\n"),
    ];
    assert_eq!(
        Project::new(&files).error(),
        "index.ts:1:13 module-error: The requested module './a.ts' does not provide an export named 'gone'"
    );
}

#[test]
fn an_error_in_a_file_has_its_place() {
    let error = |file: &str, text: &str| {
        let index = format!("import first from \"./{file}\";\nexport default first;\n");
        Project::new(&[("index.ts", &index), (file, text)]).error()
    };
    let syntax = error("first.ts", "const é = \"é\";\nexport default (;\n");
    assert_eq!(syntax, "first.ts:2:17 module-error: Unexpected token");
    let json = error("first.json", "{\n  \"a\": ,\n}\n");
    assert!(json.starts_with("first.json:2:8 module-error: expected value"), "{json}");
}

#[test]
fn a_common_js_module_is_an_error_at_its_import() {
    let error = |manifest: &str, files: &[(&str, &str)]| {
        let index = "import x from \"old/a\";\nexport default x;\n";
        let mut all = vec![("index.ts", index), ("node_modules/old/package.json", manifest)];
        all.extend_from_slice(files);
        Project::new(&all).error()
    };
    let expected =
        "index.ts:1:15 module-error: the package \"old\" is CommonJS: aula loads only ES modules";
    let a = r#"{ "exports": { "./a": "./a.js" } }"#;
    for text in [
        "exports.a = 1;\n",
        "module.exports = require(\"./b\");\n",
        "(function (root) { if (typeof module === \"object\") module.exports = 1; })(this);\n",
    ] {
        assert_eq!(error(a, &[("node_modules/old/a.js", text)]), expected);
    }
    let cjs = r#"{ "exports": { "./a": "./a.cjs" } }"#;
    assert_eq!(error(cjs, &[("node_modules/old/a.cjs", "exports.a = 1;\n")]), expected);
    // A script that uses none of the names of CommonJS is an ES module with no exports.
    let index = "import \"./plain.js\";\nexport default globalThis.plain;\n";
    let files = [("index.ts", index), ("plain.js", "globalThis.plain = 1;\n")];
    assert_eq!(Project::new(&files).run("return await load()"), "1");
}

#[test]
fn an_import_cannot_leave_the_folder_of_aula_json() {
    let outside = "goes out of the folder of aula.json";
    for (name, what) in [
        ("../out.ts", outside),
        ("/etc/passwd", "is an absolute path"),
        ("kit/../../out.ts", outside),
        ("wrong", outside),
    ] {
        let index = format!("export {{ default }} from \"{name}\";\n");
        let mut project = Project::new(&[
            ("in/index.ts", &index),
            ("in/aula.json", project::PROJECT[0].1),
            ("in/theme.ts", project::PROJECT[1].1),
            ("out.ts", "export default 1;\n"),
            ("node_modules/wrong/package.json", "{ \"main\": \"../../out.ts\" }"),
            ("node_modules/kit/package.json", "{}"),
        ]);
        project.folder = "in";
        assert_eq!(project.error(), format!("in/index.ts:1:25 import-outside: \"{name}\" {what}"));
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
        Project::new(&files)
    };
    let subpath = r#"{ "exports": { ".": "./index.js", "./runtime": { "types": "./r.d.ts", "import": "./esm/runtime.js" } } }"#;
    let list = r#"{ "exports": { ".": ["./first.js", "./second.js"] } }"#;
    for (name, import, manifest, file) in [
        ("@scope/lib", "@scope/lib/runtime", subpath, "esm/runtime.js"),
        ("listed", "listed", list, "first.js"),
        ("plain", "plain", r#"{ "main": "./main.mjs" }"#, "main.mjs"),
        ("path", "path/a.js", "{}", "a.js"),
    ] {
        let project = of(name, import, manifest, file);
        assert_eq!(project.run("return await load()"), "found it", "{name}");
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
    let ran = Project::new(&files).run(
        "const { file } = await load();
        const { project } = host;
        const text = new TextDecoder().decode(project.readMedia(file));
        const sizes = [file, 'pictures/other.svg', 'pictures/../pictures/logo.svg', 'index.ts', 'aula.json'];
        return JSON.stringify([text, sizes.map(project.mediaSize)]);",
    );
    assert_eq!(ran, r#"["<svg/>",[6,null,null,null,null]]"#);
}

#[test]
fn a_place_in_the_code_has_its_place_in_the_file() {
    let index = "type A = { a: string };

export default (): never => {
  const a: A = { a: \"é\" }; throw new Error(a.a);
};
";
    let ran = Project::new(&[("index.ts", index)]).run(
        "const fail = await load();
        try { fail(); } catch (error) {
            const [, line, col] = /tree:...index.ts:(\\d+):(\\d+)/.exec(error.stack);
            const place = host.project.place('tree:///index.ts', Number(line), Number(col));
            return JSON.stringify([place, host.project.place('file:///main.js', 1, 1)]);
        }",
    );
    assert_eq!(ran, r#"[["index.ts",4,34],null]"#);
}
