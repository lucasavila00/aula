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

#[test]
fn an_es_module_that_names_require_loads() {
    let old =
        "export default typeof require === \"function\" ? 1 : typeof module + typeof exports;\n";
    let files = [("index.ts", "export { default } from \"./old.js\";\n"), ("old.js", old)];
    assert_eq!(Project::new(&files).run("return await load()"), "undefinedundefined");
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

/// The end of an error about a file of a package.
const RULES: &str = "aula finds the files of packages with oxc_resolver (https://github.com/oxc-project/oxc-resolver), by the rules of Node for ES modules";

/// The whole error of the import of `project`, with its fix: at the start is its place.
fn whole(project: &Project) -> String {
    project.run(
        "return await load().then(() => 'it loads', ({ diagnostic: { location: at, code, message, hint } }) =>
            `${at.file}:${at.line}:${at.col} ${code}: ${message}. ${hint}`)",
    )
}

#[test]
fn a_package_that_cannot_load_says_why() {
    let error = |import: &str, manifest: &str, files: &[(&str, &str)]| {
        let index = format!("import x from \"{import}\";\nexport default x;\n");
        let text = whole(&with_kit(&index, manifest, files));
        let text = text.strip_prefix("index.ts:1:15 ").unwrap_or(&text);
        text.replace(RULES, "RULES")
    };
    let a = [("a.js", FOUND)];
    let exports = r#"{ "exports": { ".": "./a.js", "./b": "./a.js", "./icons/*": "./*.js", "./icons/no/*": null, "./gone": "./gone.js" } }"#;
    let gives =
        "import a name that it gives: \"kit\", \"kit/b\", \"kit/icons/*\", \"kit/gone\". RULES";
    assert_eq!(
        error("kit/a.js", exports, &a),
        format!("module-error: the package \"kit\" does not give \"kit/a.js\". {gives}")
    );
    assert_eq!(
        error("kit/icons/no/a", exports, &a),
        format!("module-error: the package \"kit\" does not give \"kit/icons/no/a\". {gives}")
    );
    assert_eq!(
        error("kit/gone", exports, &a),
        "module-error: the package \"kit\" names a file that it does not have, for \"kit/gone\". install the package again, or use another version. RULES"
    );
    assert_eq!(
        error("kit", r#"{ "main": "./gone.js" }"#, &a),
        "module-error: the package \"kit\" names a file that it does not have: \"./gone.js\". install the package again, or use another version. RULES"
    );
    assert_eq!(
        error("kit/a", "{}", &a),
        "module-error: the package \"kit\" has no file \"a\". write the whole name of the file, with its extension. RULES"
    );
    let common_js = "module-error: the package \"kit\" is CommonJS: aula loads only ES modules. It is not made for aula: write the code that you need in the project";
    assert_eq!(error("kit", r#"{ "exports": { "require": "./a.js" } }"#, &a), common_js);
    assert_eq!(error("kit", r#"{ "main": "./a.cjs" }"#, &[("a.cjs", "")]), common_js);
    assert_eq!(
        error("kit", r#"{ "module": "./a.js" }"#, &[("a.js", FOUND), ("index.js", FOUND)]),
        "module-error: the package \"kit\" names no module: its package.json has no `exports` and no `main`. write `exports` in its package.json. RULES"
    );
    assert_eq!(
        error("kit", r#"{ "exports": { "types": "./a.d.ts", "browser": "./a.js" } }"#, &a),
        "module-error: the package \"kit\" gives \"kit\" only for \"types\", \"browser\", and aula takes `import` and `default`. write `import` or `default` in its package.json. RULES"
    );
    assert_eq!(
        error("gone", "{}", &a),
        "module-error: the package \"gone\" is not in node_modules. install the package, or correct its name. The path of a file starts with \"./\""
    );
    for name in ["node:fs", "fs", "fs/promises"] {
        assert_eq!(
            error(name, "{}", &a),
            format!(
                "module-error: \"{name}\" is a module of Node, and a video has no Node. remove the import. For data, import a file of the project"
            )
        );
    }
    // An error of the library has its own text.
    assert_eq!(
        error("kit", r#"{ "exports": "../a.js" }"#, &a),
        "module-error: Invalid \"exports\" target \"../a.js\" defined for '.' in the package config node_modules/kit/package.json. RULES"
    );
    // The place is the import of the package.
    let index = "export { default } from \"kit\";\n";
    let kit = |file| with_kit(index, "{ \"main\": \"./a.js\" }", &[("a.js", file)]);
    assert_eq!(
        whole(&kit("import \"path\";\n")),
        "node_modules/kit/a.js:1:8 module-error: the package \"kit\" needs Node (\"path\"), and a video has none. It is not made for aula: write the code that you need in the project"
    );
    assert_eq!(
        whole(&kit("import \"./b\";\n")),
        format!(
            "node_modules/kit/a.js:1:8 module-error: the package \"kit\" has no file \"./b\". write the whole name of the file, with its extension. {RULES}"
        )
    );
}

#[test]
fn json_and_media_have_one_form() {
    let files = [
        ("rates.json", "\u{feff}{ \"eur\": 2, \"__proto__\": 3 }"),
        ("clip.mp4", ""),
        ("photo.png", ""),
        ("voice.mp3", ""),
        ("text.ttf", ""),
        ("style.css", ""),
        ("x.ts", "export const x = 1;\nexport default x;\n"),
        ("node_modules/kit/package.json", "{}"),
        ("node_modules/kit/rates.json", "{ \"eur\": 2 }"),
        ("node_modules/kit/photo.png", ""),
    ];
    let project = |index: &str| {
        let mut all = vec![("index.ts", index)];
        all.extend(files);
        Project::new(&all)
    };
    for index in [
        "import a from \"./rates.json\" with { type: \"json\" };\nexport default a.eur + Object.keys(a).length;",
        "import { default as a } from \"./rates.json\" with { \"type\": \"json\" };\nexport default a.eur + 2;",
        "import a from \"kit/rates.json\" with { type: \"json\" };\nexport default a.eur + 2;",
        "const { default: a } = await import(\"./rates.json\", { with: { type: \"json\" } });\nexport default a.eur + 2;",
        "import { x } from \"./x.ts\" with {};\nexport default x + 3;",
        "import a from \"kit/photo.png\";\nexport default a.file === \"node_modules/kit/photo.png\" && 4;",
    ] {
        assert_eq!(project(index).run("return await load()"), "4", "{index}");
    }
    let reexport = "export { default } from \"./rates.json\" with { type: \"json\" };";
    assert_eq!(project(reexport).run("return (await load()).eur"), "2");

    let error = |import: &str| {
        let text = whole(&project(&format!("{import};\nexport default typeof a;\n")));
        text.split_once(' ').expect("a place").1.to_owned()
    };
    let needs = "import-form: \"./rates.json\" is a JSON file: its import needs the type. write";
    let one = |what: &str| {
        format!(
            "import-form: \"./rates.json\" is a JSON file, with one value: an import cannot take {what} from it. write"
        )
    };
    let none = |file: &str, kind: &str| {
        format!("import-form: \"{file}\" is {kind}: its import takes no `with`. remove it: write")
    };
    let only = "import-form: aula takes only `with { type: \"json\" }`, for a JSON file. write";
    for (import, expected) in [
        (
            "import a from \"./rates.json\"",
            format!("{needs} `import a from \"./rates.json\" with {{ type: \"json\" }}`"),
        ),
        (
            "const a = await import(\"./rates.json\")",
            format!("{needs} `import(\"./rates.json\", {{ with: {{ type: \"json\" }} }})`"),
        ),
        (
            "import { eur as a } from \"./rates.json\" with { type: \"json\" }",
            format!("{} `import rates from \"./rates.json\" with {{ type: \"json\" }}`, then `rates.eur`", one("the name `eur`")),
        ),
        (
            "import * as a from \"./rates.json\"",
            format!("{} `import a from \"./rates.json\" with {{ type: \"json\" }}`", one("`*`")),
        ),
        (
            "const a = 1;\nexport { eur } from \"./rates.json\"",
            format!("{} `import rates from \"./rates.json\" with {{ type: \"json\" }}`, then `export const eur = rates.eur;`", one("the name `eur`")),
        ),
        (
            "import a from \"./clip.mp4\" with { type: \"json\" }",
            format!("{} `import a from \"./clip.mp4\"`", none("./clip.mp4", "a clip")),
        ),
        (
            "import a from \"./photo.png\" with { type: \"png\" }",
            format!("{} `import a from \"./photo.png\"`", none("./photo.png", "a picture")),
        ),
        (
            "import a from \"./voice.mp3\" with { type: \"json\" }",
            format!("{} `import a from \"./voice.mp3\"`", none("./voice.mp3", "a sound")),
        ),
        (
            "import a from \"./text.ttf\" with { type: \"json\" }",
            format!("{} `import a from \"./text.ttf\"`", none("./text.ttf", "a font")),
        ),
        (
            "import { x as a } from \"./x.ts\" with { type: \"json\" }",
            format!("{} `import {{ x as a }} from \"./x.ts\"`", none("./x.ts", "a module")),
        ),
        (
            "import a from \"./rates.json\" with { type: \"css\" }",
            format!("{only} `import a from \"./rates.json\" with {{ type: \"json\" }}`"),
        ),
        (
            "import a from \"./x.ts\" with { mode: \"x\" }",
            format!("{only} `import a from \"./x.ts\"`"),
        ),
        (
            "import a from \"./style.css\" with { type: \"css\" }",
            "import-kind: \"./style.css\" is a .css file: aula does not load this type. aula loads modules (.ts, .mts, .js, .mjs), data (.json) and files with one of these extensions: mp4, webm, wav, mp3, png, jpg, jpeg, webp, gif, svg, ttf, otf".to_owned(),
        ),
    ] {
        assert_eq!(error(import), expected, "{import}");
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
