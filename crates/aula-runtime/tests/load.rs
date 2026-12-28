//! `host.project`: the modules of a project, which load when an import asks for them (ADR 16), and the errors of their
//! imports.

use std::fs;
use std::path::Path;

use crate::seen::Seen;
use crate::{project, steps, support};
use aula_command::{Command, CommandName};
use aula_runtime::{Folders, Program};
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
    /// The working directory, from the root.
    cwd: &'static str,
}

impl Project {
    fn new(files: &[(&str, &str)]) -> Self {
        let root = TempDir::new().expect("a folder");
        for (path, text) in project::PROJECT.iter().chain(&TYPES).chain(files) {
            let path = root.path().join(path);
            fs::create_dir_all(path.parent().expect("a folder")).expect("the folder");
            fs::write(path, text).expect("the file");
        }
        Self { root, folder: ".", cwd: "." }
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
        host.cwd = self.root.path().join(self.cwd).components().as_path().display().to_string();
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
import sizes from \"./sizes.json\" with { type: \"json\" };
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
        "index.ts:1:37 import-kind: \"./notes.txt\" is a .txt file: aula does not load this type"
    );
    assert_eq!(
        error("lodash"),
        "index.ts:1:37 module-error: the package \"lodash\" is not in node_modules"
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
        let with = if file.ends_with("json") { " with { type: \"json\" }" } else { "" };
        let index = format!("import first from \"./{file}\"{with};\nexport default first;\n");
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

/// A project whose entry is `index`, with the package `kit`: its `package.json` and its files.
fn with_kit(index: &str, manifest: &str, files: &[(&str, &str)]) -> Project {
    let kit = |path: &str| format!("node_modules/kit/{path}");
    let files: Vec<_> = files.iter().map(|(path, text)| (kit(path), *text)).collect();
    let manifest_path = kit("package.json");
    let mut all = vec![("index.ts", index), (&*manifest_path, manifest)];
    all.extend(files.iter().map(|(path, text)| (&**path, *text)));
    Project::new(&all)
}

const FOUND: &str = "export default \"found\";\n";
const OTHER: &str = "export default \"the other one\";\n";

#[test]
fn a_package_is_found_by_the_rules_of_node() {
    let loads = |import: &str, manifest: &str, files: &[(&str, &str)]| {
        let index = format!("import x from \"{import}\";\nexport default x;\n");
        let value = with_kit(&index, manifest, files).run("return await load()");
        assert_eq!(value, "found", "{import} of {manifest}");
    };
    let main = r#"{ "exports": { ".": "./a.js", "./b": { "types": "./b.d.ts", "import": "./esm/b.js" } } }"#;
    loads("kit", main, &[("a.js", FOUND)]);
    loads("kit/b", main, &[("esm/b.js", FOUND)]);
    loads("kit", r#"{ "exports": ["./a.js", "./b.js"] }"#, &[("a.js", FOUND), ("b.js", OTHER)]);

    // The order of the conditions is that of the package.
    let files = [("a.js", FOUND), ("b.js", OTHER)];
    loads("kit", r#"{ "exports": { "import": "./a.js", "default": "./b.js" } }"#, &files);
    loads("kit", r#"{ "exports": { "default": "./a.js", "import": "./b.js" } }"#, &files);
    let others = r#"{ "exports": { "node": "./b.js", "browser": "./b.js", "default": "./a.js" } }"#;
    loads("kit", others, &files);
    let nested = r#"{ "exports": { "import": { "require": "./b.js" }, "default": "./a.js" } }"#;
    loads("kit", nested, &files);

    // A wildcard. Of two that fit, the one with the longer start.
    let one = r#"{ "exports": { "./icons/*": "./src/*.js" } }"#;
    loads("kit/icons/a/b", one, &[("src/a/b.js", FOUND)]);
    let two = r#"{ "exports": { "./*": "./b.js", "./icons/*": "./src/*.js", "./icons/*.js": "./src/*.js" } }"#;
    loads("kit/icons/a", two, &[("src/a.js", FOUND), ("b.js", OTHER)]);
    loads("kit/icons/a.js", two, &[("src/a.js", FOUND), ("b.js", OTHER)]);

    // A package with no `exports`.
    let files = [("a.mjs", FOUND), ("b.js", OTHER)];
    loads("kit", r#"{ "main": "a.mjs", "module": "./b.js" }"#, &files);
    loads("kit/a.mjs", "{}", &files);

    // A private name, for a file and for another package.
    let private =
        r##"{ "main": "./a.js", "imports": { "#b": "./src/b.js", "#c/*": "./src/*.js" } }"##;
    let a = "import b from \"#b\";\nimport c from \"#c/c\";\nexport default b + c;\n";
    let files = [
        ("a.js", a),
        ("src/b.js", "export default \"fo\";"),
        ("src/c.js", "export default \"und\";"),
    ];
    loads("kit", private, &files);
    let package = r##"{ "main": "./a.js", "imports": { "#other": "other" } }"##;
    let files = [
        ("a.js", "export { default } from \"#other\";\n"),
        ("node_modules/other/package.json", "{ \"main\": \"./b.js\" }"),
        ("node_modules/other/b.js", FOUND),
    ];
    loads("kit", package, &files);
}

#[test]
fn a_package_that_is_a_link_is_one_module_with_its_own_packages() {
    // The folders of pnpm: `kit` and `other` import the same `deep`.
    let index = "import kit from \"kit\";\nimport other from \"other\";\nexport default [kit === other, kit.name];\n";
    let main = "{ \"main\": \"./a.js\" }";
    let deep = "export { default } from \"deep\";\n";
    let project = Project::new(&[
        ("index.ts", index),
        ("node_modules/.pnpm/kit@1/node_modules/kit/package.json", main),
        ("node_modules/.pnpm/kit@1/node_modules/kit/a.js", deep),
        ("node_modules/.pnpm/other@1/node_modules/other/package.json", main),
        ("node_modules/.pnpm/other@1/node_modules/other/a.js", deep),
        ("node_modules/.pnpm/deep@1/node_modules/deep/package.json", main),
        (
            "node_modules/.pnpm/deep@1/node_modules/deep/a.js",
            "export default { name: \"deep\" };\n",
        ),
    ]);
    for (link, target) in [
        ("kit", ".pnpm/kit@1/node_modules/kit"),
        ("other", ".pnpm/other@1/node_modules/other"),
        (".pnpm/kit@1/node_modules/deep", "../../deep@1/node_modules/deep"),
        (".pnpm/other@1/node_modules/deep", "../../deep@1/node_modules/deep"),
    ] {
        let link = project.root.path().join("node_modules").join(link);
        std::os::unix::fs::symlink(target, link).expect("the link is made");
    }
    assert_eq!(project.run("return JSON.stringify(await load())"), "[true,\"deep\"]");
}

#[test]
fn a_package_that_is_a_folder_of_the_project_is_the_module_of_its_path() {
    let index = "import { Road } from \"kit\";
import { Road as Same } from \"./packages/kit/road.ts\";
export default Road === Same;
";
    let project = Project::new(&[
        ("index.ts", index),
        ("packages/kit/package.json", "{ \"exports\": \"./road.ts\" }"),
        ("packages/kit/road.ts", "export class Road {}\n"),
        ("node_modules/readme.txt", ""),
    ]);
    let link = project.root.path().join("node_modules/kit");
    std::os::unix::fs::symlink("../packages/kit", link).expect("the link is made");
    assert_eq!(project.run("return await load()"), "true");
}

#[test]
fn the_name_of_a_file_does_not_depend_on_the_first_import() {
    // The packages are above the tree, as in a workspace of pnpm: two versions of `deep`.
    let store = "node_modules/.pnpm";
    let one = "import one from \"one\";\n";
    let two = "import two from \"two\";\n";
    let names = |imports: [&str; 2]| {
        let index = format!("{}export default [one.file, two.file];\n", imports.concat());
        let mut files = vec![
            ("project/index.ts".to_owned(), index),
            ("project/aula.json".to_owned(), project::PROJECT[0].1.to_owned()),
            ("project/theme.ts".to_owned(), project::PROJECT[1].1.to_owned()),
            (format!("project/{}", TYPES[0].0), TYPES[0].1.to_owned()),
            ("project/node_modules/readme.txt".to_owned(), String::new()),
        ];
        let main = "{ \"main\": \"./a.js\" }".to_owned();
        for (name, version) in [("one", 1), ("two", 2)] {
            let kit = format!("{store}/{name}@1/node_modules/{name}");
            files.push((format!("{kit}/package.json"), main.clone()));
            files.push((
                format!("{kit}/a.js"),
                "export { default } from \"deep/a.png\";\n".to_owned(),
            ));
            let deep = format!("{store}/deep@{version}/node_modules/deep");
            files.push((format!("{deep}/package.json"), "{}".to_owned()));
            files.push((format!("{deep}/a.png"), String::new()));
        }
        let files: Vec<_> = files.iter().map(|(path, text)| (&**path, &**text)).collect();
        let mut made = Project::new(&files);
        for (name, version) in [("one", 1), ("two", 2)] {
            let link = |at: String, to: String| {
                std::os::unix::fs::symlink(to, made.root.path().join(at))
                    .expect("the link is made");
            };
            link(
                format!("project/node_modules/{name}"),
                format!("../../{store}/{name}@1/node_modules/{name}"),
            );
            link(
                format!("{store}/{name}@1/node_modules/deep"),
                format!("../../deep@{version}/node_modules/deep"),
            );
        }
        made.cwd = "project";
        made.run("return JSON.stringify(await load())")
    };
    let expected = json!([
        "node_modules/.pnpm/deep@1/node_modules/deep/a.png",
        "node_modules/.pnpm/deep@2/node_modules/deep/a.png",
    ]);
    assert_eq!(names([one, two]), expected.to_string());
    assert_eq!(names([two, one]), expected.to_string());
}

/// The files next to each import of `IMPORTS`.
const FILES: [(&str, &str); 38] = [
    ("x.ts", "export const x = 1;\nexport type T = number;\nexport default x;\n"),
    ("only.js", "export default 1;\n"),
    ("Road.ts", "export default 1;\n"),
    ("types.d.ts", "export type T = number;\nexport declare const x: number;\n"),
    ("folder/index.ts", "export default 1;\n"),
    ("empty/a.ts", ""),
    ("rates.json", "\u{feff}{ \"eur\": 2, \"__proto__\": 3 }"),
    ("broken.json", "{\n  \"eur\": ,\n}\n"),
    ("clip.mp4", ""),
    ("photo.png", ""),
    ("voice.mp3", ""),
    ("text.ttf", ""),
    ("style.css", ""),
    ("view.tsx", ""),
    ("old.cjs", ""),
    ("old.js", "exports.a = 1;\n"),
    ("named.js", "export default typeof require + typeof module + typeof exports;\n"),
    // A package with the paths of `exports`.
    (
        "node_modules/kit/package.json",
        r#"{ "exports": { ".": "./a.js", "./rates.json": "./rates.json", "./photo.png": "./photo.png", "./style.css": "./style.css", "./no/*": null, "./gone": "./gone.js" } }"#,
    ),
    ("node_modules/kit/a.js", "export default 1;\n"),
    ("node_modules/kit/rates.json", "{ \"eur\": 2 }"),
    ("node_modules/kit/photo.png", ""),
    ("node_modules/kit/style.css", ""),
    // Packages that break a rule.
    ("node_modules/plain/package.json", "{}"),
    ("node_modules/plain/index.js", ""),
    ("node_modules/plain/a.js", ""),
    ("node_modules/no-main/package.json", r#"{ "main": "./gone.js" }"#),
    ("node_modules/no-json/package.json", "{ \"main\": "),
    ("node_modules/leaves/package.json", r#"{ "exports": "../a.js" }"#),
    ("node_modules/require/package.json", r#"{ "exports": { "require": "./a.js" } }"#),
    (
        "node_modules/browser/package.json",
        r#"{ "exports": { "types": "./a.d.ts", "browser": "./a.js" } }"#,
    ),
    ("node_modules/bad/package.json", r#"{ "exports": { "./*": "./*.js" } }"#),
    ("node_modules/bad/common.js", "exports.a = 1;\n"),
    ("node_modules/bad/node.js", "import \"path\";\n"),
    ("node_modules/bad/end.js", "import \"./node\";\n"),
    ("node_modules/bad/json.js", "import a from \"../kit/rates.json\";\nexport default a;\n"),
    ("node_modules/bad/computed.js", "export default (name) => import(name);\n"),
    (
        "node_modules/bad/calls.js",
        "export default typeof require === \"function\" ? require(\"kit\") : 1;\n",
    ),
    ("node_modules/bad/private.js", "import \"#gone\";\n"),
];

/// Each way to write an import, with each kind of file: the import, and the whole text of its error, or `loads`. `RULES`,
/// `KINDS` and `MADE` are texts that many errors have. With no other file, the error is in the file of the import.
const IMPORTS: &[(&str, &str)] = &[
    // A module of the project.
    ("import a, { x, type T } from \"./x.ts\"", "loads"),
    ("import a from \"./x\"", "loads"),
    ("import * as a from \"./x.ts\"", "loads"),
    ("import \"./x.ts\"", "loads"),
    ("import { x } from \"./x.ts\" with {}", "loads"),
    ("export * from \"./x.ts\"", "loads"),
    ("const a = await import(\"./x.ts\")", "loads"),
    ("const a = await import(`./x.ts`)", "loads"),
    ("import type { T } from \"./types.d.ts\"", "loads"),
    ("import { T } from \"./types.d.ts\"", "loads"),
    ("import \"./types.d.ts\"", "loads"),
    ("import a from \"./named.js\"", "loads"),
    ("const require = (name: string) => name; const a = require(\"./gone.js\")", "loads"),
    (
        "import { gone as a } from \"./x.ts\"",
        "1:10 module-error: The requested module './x.ts' does not provide an export named 'gone'",
    ),
    (
        "import { x as a } from \"./types.d.ts\"",
        "1:24 import-form: \"./types.d.ts\" has only types: the code cannot use a value from it. write `import type`, or import a file with code",
    ),
    // Data and media.
    ("import a from \"./rates.json\" with { type: \"json\" }", "loads"),
    ("import { default as a } from \"./rates.json\" with { \"type\": \"json\" }", "loads"),
    ("export { default } from \"./rates.json\" with { type: \"json\" }", "loads"),
    ("const a = await import(\"./rates.json\", { with: { type: \"json\" } })", "loads"),
    ("import a from \"kit/rates.json\" with { type: \"json\" }", "loads"),
    ("import a from \"./photo.png\"", "loads"),
    ("import a from \"kit/photo.png\"", "loads"),
    ("const a = await import(\"./clip.mp4\")", "loads"),
    (
        "import a from \"./broken.json\" with { type: \"json\" }",
        "broken.json:2:10 module-error: expected value at line 2 column 10",
    ),
    (
        "import a from \"./rates.json\"",
        "1:15 import-form: \"./rates.json\" is a JSON file: its import needs the type. write `import a from \"./rates.json\" with { type: \"json\" }`",
    ),
    (
        "import \"./rates.json\"",
        "1:8 import-form: \"./rates.json\" is a JSON file: its import needs the type. write `import \"./rates.json\" with { type: \"json\" }`",
    ),
    (
        "export { default } from \"./rates.json\"",
        "1:25 import-form: \"./rates.json\" is a JSON file: its import needs the type. write `export { default } from \"./rates.json\" with { type: \"json\" }`",
    ),
    (
        "const a = await import(\"./rates.json\")",
        "1:24 import-form: \"./rates.json\" is a JSON file: its import needs the type. write `import(\"./rates.json\", { with: { type: \"json\" } })`",
    ),
    (
        "const a = await import(\"./rates.json\", { assert: { type: \"json\" } })",
        "1:24 import-form: \"./rates.json\" is a JSON file: its import needs the type. write `import(\"./rates.json\", { with: { type: \"json\" } })`",
    ),
    (
        "import a from \"./rates.json\" assert { type: \"json\" }",
        "1:15 import-form: `assert` is the old form of `with`. write `import a from \"./rates.json\" with { type: \"json\" }`",
    ),
    (
        "import a from \"./rates.json\" with { type: \"css\" }",
        "1:15 import-form: aula takes only `with { type: \"json\" }`, for a JSON file. write `import a from \"./rates.json\" with { type: \"json\" }`",
    ),
    (
        "import a from \"./rates.json\" with { type: \"json\", mode: \"x\" }",
        "1:15 import-form: aula takes only `with { type: \"json\" }`, for a JSON file. write `import a from \"./rates.json\" with { type: \"json\" }`",
    ),
    (
        "import { eur as a } from \"./rates.json\" with { type: \"json\" }",
        "1:26 import-form: \"./rates.json\" is a JSON file, with one value: an import cannot take the name `eur` from it. write `import rates from \"./rates.json\" with { type: \"json\" }`, then `rates.eur`",
    ),
    (
        "import * as a from \"./rates.json\"",
        "1:20 import-form: \"./rates.json\" is a JSON file, with one value: an import cannot take `*` from it. write `import a from \"./rates.json\" with { type: \"json\" }`",
    ),
    (
        "export { eur } from \"./rates.json\"",
        "1:21 import-form: \"./rates.json\" is a JSON file, with one value: an import cannot take the name `eur` from it. write `import rates from \"./rates.json\" with { type: \"json\" }`, then `export const eur = rates.eur;`",
    ),
    (
        "import { width as a } from \"./photo.png\"",
        "1:28 import-form: \"./photo.png\" is a picture, with one value: an import cannot take the name `width` from it. write `import photo from \"./photo.png\"`, then `photo.width`",
    ),
    (
        "import a from \"./clip.mp4\" with { type: \"json\" }",
        "1:15 import-form: \"./clip.mp4\" is a clip: its import takes no `with`. remove it: write `import a from \"./clip.mp4\"`",
    ),
    (
        "const a = await import(\"./clip.mp4\", { with: { type: \"json\" } })",
        "1:24 import-form: \"./clip.mp4\" is a clip: its import takes no `with`. remove it: write `import(\"./clip.mp4\")`",
    ),
    (
        "import a from \"./photo.png\" with { type: \"png\" }",
        "1:15 import-form: \"./photo.png\" is a picture: its import takes no `with`. remove it: write `import a from \"./photo.png\"`",
    ),
    (
        "import a from \"./voice.mp3\" with { type: \"json\" }",
        "1:15 import-form: \"./voice.mp3\" is a sound: its import takes no `with`. remove it: write `import a from \"./voice.mp3\"`",
    ),
    (
        "import a from \"./text.ttf\" with { type: \"json\" }",
        "1:15 import-form: \"./text.ttf\" is a font: its import takes no `with`. remove it: write `import a from \"./text.ttf\"`",
    ),
    (
        "import { x as a } from \"./x.ts\" with { type: \"json\" }",
        "1:24 import-form: \"./x.ts\" is a module: its import takes no `with`. remove it: write `import { x as a } from \"./x.ts\"`",
    ),
    (
        "import a from \"./x.ts\" with { mode: \"x\" }",
        "1:15 import-form: aula takes only `with { type: \"json\" }`, for a JSON file. write `import a from \"./x.ts\"`",
    ),
    // Files that aula does not load.
    (
        "import \"./style.css\"",
        "1:8 import-kind: \"./style.css\" is a .css file: aula does not load this type. KINDS",
    ),
    (
        "import a from \"kit/style.css\" with { type: \"css\" }",
        "1:15 import-kind: \"kit/style.css\" is a .css file: aula does not load this type. KINDS",
    ),
    (
        "const a = await import(\"./view.tsx\")",
        "1:24 import-kind: \"./view.tsx\" is a .tsx file: aula does not load this type. KINDS",
    ),
    (
        "import a from \"./old.cjs\"",
        "1:15 module-error: old.cjs is CommonJS: aula loads only ES modules. write `import` and `export` in it, not `require` and `module.exports`",
    ),
    (
        "import a from \"./old.js\"",
        "1:15 module-error: old.js is CommonJS: aula loads only ES modules. write `import` and `export` in it, not `require` and `module.exports`",
    ),
    // `require` and computed paths.
    (
        "const a = require(\"./x.ts\")",
        "1:19 import-form: `require` is CommonJS: aula loads only ES modules. write `import { … } from \"./x.ts\"`",
    ),
    (
        "const a = require(\"./rates.json\")",
        "1:19 import-form: `require` is CommonJS: aula loads only ES modules. write `import rates from \"./rates.json\" with { type: \"json\" }`",
    ),
    (
        "const a = require(\"fs\")",
        "1:19 module-error: \"fs\" is a module of Node, and a video has no Node. remove the import. For data, import a file of the project",
    ),
    ("const a = (name: string) => import(`./${name}.ts`)", "1:36 COMPUTED"),
    ("const a = \"./x.ts\"; await import(a)", "1:34 COMPUTED"),
    ("const a = await import(\"./x\" + \".ts\")", "1:24 COMPUTED"),
    ("import a from \"bad/computed\"", "node_modules/bad/computed.js:1:33 COMPUTED"),
    // Paths with no file.
    (
        "import a from \"./gone.png\"",
        "1:15 import-missing: no file \"./gone.png\" (looked for gone.png). add the file, or correct the path: it starts at the folder of this file, like \"./pictures/shot.png\"",
    ),
    (
        "import a from \"./x.js\"",
        "1:15 import-missing: no file \"./x.js\" (looked for x.js). write \"./x.ts\"",
    ),
    (
        "import a from \"./only\"",
        "1:15 import-missing: no file \"./only\" (looked for only). write \"./only.js\"",
    ),
    (
        "import a from \"./road.ts\"",
        "1:15 import-missing: no file \"./road.ts\" (looked for road.ts). write \"./Road.ts\"",
    ),
    (
        "import a from \"./photo.PNG\"",
        "1:15 import-missing: no file \"./photo.PNG\" (looked for photo.PNG). write \"./photo.png\"",
    ),
    (
        "import a from \"./photo.png?url\"",
        "1:15 import-missing: no file \"./photo.png?url\" (looked for photo.png?url). write \"./photo.png\"",
    ),
    (
        "import a from \"./folder\"",
        "1:15 import-missing: \"./folder\" is a folder, and an import names a file. write \"./folder/index.ts\"",
    ),
    (
        "import a from \"./empty/\"",
        "1:15 import-missing: \"./empty/\" is a folder, and an import names a file. write the path of a file in it",
    ),
    (
        "import a from \"x.ts\"",
        "1:15 import-missing: \"x.ts\" is the name of a package, and not the path of a file. write \"./x.ts\"",
    ),
    (
        "import a from \"@/x.ts\"",
        "1:15 module-error: \"@/x.ts\" starts with a short name of a folder, and aula has none. write the path from the folder of this file, like \"./names.ts\"",
    ),
    (
        "import a from \"https://example.com/a.js\"",
        "1:15 module-error: \"https://example.com/a.js\" is an address: aula loads only files and packages. install the package, or save the file in the project, and import that",
    ),
    (
        "import a from \"/x.ts\"",
        "1:15 import-outside: \"/x.ts\" is an absolute path. write the path from the folder of this file, like \"./names.ts\"",
    ),
    (
        "import a from \"../x.ts\"",
        "1:15 import-outside: \"../x.ts\" goes out of the folder of aula.json. move the file into the folder of aula.json",
    ),
    // Packages.
    ("import a from \"kit\"", "loads"),
    (
        "const a = await import(\"gone\")",
        "1:24 module-error: the package \"gone\" is not in node_modules. install the package, or correct its name. The path of a file starts with \"./\"",
    ),
    (
        "import a from \"node:fs\"",
        "1:15 module-error: \"node:fs\" is a module of Node, and a video has no Node. remove the import. For data, import a file of the project",
    ),
    (
        "import a from \"fs/promises\"",
        "1:15 module-error: \"fs/promises\" is a module of Node, and a video has no Node. remove the import. For data, import a file of the project",
    ),
    (
        "import a from \"kit/a.js\"",
        "1:15 module-error: the package \"kit\" does not give \"kit/a.js\". import a name that it gives: \"kit\", \"kit/rates.json\", \"kit/photo.png\", \"kit/style.css\", \"kit/gone\". RULES",
    ),
    (
        "import a from \"kit/no/a\"",
        "1:15 module-error: the package \"kit\" does not give \"kit/no/a\". import a name that it gives: \"kit\", \"kit/rates.json\", \"kit/photo.png\", \"kit/style.css\", \"kit/gone\". RULES",
    ),
    (
        "import a from \"kit/gone\"",
        "1:15 module-error: the package \"kit\" names a file that it does not have, for \"kit/gone\". install the package again, or use another version. RULES",
    ),
    (
        "import a from \"no-main\"",
        "1:15 module-error: the package \"no-main\" names a file that it does not have: \"./gone.js\". install the package again, or use another version. RULES",
    ),
    (
        "import a from \"plain\"",
        "1:15 module-error: the package \"plain\" names no module: its package.json has no `exports` and no `main`. write `exports` in its package.json. RULES",
    ),
    (
        "import a from \"plain/a\"",
        "1:15 module-error: the package \"plain\" has no file \"a\". write the whole name of the file, with its extension. RULES",
    ),
    (
        "import a from \"browser\"",
        "1:15 module-error: the package \"browser\" gives \"browser\" only for \"types\", \"browser\", and aula takes `import` and `default`. write `import` or `default` in its package.json. RULES",
    ),
    (
        "import a from \"leaves\"",
        "1:15 module-error: Invalid \"exports\" target \"../a.js\" defined for '.' in the package config node_modules/leaves/package.json. RULES",
    ),
    (
        "import a from \"require\"",
        "1:15 module-error: the package \"require\" is CommonJS: aula loads only ES modules. MADE",
    ),
    (
        "import a from \"bad/common\"",
        "1:15 module-error: the package \"bad\" is CommonJS: aula loads only ES modules. MADE",
    ),
    (
        "import a from \"bad/node\"",
        "node_modules/bad/node.js:1:8 module-error: the package \"bad\" needs Node (\"path\"), and a video has none. MADE",
    ),
    (
        "import a from \"bad/end\"",
        "node_modules/bad/end.js:1:8 module-error: the package \"bad\" has no file \"./node\". write the whole name of the file, with its extension. RULES",
    ),
    (
        "import a from \"bad/json\"",
        "node_modules/bad/json.js:1:15 import-form: \"../kit/rates.json\" is a JSON file: its import needs the type. write `import a from \"../kit/rates.json\" with { type: \"json\" }`",
    ),
    (
        "import a from \"bad/calls\"",
        "node_modules/bad/calls.js:1:56 import-form: `require` is CommonJS: aula loads only ES modules. write `import { … } from \"kit\"`",
    ),
    (
        "import a from \"bad/private\"",
        "node_modules/bad/private.js:1:8 module-error: Cannot find module '#gone'. RULES",
    ),
    (
        "import a from \"no-json\"",
        "1:15 module-error: node_modules/no-json/package.json: EOF while parsing a value at line 1 column 10. RULES",
    ),
    (
        "import a from \"\"",
        "1:15 module-error: The specifiers must be a non-empty string. Received \"\". RULES",
    ),
];

/// `text` with the long texts in the place of their names in `IMPORTS`.
fn whole(text: &str) -> String {
    text.replace("RULES", "aula finds the files of packages with oxc_resolver (https://github.com/oxc-project/oxc-resolver), by the rules of Node for ES modules")
        .replace("KINDS", "aula loads modules (.ts, .mts, .js, .mjs), data (.json) and files with one of these extensions: mp4, webm, wav, mp3, png, jpg, jpeg, webp, gif, svg, ttf, otf")
        .replace("MADE", "It is not made for aula: write the code that you need in the project")
        .replace("COMPUTED", "import-not-literal: the code computes the path of this import: aula must know all the files before the code runs. write one `import()` for each file, each with its path as a text, like `import(\"./one.ts\")`")
}

#[test]
fn each_import_loads_or_says_what_to_write() {
    // Each import is in a file of its own, and one run loads them all.
    let name = |at: usize| format!("case-{at}.ts");
    let cases: Vec<_> = IMPORTS
        .iter()
        .enumerate()
        .map(|(at, (import, _))| {
            let uses = ["a", "x"].map(|one| format!("typeof {one}")).join(", ");
            (name(at), format!("{import};\nexport const used = () => [{uses}];\n"))
        })
        .collect();
    let calls: String =
        cases.iter().map(|(name, _)| format!("() => import(\"./{name}\"),\n")).collect();
    let index = format!("export default [{calls}];\n");
    let mut files = vec![("index.ts", &*index)];
    files.extend(FILES);
    files.extend(cases.iter().map(|(name, text)| (&**name, &**text)));
    let ran = Project::new(&files).run(
        "const said = (error) => {
            const { location: at, code, message, hint } = error.diagnostic ?? { message: error.stack };
            return `${at?.file}:${at?.line}:${at?.col} ${code}: ${message}${hint == null ? '' : `. ${hint}`}`;
        };
        const all = [];
        for (const one of await load()) all.push(await one().then(() => 'loads', said));
        return JSON.stringify(all);",
    );
    let ran: Vec<String> = serde_json::from_str(&ran).expect("a list");
    let mut wrong = Vec::new();
    for (at, ((import, expected), text)) in IMPORTS.iter().zip(&ran).enumerate() {
        let text = text.replace(&format!("{}:", name(at)), "");
        if text != whole(expected) {
            wrong.push(format!("{import}\n  is     {text}\n  not    {}", whole(expected)));
        }
    }
    assert!(wrong.is_empty(), "{}", wrong.join("\n"));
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
