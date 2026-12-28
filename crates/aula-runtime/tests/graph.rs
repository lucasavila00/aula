//! The files that a run finds, in random projects with links, packages, clips and each form of import. The test writes each
//! file, so it knows the right file of each import: it does not ask the graph.

use std::collections::{BTreeMap, BTreeSet};
use std::fs;
use std::os::unix::fs::symlink;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

use crate::project::{THEME, aula_json};
use crate::seen::Seen;
use crate::{steps, support};
use aula_command::{Command, CommandName};
use aula_runtime::{Disk, Files, Folders};
use aula_site::paths::relative;
use serde::Deserialize;
use tempfile::TempDir;

/// The random projects. The number of a project is its start value: a failure says it.
const PROJECTS: u64 = 12;

/// The folder of `aula.json`, from the root of the test.
const COURSE: &str = "course";
/// The folders of the modules of the project. `linked` is a link to `a`.
const FOLDERS: [&str; 4] = ["", "a/", "a/b/", "c d/"];
/// The packages: the name, and the real folder from the folder of `aula.json`. `plain` is in the form of npm, `kit` in that
/// of pnpm, and `work` is a package of the same git repository.
const PACKAGES: [(&str, &str); 3] = [
    ("kit", "node_modules/.pnpm/kit@1/node_modules/kit/"),
    ("plain", "node_modules/plain/"),
    ("work", "../packages/work/"),
];
const CHAPTERS: usize = 3;

/// Numbers that look random (`SplitMix64`).
struct Random(u64);

impl Random {
    fn below(&mut self, end: usize) -> usize {
        self.0 = self.0.wrapping_add(0x9e37_79b9_7f4a_7c15);
        let mut one = self.0;
        one = (one ^ (one >> 30)).wrapping_mul(0xbf58_476d_1ce4_e5b9);
        one = (one ^ (one >> 27)).wrapping_mul(0x94d0_49bb_1331_11eb);
        ((one ^ (one >> 31)) % end as u64) as usize
    }

    fn one<T: Copy>(&mut self, all: &[T]) -> T {
        all[self.below(all.len())]
    }
}

/// A form of import.
#[derive(Clone, Copy, PartialEq)]
enum Form {
    Name,
    Default,
    All,
    Again,
    Effect,
    Type,
    TypeName,
}

impl Form {
    const EACH: [Self; 7] = [
        Self::Name,
        Self::Default,
        Self::All,
        Self::Again,
        Self::Effect,
        Self::Type,
        Self::TypeName,
    ];

    fn runs(self) -> bool {
        !matches!(self, Self::Type | Self::TypeName)
    }

    /// The import of the module `to` in the module `from`, and the value that it gives.
    fn text(self, from: usize, to: usize, name: &str) -> (String, Option<String>) {
        let own = format!("i{to}");
        match self {
            Self::Name => (format!("import {{ v{to} as {own} }} from \"{name}\";"), Some(own)),
            Self::Default => (format!("import {own} from \"{name}\";"), Some(own)),
            Self::All => {
                (format!("import * as {own} from \"{name}\";"), Some(format!("{own}.v{to}")))
            }
            Self::Again => (format!("export * from \"{name}\";"), None),
            Self::Effect => (format!("import \"{name}\";"), None),
            Self::Type => (
                format!(
                    "import type {{ T{to} }} from \"{name}\";\nexport type X{from}_{to} = T{to};"
                ),
                None,
            ),
            Self::TypeName => {
                (format!("export type X{from}_{to} = import(\"{name}\").T{to};"), None)
            }
        }
    }
}

struct Module {
    /// The real path from the folder of `aula.json`.
    id: String,
    /// The name of its package.
    package: Option<&'static str>,
    /// The number of each module that it imports, with the text of the import.
    imports: Vec<(usize, Form, String)>,
    /// The number of each clip that it imports, with the text of the import.
    clips: Vec<(usize, String)>,
}

impl Module {
    /// Its text, with `more` at the end. `reversed`: its imports are in the other order.
    fn text(&self, at: usize, reversed: bool, more: &str) -> String {
        let (mut lines, mut saw) = (Vec::new(), Vec::new());
        for (to, form, name) in &self.imports {
            let (line, value) = form.text(at, *to, name);
            lines.push(line);
            saw.extend(value);
        }
        let clip = |(to, name): &(usize, String)| format!("import c{to} from \"{name}\";");
        lines.extend(self.clips.iter().map(clip));
        if reversed {
            lines.reverse();
        }
        let clips: Vec<_> = self.clips.iter().map(|(to, _)| format!("c{to}.file")).collect();
        format!(
            "{}
export const v{at}: number = {at};
export type T{at} = number;
export default v{at};
const all = globalThis as unknown as {{ ran?: unknown[] }};
(all.ran ??= []).push({{ id: (import.meta as unknown as {{ url: string }}).url, saw: [{}], clips: [{}] }});
{more}
",
            lines.join("\n"),
            saw.join(", "),
            clips.join(", ")
        )
    }
}

/// What a module did when it ran.
#[derive(Debug, Deserialize)]
struct Ran {
    id: String,
    /// The value of each module that it uses.
    saw: Vec<usize>,
    /// The id and the text of each of its clips.
    clips: Vec<(String, String)>,
}

/// What the modules of each chapter did.
type Loaded = Vec<Vec<Ran>>;

struct Project {
    folder: TempDir,
    root: PathBuf,
    /// A module imports only later ones. The first are the chapters.
    modules: Vec<Module>,
    /// The real path of each clip, from the folder of `aula.json`.
    clips: Vec<String>,
    /// Whether the run reads the disk as on a server.
    server: bool,
}

/// The import of the file `to` in a module of the folder `from`.
fn path_from(from: &str, to: &str) -> String {
    let path = relative(&format!("/{COURSE}/{from}"), &format!("/{COURSE}/{to}"));
    if path.starts_with("../") { path } else { format!("./{path}") }
}

impl Project {
    fn new(random: &mut Random) -> Self {
        let mut modules = Vec::new();
        for at in 0..CHAPTERS + 6 {
            let id = format!("{}m{at}.ts", random.one(&FOLDERS));
            modules.push(Module { id, package: None, imports: vec![], clips: vec![] });
        }
        for (name, folder) in PACKAGES {
            for file in ["index", "part"] {
                let id = format!("{folder}{file}.ts");
                modules.push(Module { id, package: Some(name), imports: vec![], clips: vec![] });
            }
        }
        // The clips have one file name.
        let folders = ["", "a/", "c d/", PACKAGES[0].1, PACKAGES[2].1];
        let clips = folders.map(|folder| format!("{folder}shot.mp4"));
        for from in 0..modules.len() {
            for to in from + 1..modules.len() {
                if random.below(3) == 0
                    && let Some(name) = Self::name(&modules[from], &modules[to].id, random)
                {
                    let form = random.one(&Form::EACH);
                    modules[from].imports.push((to, form, name));
                }
            }
            for (to, clip) in clips.iter().enumerate() {
                if random.below(4) == 0
                    && let Some(name) = Self::name(&modules[from], clip, random)
                {
                    modules[from].clips.push((to, name));
                }
            }
        }
        let folder = TempDir::new().expect("a folder");
        let root = folder.path().canonicalize().expect("the folder is there");
        let server = random.below(2) == 0;
        let project = Self { folder, root, modules, clips: clips.into(), server };
        project.write_all();
        project
    }

    /// One of the texts that name the file `to` in the module `from`. `None`: that module cannot import it.
    fn name(from: &Module, to: &str, random: &mut Random) -> Option<String> {
        let folder = &from.id[..from.id.rfind('/').map_or(0, |at| at + 1)];
        let package = PACKAGES.iter().find(|(_, folder)| to.starts_with(folder));
        match (from.package, package) {
            (Some(own), Some((name, _))) if own == *name => Some(path_from(folder, to)),
            // Only `kit` has a package next to it.
            (None, Some((name, inside))) | (Some("kit"), Some((name @ "plain", inside))) => {
                Some(format!("{name}/{}", &to[inside.len()..]))
            }
            (Some(_), _) => None,
            (None, None) => {
                let mut names = vec![path_from(folder, to)];
                if let Some(inside) = to.strip_prefix("a/") {
                    names.push(path_from(folder, &format!("linked/{inside}")));
                }
                names.push(path_from(folder, &format!("links/{}", to.replace('/', "-"))));
                let name = names[random.below(names.len())].clone();
                let short = name.strip_suffix(".ts").filter(|_| random.below(3) == 0);
                Some(short.map_or(name.clone(), str::to_owned))
            }
        }
    }

    fn at(&self, id: &str) -> PathBuf {
        self.root.join(relative("/", &aula_site::paths::resolve(&format!("/{COURSE}"), id)))
    }

    fn write(&self, id: &str, text: &str) {
        let path = self.at(id);
        fs::create_dir_all(path.parent().expect("a folder")).expect("the folder is made");
        fs::write(path, text).expect("the file is written");
    }

    fn write_all(&self) {
        let chapters: Vec<_> = self.modules[..CHAPTERS].iter().map(|one| &*one.id).collect();
        self.write("aula.json", &aula_json(&[("v", &chapters)]));
        self.write(THEME.0, THEME.1);
        self.write("a/readme.txt", "");
        self.write("links/readme.txt", "");
        for (name, folder) in PACKAGES {
            let manifest = format!(r#"{{ "name": "{name}", "exports": {{ "./*": "./*" }} }}"#);
            self.write(&format!("{folder}package.json"), &manifest);
            if name != "plain" {
                let link = self.at(&format!("node_modules/{name}"));
                fs::create_dir_all(link.parent().expect("a folder")).expect("the folder is made");
                let folder = folder.trim_end_matches('/');
                symlink(path_from("node_modules/", folder), link).expect("the link is made");
            }
        }
        symlink("a", self.at("linked")).expect("the link is made");
        for file in self.modules.iter().map(|one| &one.id).chain(&self.clips) {
            if PACKAGES.iter().all(|(_, folder)| !file.starts_with(folder)) {
                let link = self.at(&format!("links/{}", file.replace('/', "-")));
                symlink(format!("../{file}"), link).expect("the link is made");
            }
        }
        self.write_modules(false);
        for (at, clip) in self.clips.iter().enumerate() {
            self.write(clip, &format!("clip {at}"));
        }
    }

    fn write_modules(&self, reversed: bool) {
        for (at, one) in self.modules.iter().enumerate() {
            self.write(&one.id, &one.text(at, reversed, ""));
        }
    }

    /// The numbers of the modules that the module `from` reaches: those that run, or those whose types count.
    fn reach(&self, from: usize, types: bool) -> BTreeSet<usize> {
        let mut found = BTreeSet::from([from]);
        // Each import is of a later module.
        for (at, one) in self.modules.iter().enumerate().skip(from) {
            if found.contains(&at) && !(types && one.package.is_some()) {
                let next = one.imports.iter().filter(|(_, form, _)| types || form.runs());
                found.extend(next.map(|(to, ..)| *to));
            }
        }
        found
    }

    /// Checks the chapters `given`, or all of them: what their modules did, or the messages when there is a type error. The
    /// command starts in the folder `cwd`. No file of code is read two times.
    fn check(&self, given: Option<usize>, cwd: &str) -> (Result<Loaded, String>, BTreeSet<String>) {
        let reads = Arc::<Mutex<Vec<PathBuf>>>::default();
        let seen = Arc::clone(&reads);
        let read = move |path: &Path| seen.lock().expect("no panic").push(path.to_owned());
        let ran = if self.server {
            let files = Folders::open([&self.root]).expect("the folder opens");
            self.check_on(Seen { files, read }, given, cwd)
        } else {
            self.check_on(Seen { files: Disk::default(), read }, given, cwd)
        };
        let mut found = BTreeSet::new();
        for path in reads.lock().expect("no panic").iter() {
            let name = relative(&self.at("").to_string_lossy(), &path.to_string_lossy());
            let many = name == "aula.json" || name.ends_with(".mp4");
            assert!(found.insert(name.clone()) || many, "a second read of {name}");
        }
        (ran, found)
    }

    fn check_on(
        &self,
        files: impl Files + 'static,
        given: Option<usize>,
        cwd: &str,
    ) -> Result<Loaded, String> {
        let chapters: Vec<_> = given.map_or_else(|| (0..CHAPTERS).collect(), |one| vec![one]);
        let modules = steps::modules(&format!(
            "export const serve = (declared, {{ project }}) => {{
                const [{{ chapters }}] = declared.videos;
                const of = (file) => [file, new TextDecoder().decode(project.readMedia(file))];
                const list = async () => {{
                    const all = [];
                    for (const at of {chapters:?}) {{
                        await project.load(chapters[at]);
                        all.push((globalThis.ran ?? []).splice(0).map((one) => ({{ ...one, clips: one.clips.map(of) }})));
                    }}
                    return left(JSON.stringify(all));
                }};
                return steps([], null, {{ list }});
            }};"
        ));
        let (mut host, output) = support::host(files);
        host.cwd = self.root.join(cwd).display().to_string();
        let command = Command {
            project: Some(relative(&format!("/{cwd}"), &format!("/{COURSE}"))),
            positional: given.iter().map(|at| (at + 1).to_string()).collect(),
            video: Some("v".to_owned()),
            ..Command::new(CommandName::Check)
        };
        let ran = support::program(&modules).run(&command, host);
        assert_eq!(ran, Ok(1));
        let messages = output.stderr.take() + &output.stdout.take();
        let Some((_, loaded)) = messages.split_once("error[step]: ") else { return Err(messages) };
        Ok(serde_json::from_str(loaded.lines().next().unwrap_or_default()).expect("JSON"))
    }

    /// Asserts that `loaded` has the right files. `clip` gives the number in the text of a clip.
    fn assert_right(&self, loaded: &Loaded, clip: impl Fn(usize) -> usize) {
        let mut before = BTreeSet::new();
        for (chapter, ran) in loaded.iter().enumerate() {
            let expected: BTreeSet<_> = &self.reach(chapter, false) - &before;
            let ids: BTreeMap<_, _> = ran.iter().map(|one| (&*one.id, one)).collect();
            assert_eq!((ran.len(), ids.len()), (expected.len(), expected.len()), "{ran:?}");
            for at in &expected {
                let module = &self.modules[*at];
                let url = format!("tree:///{}", module.id);
                let one = ids.get(&*url).unwrap_or_else(|| panic!("no {url} in {ids:?}"));
                let uses = [Form::Name, Form::Default, Form::All];
                let saw = module.imports.iter().filter(|(_, form, _)| uses.contains(form));
                assert_eq!(one.saw, saw.map(|(to, ..)| *to).collect::<Vec<_>>(), "{url}");
                let clips = module.clips.iter();
                let clips =
                    clips.map(|(to, _)| (self.clips[*to].clone(), format!("clip {}", clip(*to))));
                assert_eq!(one.clips, clips.collect::<Vec<_>>(), "{url}");
            }
            before.extend(expected);
        }
    }
}

/// Runs `test` with each random project.
fn each_project(test: impl Fn(&Project, &mut Random)) {
    for start in 0..PROJECTS {
        // It prints only when the test fails.
        println!("the project with the start value {start}");
        let mut random = Random(start);
        let project = Project::new(&mut random);
        println!("{}", project.folder.path().display());
        test(&project, &mut random);
    }
}

#[test]
fn each_file_runs_one_time_and_each_import_gets_its_file() {
    each_project(|project, _| {
        let ran = |cwd: &str| project.check(None, cwd).0.unwrap_or_else(|error| panic!("{error}"));
        project.assert_right(&ran(COURSE), |clip| clip);
        // The ids are the same from another folder, and with the imports in another order.
        project.write_modules(true);
        project.assert_right(&ran(""), |clip| clip);
        // Two clips change places.
        let last = project.clips.len() - 1;
        project.write(&project.clips[0], &format!("clip {last}"));
        project.write(&project.clips[last], "clip 0");
        let swapped = |clip| {
            if clip == 0 {
                last
            } else if clip == last {
                0
            } else {
                clip
            }
        };
        project.assert_right(&ran("course/a"), swapped);
    });
}

#[test]
fn a_type_error_shows_for_each_chapter_that_reaches_its_file() {
    each_project(|project, random| {
        let wrong = random.below(CHAPTERS + 6);
        let Module { id, .. } = &project.modules[wrong];
        let more = "export const wrong: string = 1;";
        project.write(id, &project.modules[wrong].text(wrong, false, more));
        for chapter in 0..CHAPTERS {
            let reached = project.reach(chapter, true);
            let (ran, read) = project.check(Some(chapter), COURSE);
            match ran {
                Ok(_) => assert!(!reached.contains(&wrong), "no error in {id}"),
                Err(error) => {
                    assert!(reached.contains(&wrong), "chapter {chapter}: {error}");
                    assert_eq!(error.matches("error[").count(), 1, "{error}");
                    assert!(error.contains("error[TS2322]") && error.contains(id), "{error}");
                }
            }
            // The check reads the modules of the project that the chapter reaches, and no other one.
            let own = |at: &usize| project.modules[*at].package.is_none();
            let expected = reached.iter().filter(|at| own(at)).map(|at| &project.modules[*at].id);
            let read = read.iter().filter(|name| {
                project.modules.iter().any(|one| one.package.is_none() && one.id == **name)
            });
            assert!(read.eq(expected.collect::<BTreeSet<_>>()), "chapter {chapter}");
        }
    });
}
