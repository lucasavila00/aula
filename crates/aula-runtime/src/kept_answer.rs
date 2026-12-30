//! The kept answer of a node that runs the code of a project: what the name of its file comes from, and the bytes of the file.

use std::env::consts::{ARCH, OS};
use std::fmt::Display;

use aula_check::project_rules::paths::relative;
use aula_check::project_rules::project::RunVideo;
use aula_contract::NarrationLanguage;
use aula_diagnostic::Location;
use serde::Serialize;
use serde::de::DeserializeOwned;

use crate::chapters::Failed;
use crate::isolates::Answer;
use crate::load::{FileId, Found, Hash, Reach};
use crate::project::Project;

/// The build id of the program, with the system and the processor that it is for: two of them can give two outputs.
pub type Build<'a> = (&'a str, &'static str, &'static str);

/// That of the program with the build id `id`.
pub fn build(id: &str) -> Build<'_> {
    (id, OS, ARCH)
}

/// All that decides the answer of a node on a chapter or on a video, and nothing else. `input` has the inputs that no other
/// field has.
#[derive(Serialize)]
pub struct AnswerKey<'a, I> {
    build: Build<'a>,
    /// The folder of the project from the working directory. The names of the files in the warnings start with it.
    folder: String,
    language: NarrationLanguage,
    /// The number of the chapter: none for a node on the video. Then how many the video has.
    chapter: (Option<u32>, usize),
    /// The title of the video with its place in `aula.json`, for the title card.
    title: Option<(&'a str, &'a Location)>,
    /// The modules that the work starts from, the first theme first. A later theme wins.
    modules: Vec<String>,
    /// Each file that they reach, in the order of the paths.
    files: Vec<ReachedFile>,
    input: I,
}

/// A file that the modules can reach.
#[derive(Serialize)]
struct ReachedFile {
    path: String,
    hash: Hash,
    /// The name of its package, and the folder of the package from the folder of the project.
    package: Option<(String, String)>,
    /// The text of each import that runs, with the path of the file that it found: none for a package of aula.
    imports: Vec<(String, Option<String>)>,
}

impl<'a, I> AnswerKey<'a, I> {
    /// That of the work with `input` on `chapter` of `video`, or on all of `video`, by the program `build`.
    /// `None`: a file does not load, so the work gives an error.
    pub fn new(
        build: Build<'a>,
        project: &Project,
        video: &'a RunVideo,
        chapter: Option<u32>,
        input: I,
    ) -> Option<Self> {
        let graph = &project.graph;
        // The title card and the video have no module.
        let own = chapter.and_then(|chapter| (chapter as usize).checked_sub(1));
        let own = own.map(|at| video.chapters.get(at));
        let own = own.map_or(Some(None), |module| module.map(Some))?;
        let themes = [Some(&project.declared.theme), video.playlist_theme.as_ref()];
        let modules = themes.into_iter().chain([video.theme.as_ref(), own]).flatten();
        let modules = modules.map(|module| graph.known(module)).collect::<Option<Vec<_>>>()?;
        let file = |id: &FileId| {
            let file = graph.file(id).ok()?;
            let imports = file.imports.iter().filter(|one| one.written.runs).map(|one| {
                let found = match one.to.as_ref().ok()? {
                    Found::File(id) => Some(id.to_string()),
                    Found::Provided => None,
                };
                Some((one.written.specifier.clone(), found))
            });
            let package = file.package.as_ref().map(|package| {
                let folder = package.folder.to_string_lossy();
                (package.name.clone(), relative(&graph.folder().to_string_lossy(), &folder))
            });
            let imports = imports.collect::<Option<_>>()?;
            Some(ReachedFile { path: id.to_string(), hash: file.hash, package, imports })
        };
        Some(Self {
            build,
            folder: relative(&project.cwd, &project.declared.folder),
            language: project.declared.json.language,
            chapter: (chapter, video.chapters.len()),
            title: (chapter == Some(0)).then_some((&*video.title, &video.place)),
            files: graph.reach(&modules, Reach::Runs).iter().map(file).collect::<Option<_>>()?,
            modules: modules.iter().map(ToString::to_string).collect(),
            input,
        })
    }
}

/// The bytes of the file of `answer`. Its parts are the value, what the code wrote, and each file, and before each part is its
/// length in 8 bytes.
pub fn bytes(answer: &Answer) -> Result<Vec<u8>, Failed> {
    let Answer { value, bytes, printed } = answer;
    let printed = json(printed)?;
    let mut out = Vec::new();
    for part in [value, &printed].into_iter().chain(bytes) {
        out.extend_from_slice(&(part.len() as u64).to_le_bytes());
        out.extend_from_slice(part);
    }
    Ok(out)
}

/// The answer that [`bytes`] made `bytes` of.
pub fn read(mut bytes: &[u8]) -> Result<Answer, Failed> {
    let mut parts = Vec::new();
    while !bytes.is_empty() {
        let part = bytes.split_first_chunk().and_then(|(length, rest)| {
            rest.split_at_checked(usize::try_from(u64::from_le_bytes(*length)).ok()?)
        });
        let (part, rest) = part.ok_or_else(|| wrong(&"it is not whole"))?;
        parts.push(part.to_vec());
        bytes = rest;
    }
    let mut parts = parts.into_iter();
    let (Some(value), Some(printed)) = (parts.next(), parts.next()) else {
        return Err(wrong(&"it is not whole"));
    };
    let printed = of_json(&printed)?;
    Ok(Answer { value, bytes: parts.collect(), printed })
}

/// The bytes of the file of `value`, which native code made.
pub fn json(value: &impl Serialize) -> Result<Vec<u8>, Failed> {
    serde_json::to_vec(value).map_err(|error| wrong(&error))
}

/// The value that [`json`] made `bytes` of.
pub fn of_json<T: DeserializeOwned>(bytes: &[u8]) -> Result<T, Failed> {
    serde_json::from_slice(bytes).map_err(|error| wrong(&error))
}

fn wrong(why: &dyn Display) -> Failed {
    Failed::Isolate(format!("a kept answer: {why}"))
}
