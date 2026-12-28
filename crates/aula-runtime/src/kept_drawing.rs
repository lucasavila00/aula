//! The kept drawing of the scene of a chapter: what the name of its file comes from, and the bytes of the file.

use std::env::consts::{ARCH, OS};
use std::fmt::Display;

use aula_contract::NarrationLanguage;
use aula_diagnostic::Location;
use aula_site::paths::relative;
use aula_site::project::RunVideo;
use aula_stage::narration::Narration;
use serde::Serialize;

use crate::chapters::Failed;
use crate::isolates::Answer;
use crate::load::{FileId, Found, Hash, Reach};
use crate::project::Project;

/// All that decides the drawing of a chapter, and nothing else.
#[derive(Serialize)]
pub struct DrawingKey<'a> {
    /// The build id of the program, with the system and the processor that it is for: two of them can draw one chapter in
    /// two ways.
    build: (&'a str, &'static str, &'static str),
    /// The folder of the project from the working directory. The names of the files in the warnings start with it.
    folder: String,
    language: NarrationLanguage,
    /// The number of the chapter, and how many the video has.
    chapter: (u32, usize),
    /// The title of the video with its place in `aula.json`, for the title card.
    title: Option<(&'a str, &'a Location)>,
    /// The modules that the drawing starts from, the first theme first. A later theme wins.
    modules: Vec<String>,
    /// Each file that they reach, in the order of the paths.
    files: Vec<DrawnFile>,
    narration: &'a Narration,
}

/// A file that a chapter can reach.
#[derive(Serialize)]
struct DrawnFile {
    path: String,
    hash: Hash,
    /// The name of its package, and the folder of the package from the folder of the project.
    package: Option<(String, String)>,
    /// The text of each import that runs, with the path of the file that it found: none for a package of aula.
    imports: Vec<(String, Option<String>)>,
}

impl<'a> DrawingKey<'a> {
    /// That of chapter `chapter` of `video` on `narration`, by the program with the build id `build`. `None`: a file does not
    /// load, so the drawing gives an error.
    pub fn new(
        build: &'a str,
        project: &Project,
        video: &'a RunVideo,
        chapter: u32,
        narration: &'a Narration,
    ) -> Option<Self> {
        let graph = &project.graph;
        // The title card has no module.
        let own = (chapter as usize).checked_sub(1).map(|at| video.chapters.get(at));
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
            Some(DrawnFile { path: id.to_string(), hash: file.hash, package, imports })
        };
        Some(Self {
            build: (build, OS, ARCH),
            folder: relative(&project.cwd, &project.declared.folder),
            language: project.declared.json.language,
            chapter: (chapter, video.chapters.len()),
            title: (chapter == 0).then_some((&*video.title, &video.place)),
            files: graph.reach(&modules, Reach::Runs).iter().map(file).collect::<Option<_>>()?,
            modules: modules.iter().map(ToString::to_string).collect(),
            narration,
        })
    }
}

/// The bytes of the file of `answer`. Its parts are the value, what the code wrote, and each file, and before each part is its
/// length in 8 bytes. `None`: the drawing gave errors, and no scene.
pub fn bytes(answer: &Answer) -> Result<Option<Vec<u8>>, Failed> {
    let Answer { value, bytes, printed } = answer;
    if bytes.is_empty() {
        return Ok(None);
    }
    let printed = serde_json::to_vec(printed).map_err(|error| wrong(&error))?;
    let mut out = Vec::new();
    for part in [value, &printed].into_iter().chain(bytes) {
        out.extend_from_slice(&(part.len() as u64).to_le_bytes());
        out.extend_from_slice(part);
    }
    Ok(Some(out))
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
    let printed = serde_json::from_slice(&printed).map_err(|error| wrong(&error))?;
    Ok(Answer { value, bytes: parts.collect(), printed })
}

fn wrong(why: &dyn Display) -> Failed {
    Failed::Isolate(format!("the file of a drawing: {why}"))
}
