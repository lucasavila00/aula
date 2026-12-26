//! `host.bundle`: the bundle of a repository, split at each `import()` (ADR 16), and the errors of its imports.

#[path = "support/runs.rs"]
mod runs;
mod support;

use std::collections::BTreeSet;
use std::io;
use std::os::unix::fs::symlink;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use std::{fs, mem, slice};

use aula_runtime::{Files, Folders, Kept, Kind, Program};
use runs::text_in;
use serde_json::{Value, json};
use support::{host, new_kept, program};

const THUMBNAIL: &str = "import { AulaThumbnail, m } from \"@beff/aula\";\nexport default AulaThumbnail(() => m.Circle());\n";

/// A repository in the folder `<name>/videos` of the tests, with files by their paths from it.
struct Repository {
    root: PathBuf,
    /// The folder of `aula.json`, from the root of the tree.
    folder: &'static str,
}

impl Repository {
    fn new(name: &str, files: &[(&str, &str)]) -> Self {
        let root = Path::new(env!("CARGO_TARGET_TMPDIR")).join("bundle").join(name).join("videos");
        let _ = fs::remove_dir_all(&root);
        for (path, text) in files {
            let path = root.join(path);
            fs::create_dir_all(path.parent().expect("a folder")).expect("the folder");
            fs::write(path, text).expect("the file");
        }
        Self { root: root.canonicalize().expect("the root"), folder: "" }
    }

    /// The `Either` of the bundle of `index.ts` of the folder, in a new process.
    fn bundle(&self) -> Value {
        let text = text_in(&self.code(), self.files()).expect("the run ends");
        serde_json::from_str(&text).expect("the bundle")
    }

    /// The code of a run reaches only the root.
    fn files(&self) -> Folders {
        Folders::open([&self.root]).expect("the folder opens")
    }

    /// Writes `text` to the file `path`.
    fn write(&self, path: &str, text: &str) {
        let path = self.root.join(path);
        fs::create_dir_all(path.parent().expect("a folder")).expect("the folder");
        fs::write(path, text).expect("the file");
    }

    /// The JSON of the bundle, in a process that keeps `kept`.
    fn bundle_in(&self, kept: &Arc<Kept>, files: impl Files + 'static) -> String {
        let main = format!(
            "export async function run(args, host) {{
                host.stdout(await (async () => {{ {} }})());
                return 0;
            }}",
            self.code()
        );
        let modules = [("main.js".to_owned(), main.into())].into();
        let (host, output) = host(files);
        let program = Program { kept: Arc::clone(kept), ..program(&modules) };
        assert_eq!(program.run(&[], host), Ok(0));
        output.stdout.take()
    }

    /// The code that returns the JSON of the bundle.
    fn code(&self) -> String {
        let index = Path::new(self.folder).join("index.ts");
        let index = index.display();
        let input = json!({
            "root": self.root,
            "folder": self.folder,
            "entry": "aula-entry.ts",
            "text": format!("import * as entry from \"./{index}\";\nexport default entry.default;\n"),
            "provided": ["@beff/aula", "@beff/aula-method"],
        });
        format!("return JSON.stringify(await host.bundle({input}))")
    }

    fn built(&self) -> Value {
        let mut bundle = self.bundle();
        assert_eq!(bundle["_tag"], "Right", "{bundle:#}");
        bundle["right"].take()
    }

    /// The errors: the code, the file, the line, the column and the message.
    fn errors(&self) -> Vec<String> {
        let bundle = self.bundle();
        bundle["left"].as_array().unwrap_or_else(|| panic!("{bundle:#}")).iter().map(line).collect()
    }
}

fn line(error: &Value) -> String {
    let text = |value: &Value| value.as_str().unwrap_or_default().to_owned();
    let at = &error["location"];
    let (file, code, message) = (text(&at["file"]), text(&error["code"]), text(&error["message"]));
    format!("{file}:{}:{} {code}: {message}", at["line"], at["col"])
}

fn texts(value: &Value) -> Vec<&str> {
    value.as_array().expect("a list").iter().filter_map(Value::as_str).collect()
}

/// The modules that load with the part of `module` (`null`: the entry).
fn loads<'a>(bundle: &'a Value, module: &Value) -> Vec<&'a str> {
    let parts = bundle["graph"]["parts"].as_array().expect("the parts");
    texts(&parts.iter().find(|part| part["module"] == *module).expect("the part")["loads"])
}

fn entry_code(bundle: &Value) -> &str {
    let files = bundle["files"].as_array().expect("the files");
    let entry = files.iter().find(|file| file["path"] == bundle["entry"]).expect("the entry");
    entry["code"].as_str().expect("the code")
}

fn video(chapters: &str) -> String {
    format!(
        "import {{ AulaVideo }} from \"@beff/aula\";\nexport default AulaVideo({{ id: \"demo\", chapters: [{chapters}], thumbnail: () => import(\"./thumbnail.ts\") }});\n"
    )
}

#[test]
fn each_import_call_has_a_file_of_its_own_and_loads_no_other_chapter() {
    let video = video("() => import(\"./one.ts\"), () => import(\"./two.ts\")");
    let large = format!("export const LARGE = \"{}\";\n", "large-module-marker ".repeat(2000));
    let chapter = |name: &str| {
        format!(
            "import {{ AulaChapter }} from \"@beff/aula\";\nimport {{ LARGE }} from \"./shared.ts\";\nexport default AulaChapter({{ id: \"{name}\", size: LARGE.length }});\n"
        )
    };
    let repository = Repository::new(
        "split",
        &[
            ("index.ts", &video),
            ("one.ts", &chapter("one")),
            ("two.ts", &chapter("two")),
            ("shared.ts", &large),
            ("thumbnail.ts", THUMBNAIL),
        ],
    );
    let bundle = repository.built();
    assert_eq!(loads(&bundle, &Value::Null), ["aula-entry.ts", "index.ts"]);
    assert!(!entry_code(&bundle).contains("large-module-marker"));
    // The code that two chapters share is in no chapter.
    assert_eq!(loads(&bundle, &json!("one.ts")), ["one.ts", "shared.ts"]);
    assert_eq!(loads(&bundle, &json!("two.ts")), ["shared.ts", "two.ts"]);
    assert_eq!(loads(&bundle, &json!("thumbnail.ts")), ["thumbnail.ts"]);
    assert_eq!(bundle["lazy"], json!([["index.ts", ["one.ts", "two.ts", "thumbnail.ts"]]]));
    // Each statement has its place, and an `import()` is no statement.
    let imports = &bundle["graph"]["imports"];
    let of = |module: &str| {
        let all = imports.as_array().expect("the imports");
        all.iter().find(|one| one["module"] == module).expect("the module").clone()
    };
    assert_eq!(
        of("one.ts"),
        json!({
            "module": "one.ts",
            "packageModule": false,
            "imports": [{ "module": "shared.ts", "place": { "file": "one.ts", "line": 2, "col": 23 } }],
        })
    );
    assert_eq!(of("index.ts")["imports"], json!([]));
}

#[test]
fn it_follows_the_imports_strips_the_types_and_keeps_the_packages_of_the_player() {
    let repository = Repository::new(
        "imports",
        &[
            (
                "index.ts",
                "import { m } from \"@beff/aula\";\nimport { method } from \"@beff/aula-method\";\nimport { helper } from \"./shared/helper\";\nimport type { Gone } from \"./gone.ts\";\ntype Unused = { a: Gone };\nconst note = 'import { m } from \"@beff/aula\"';\nexport default [m, method, helper(1), note];\n",
            ),
            (
                "shared/helper.ts",
                "export const helper = (x: number): number => {\n  throw new Error(\"boom \" + String(x));\n};\n",
            ),
        ],
    );
    let bundle = repository.built();
    let code = entry_code(&bundle);
    for part in [
        "from \"aula-provide:@beff/aula\"",
        "from \"aula-provide:@beff/aula-method\"",
        r#"import { m } from \"@beff/aula\""#,
        &format!("//# sourceMappingURL={}.map", bundle["entry"].as_str().expect("the name")),
    ] {
        assert!(code.contains(part), "{part}: {code}");
    }
    assert!(!code.contains("Unused"));
    let map = bundle["files"][0]["map"].as_str().expect("the map");
    let map: Value = serde_json::from_str(map).expect("JSON");
    let mut sources = texts(&map["sources"]);
    sources.sort_unstable();
    assert_eq!(sources, ["tree:aula-entry.ts", "tree:index.ts", "tree:shared/helper.ts"]);
    assert_eq!(map.get("sourcesContent"), None);
    assert_eq!(texts(&bundle["inputs"]), ["aula-entry.ts", "index.ts", "shared/helper.ts"]);
    assert_eq!(
        bundle["found"][1],
        json!(["index.ts", ["./shared/helper", "@beff/aula", "@beff/aula-method"]])
    );
}

#[test]
fn a_file_of_a_scene_is_an_asset() {
    let repository = Repository::new(
        "asset",
        &[
            ("index.ts", "import logo from \"./pictures/logo.svg\";\nexport default logo;\n"),
            ("pictures/logo.svg", "<svg/>"),
        ],
    );
    let bundle = repository.built();
    assert_eq!(texts(&bundle["inputs"]), ["aula-entry.ts", "index.ts", "pictures/logo.svg"]);
    let code = entry_code(&bundle);
    assert!(code.contains("file: \"pictures/logo.svg\""), "{code}");
    assert!(code.contains("Symbol.for(\"aula.asset\")"), "{code}");
}

#[test]
fn an_import_with_an_error_has_its_code_its_place_and_its_fix() {
    let repository = Repository::new(
        "errors",
        &[
            (
                "index.ts",
                "export const a = 1;\nimport gone from \"./pictures/gone.png\";\nimport notes from \"./notes.txt\";\nimport lost from \"lodash\";\nexport default [gone, notes, lost];\n",
            ),
            ("notes.txt", "notes"),
        ],
    );
    assert_eq!(
        repository.errors(),
        [
            "index.ts:2:18 import-missing: no file \"./pictures/gone.png\" (looked for pictures/gone.png)",
            "index.ts:3:19 import-kind: \"./notes.txt\" is not a module or a file that aula loads",
            "index.ts:4:18 bundle-error: cannot find the package \"lodash\" in node_modules",
        ]
    );
    let bundle = repository.bundle();
    let hint = |at: usize| bundle["left"][at]["hint"].as_str().unwrap_or_default().to_owned();
    assert!(hint(0).starts_with("add the file, or correct the path"));
    assert!(hint(1).ends_with("mp4, webm, wav, mp3, png, jpg, jpeg, webp, gif, svg, ttf, otf"));
}

#[test]
fn an_import_cannot_leave_the_folder_of_aula_json() {
    let mut repository = Repository::new(
        "outside",
        &[
            (
                "in/index.ts",
                "import a from \"../out.ts\";\nexport { b } from \"/etc/passwd\";\nexport const c = () => import(\"../../out.ts\");\nimport d from \"kit/../../out.ts\";\nimport e from \"wrong\";\nimport f from \"right\";\nexport default [a, d, e, f];\n",
            ),
            ("out.ts", "export default 1;\n"),
            ("node_modules/wrong/package.json", "{ \"main\": \"../../out.ts\" }"),
            ("node_modules/right/package.json", "{ \"main\": \"./a.js\" }"),
            ("node_modules/right/a.js", "export { default } from \"./b.js\";\n"),
            ("node_modules/right/b.js", "export default 1;\n"),
            ("node_modules/kit/package.json", "{}"),
        ],
    );
    repository.folder = "in";
    let outside = |place: &str, name: &str| {
        format!(
            "in/index.ts:{place} import-outside: \"{name}\" goes out of the folder of aula.json"
        )
    };
    assert_eq!(
        repository.errors(),
        [
            outside("1:15", "../out.ts"),
            "in/index.ts:2:19 import-outside: \"/etc/passwd\" is an absolute path".to_owned(),
            outside("3:31", "../../out.ts"),
            outside("4:15", "kit/../../out.ts"),
            outside("5:15", "wrong"),
        ]
    );
}

#[test]
fn a_package_is_found_as_node_finds_it() {
    let bundle_of = |name: &str, import: &str, files: &[(&str, &str)]| {
        let index = format!("import x from \"{import}\";\nexport default x;\n");
        let mut all = vec![("index.ts", index.as_str())];
        all.extend_from_slice(files);
        Repository::new(name, &all)
    };
    let module = "export default \"found it\";\n";
    let subpath = r#"{ "exports": { ".": "./index.js", "./runtime": { "types": "./r.d.ts", "import": "./esm/runtime.js" } } }"#;
    let list = r#"{ "exports": { ".": ["./first.js", "./second.js"] } }"#;
    for (name, import, manifest, file) in [
        ("exports", "@scope/lib/runtime", subpath, "node_modules/@scope/lib/esm/runtime.js"),
        ("list", "listed", list, "node_modules/listed/first.js"),
        ("main", "plain", r#"{ "main": "./main.mjs" }"#, "node_modules/plain/main.mjs"),
        ("path", "plain/a.js", "{}", "node_modules/plain/a.js"),
    ] {
        let package = import.trim_end_matches("/runtime").trim_end_matches("/a.js");
        let manifest_file = format!("node_modules/{package}/package.json");
        let repository = bundle_of(name, import, &[(&manifest_file, manifest), (file, module)]);
        assert!(entry_code(&repository.built()).contains("found it"), "{name}");
    }
    for (name, manifest, expected) in [
        ("empty", "{}", "node_modules/a/package.json gives no target for \".\""),
        (
            "wrong",
            r#"{ "exports": { ".": 3 } }"#,
            "node_modules/a/package.json: exports: 3 is not a target",
        ),
    ] {
        let repository = bundle_of(name, "a", &[("node_modules/a/package.json", manifest)]);
        assert_eq!(repository.errors(), [format!("index.ts:1:15 bundle-error: {expected}")]);
    }
}

#[test]
fn a_syntax_error_has_its_place() {
    let index = "import first from \"./first.ts\";\nexport default first;\n";
    let first = "const é = \"é\";\nexport default (;\n";
    let repository = Repository::new("syntax", &[("index.ts", index), ("first.ts", first)]);
    assert_eq!(repository.errors(), ["first.ts:2:17 bundle-error: Unexpected token"]);
}

#[test]
fn a_lazy_module_that_does_not_build_throws_its_error() {
    let one = "import { AulaChapter } from \"@beff/aula\";\nexport default AulaChapter(;\n";
    let two = "import { gone } from \"./gone.ts\";\nexport default gone;\n";
    let three = "import { other } from \"./two.ts\";\nexport default other;\n";
    let video = video(
        "() => import(\"./one.ts\"), () => import(\"./two.ts\"), () => import(\"./three.ts\")",
    );
    let files = [
        ("index.ts", &*video),
        ("one.ts", one),
        ("two.ts", two),
        ("three.ts", three),
        ("thumbnail.ts", THUMBNAIL),
    ];
    let bundle = Repository::new("lazy", &files).built();
    let broken: Vec<_> =
        bundle["broken"].as_array().expect("the errors").iter().map(line).collect();
    let expected = [
        "one.ts:2:28 bundle-error: Unexpected token",
        "two.ts:1:22 import-missing: no file \"./gone.ts\" (looked for gone.ts)",
    ];
    assert_eq!(broken, expected);
    let code = |module: &str| {
        let files = bundle["files"].as_array().expect("the files");
        let file = files.iter().find(|file| file["module"] == module).expect("the file");
        file["code"].as_str().expect("the code").to_owned()
    };
    let thrown = code("one.ts");
    assert!(
        thrown.contains("throw Object.assign(") && thrown.contains("Unexpected token"),
        "{thrown}"
    );
    assert!(code("thumbnail.ts").contains("AulaThumbnail"));

    // An error in a module that loads with the entry is an error of the bundle.
    let index = format!("import \"./two.ts\";\n{video}");
    let mut files = files;
    files[0].1 = &index;
    assert_eq!(Repository::new("eager", &files).errors(), expected[1..]);
}

/// Files that write down each question. With `changes`, a file has another size at each question.
struct Questions {
    files: Folders,
    asked: Arc<Mutex<Vec<String>>>,
    changes: bool,
}

impl Questions {
    fn note(&self, question: &str, path: &Path) -> u64 {
        let mut asked = self.asked.lock().expect("no panic");
        asked.push(format!("{question} {}", path.display()));
        if self.changes { asked.len() as u64 } else { 0 }
    }
}

impl Files for Questions {
    fn read(&self, path: &Path) -> io::Result<Vec<u8>> {
        self.note("read", path);
        self.files.read(path)
    }
    fn list(&self, path: &Path) -> io::Result<Vec<(String, Kind)>> {
        self.note("list", path);
        self.files.list(path)
    }
    fn stat(&self, path: &Path, follow: bool) -> io::Result<(Kind, u64)> {
        let more = self.note("stat", path);
        self.files.stat(path, follow).map(|(kind, size)| (kind, size + more))
    }
    fn real(&self, path: &Path) -> io::Result<PathBuf> {
        self.note("real", path);
        self.files.real(path)
    }
    fn write(&self, _: &Path, _: &[u8]) -> io::Result<()> {
        unreachable!("the bundler writes nothing")
    }
    fn make_folder(&self, _: &Path) -> io::Result<()> {
        unreachable!("the bundler writes nothing")
    }
    fn remove_file(&self, _: &Path) -> io::Result<()> {
        unreachable!("the bundler writes nothing")
    }
    fn remove_folder(&self, _: &Path) -> io::Result<()> {
        unreachable!("the bundler writes nothing")
    }
    fn rename(&self, _: &Path, _: &Path) -> io::Result<()> {
        unreachable!("the bundler writes nothing")
    }
}

/// A repository with one chapter that imports `./text.ts` and the package `words`.
fn with_a_package(name: &str) -> Repository {
    Repository::new(
        name,
        &[
            ("index.ts", &video("() => import(\"./one.ts\")")),
            (
                "one.ts",
                "import { TEXT } from \"./text.ts\";\nimport { WORD } from \"words\";\nexport default TEXT + WORD;\n",
            ),
            ("text.ts", "export const TEXT = \"first\";\n"),
            ("node_modules/words/package.json", r#"{ "exports": "./a.js" }"#),
            ("node_modules/words/a.js", "export const WORD = \"a\";\n"),
            ("node_modules/words/b.js", "export const WORD = \"b\";\n"),
            ("thumbnail.ts", THUMBNAIL),
        ],
    )
}

#[test]
fn the_next_run_takes_the_kept_bundle_and_asks_each_question_one_time() {
    let repository = with_a_package("kept");
    let kept = new_kept();
    let asked = Arc::<Mutex<Vec<String>>>::default();
    let questions =
        |changes| Questions { files: repository.files(), asked: Arc::clone(&asked), changes };
    let all = || mem::take(&mut *asked.lock().expect("no panic"));
    let first = repository.bundle_in(&kept, questions(false));
    let of_bundler = all();
    let different: BTreeSet<&String> = of_bundler.iter().collect();
    assert!(different.len() < of_bundler.len(), "the bundler asks some questions again");
    assert_eq!(repository.bundle_in(&kept, questions(false)), first);
    let mut of_kept = all();
    of_kept.sort();
    assert_eq!(of_kept.iter().collect::<Vec<_>>(), different.into_iter().collect::<Vec<_>>());
    assert_eq!(kept.projects(), slice::from_ref(&repository.root));

    // A bundle of files that change while the bundler reads them is not kept.
    let kept = new_kept();
    assert_eq!(repository.bundle_in(&kept, questions(true)), first);
    assert!(kept.projects().is_empty());
}

/// After each change, the bundle is that of a new process.
#[test]
fn a_kept_bundle_never_hides_a_change() {
    let repository = with_a_package("changes");
    let packages = repository.root.join("node_modules");
    let (words, other) = (packages.join("words"), packages.join("other"));
    let kept = new_kept();
    let mut last = String::new();
    let mut now = |what: &str, changes: bool| {
        let bundle = repository.bundle_in(&kept, repository.files());
        assert_eq!(bundle, repository.bundle_in(&new_kept(), repository.files()), "{what}");
        assert_eq!(bundle != last, changes, "{what}");
        last = bundle;
    };
    now("the first bundle", true);
    repository.write("text.ts", "export const TEXT = \"other\";\n");
    now("a text of the same length", true);
    repository.write("text.ts", "export const TEXT = \"other\";\n");
    now("the same bytes again", false);
    repository.write("node_modules/words/package.json", r#"{ "exports": "./b.js" }"#);
    now("another file of a package", true);
    fs::remove_file(repository.root.join("text.ts")).expect("the file goes");
    now("a file that is gone", true);
    repository.write("text.ts", "export const = ;\n");
    now("an error of the syntax", true);
    repository.write("text.ts", "export const TEXT = \"new\";\n");
    now("a file that is there again", true);
    fs::rename(&words, &other).expect("the package moves");
    now("a package that is gone", true);
    repository.write("node_modules/more/package.json", r#"{ "exports": "./a.js" }"#);
    repository.write("node_modules/more/a.js", "export const WORD = \"more\";\n");
    symlink("other", &words).expect("the link");
    now("a package that is a link", true);
    fs::remove_file(&words).expect("the link goes");
    symlink("more", &words).expect("the link");
    now("a link to another package", true);
    repository.write("index.ts", &video("() => import(\"./two.ts\")"));
    fs::rename(repository.root.join("one.ts"), repository.root.join("two.ts")).expect("it moves");
    now("another name of a chapter", true);
}

#[test]
fn each_project_has_its_own_bundle_and_eight_are_kept() {
    let kept = new_kept();
    let projects: Vec<Repository> = (0..9)
        .map(|n| {
            let project = with_a_package(&format!("project-{n}"));
            project.write("text.ts", &format!("export const TEXT = \"of {n}\";\n"));
            project
        })
        .collect();
    for _ in 0..2 {
        for (n, project) in projects.iter().enumerate() {
            let bundle = project.bundle_in(&kept, project.files());
            assert!(bundle.contains(&format!("of {n}")), "{bundle}");
        }
    }
    let folders: Vec<PathBuf> = projects.iter().map(|one| one.root.clone()).collect();
    assert_eq!(kept.projects(), folders[1..]);
    kept.forget_unused(Duration::from_secs(60));
    assert_eq!(kept.projects().len(), 8);
    kept.forget_unused(Duration::ZERO);
    assert!(kept.projects().is_empty());
}
