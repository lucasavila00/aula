//! `aula build-cloud`: what an aula-cloud server runs to build a project (docs/contracts/build-play.md). It checks the
//! videos, speaks the sentences that the asset cache does not have, and saves the videos with their final sounds. Each step
//! gives its values to the next one. The folder of the command then has all that the server keeps.

use std::path::{Path, PathBuf};
use std::sync::Arc;

use aula_check::types::CheckEnd;
use aula_command::Command;
use aula_contract::aula_json::DeclaredPlaylist;
use aula_contract::{
    BUILD_JSON, BuildEnd, BuildJson, BuildPlaylist, BuiltSite, CONTRACT, FILES, Finding, PLAYS,
    PlayFile, SiteChapter, SiteVideo, SnapshotVideo, StoredFile, TEXTS, file_name, file_type,
};
use aula_diagnostic::{Diagnostic, Severity, plural, report};
use aula_site::out::site_out;
use serde::Serialize;

use super::building::first_paragraph;
use super::running::Ran;
use super::saving::{Folder, SavedVideo};
use super::{Checking, ProjectChecked, Written, findings_of, say};
use crate::Files;
use crate::chapters::Failed;
use crate::draw::{make_folder, write};
use crate::host::Failure;
use crate::run::{Printed, State};
use crate::speech_server::BROKEN;

/// The folder of the command. The code of the project does not reach it.
#[derive(Clone)]
pub(super) struct Out {
    files: Arc<dyn Files>,
    path: PathBuf,
}

fn json(value: &impl Serialize) -> Result<Vec<u8>, Failure> {
    serde_json::to_vec(value).map_err(|error| error.to_string().into())
}

impl Out {
    /// The folder `path` for the project in the folder `project`: a new or an empty one.
    pub(super) fn new(state: &State, path: &str, project: &str) -> Result<Self, Diagnostic> {
        site_out(project, path)?;
        let refused = |message| {
            Diagnostic::error(message)
                .code("wrong-argument")
                .hint("give a new or an empty folder, outside the project")
        };
        let files = Arc::clone(&state.hosted.files);
        make_folder(&*files, Path::new(path)).map_err(|failure| refused(failure.message))?;
        match files.list(Path::new(path)) {
            Ok(inside) if inside.is_empty() => Ok(Self { files, path: path.into() }),
            Ok(_) => Err(refused(format!("the folder {path} is not empty"))),
            Err(error) => Err(refused(format!("cannot read the folder {path}: {error}"))),
        }
    }

    /// Writes the last file of the command: its result.
    fn end(&self, aula: &str, warnings: Vec<Finding>, end: BuildEnd) -> Result<(), Failure> {
        let mut result =
            json(&BuildJson { contract: CONTRACT, aula: aula.to_owned(), warnings, end })?;
        result.push(b'\n');
        write(&*self.files, &self.path.join(BUILD_JSON), &result).map(drop)
    }

    /// Writes `value` into the folder `folder`: the name of the file.
    fn add(&self, folder: &str, value: &impl Serialize) -> Result<String, Failure> {
        let bytes = json(value)?;
        let name = file_name(&bytes);
        write(&*self.files, &self.path.join(folder).join(&name), &bytes)?;
        Ok(name)
    }

    /// Writes the two files of a video whose other files are `saved`: what the site has of it.
    fn video(
        &self,
        link_id: Option<String>,
        Written { listed, loaded, text: read, .. }: &Written,
        text: SnapshotVideo,
        saved: SavedVideo,
    ) -> Result<SiteVideo, Failure> {
        let wrong = |what: &str| Failure::from(format!("the video {} has no {what}", listed.id));
        let narrator = loaded.look.narrator.clone();
        let SavedVideo { files, picture, starts, player } = saved;
        let first = starts.get(&narrator).ok_or_else(|| wrong("start of its narrator"))?;
        let (seconds, chapters) = (first.end, first.chapters.clone());
        let files = files.into_iter().map(|(name, size)| {
            let kind = file_type(&name).ok_or_else(|| wrong(&format!("type for {name}")))?;
            Ok((name, StoredFile { size, kind: kind.to_owned() }))
        });
        let files = files.collect::<Result<_, Failure>>()?;
        let play = self.add(PLAYS, &PlayFile { starts, player, files })?;
        let said = self.add(TEXTS, &text)?;
        let chapters = text.chapters.into_iter().zip(chapters);
        Ok(SiteVideo {
            id: listed.id.clone(),
            link_id: link_id.ok_or_else(|| wrong("link id"))?,
            title: loaded.title.clone(),
            description: first_paragraph(read),
            seconds,
            narrator,
            voices: listed.voices().to_vec(),
            picture,
            chapters: chapters
                .map(|(chapter, start)| SiteChapter {
                    id: chapter.id,
                    heading: chapter.heading,
                    start,
                })
                .collect(),
            text: said,
            play,
        })
    }
}

/// The errors of `findings`, and its warnings.
fn split(findings: Vec<(Severity, Finding)>) -> (Vec<Finding>, Vec<Finding>) {
    let (errors, warnings): (Vec<_>, Vec<_>) =
        findings.into_iter().partition(|(severity, _)| *severity == Severity::Error);
    let findings = |of: Vec<(_, Finding)>| of.into_iter().map(|(_, finding)| finding).collect();
    (findings(errors), findings(warnings))
}

/// The end of a build whose project does not load. The output has the problems too: it is the log of the build. `printed` is
/// what the code of the project wrote.
pub(super) fn refused(
    state: &mut State,
    printed: Vec<Printed>,
    out: &Out,
    problems: &[Diagnostic],
) -> Result<CheckEnd, Failure> {
    say(state, printed, &report::text(problems), true)?;
    let (errors, warnings) = split(findings_of(None, None, problems));
    out.end(&state.version, warnings, BuildEnd::Failed { errors })?;
    Ok(CheckEnd { lines: vec![], ok: true })
}

impl Checking {
    /// Refuses a project whose language is not `expected`, that of the install.
    fn right_language(&self, expected: &str) -> Result<(), Diagnostic> {
        let language = self.project.declared.json.language.tag();
        if language == expected {
            return Ok(());
        }
        let message = format!(
            "the project is in {language}: this install builds projects in {expected}. Set \"language\": \"{expected}\" in aula.json"
        );
        Err(Diagnostic::error(message).code("wrong-language"))
    }

    /// The end of a build whose sentences are not all spoken: `found` has the reason. A sentence that is spoken stays in the
    /// asset cache.
    async fn unspoken(
        &self,
        out: &Out,
        warnings: Vec<Finding>,
        found: Vec<Diagnostic>,
    ) -> Result<CheckEnd, Failed> {
        let text = report::text(&found);
        let said = self.first.ask(move |scope| say(State::of(scope), vec![], &text, true));
        said.await?;
        let broken = found.iter().any(|one| one.code.as_deref() == Some(BROKEN));
        let (errors, _) = split(findings_of(None, None, &found));
        let end = if broken { BuildEnd::Stopped { errors } } else { BuildEnd::Failed { errors } };
        out.end(&self.version, warnings, end)?;
        Ok(CheckEnd { lines: vec![], ok: true })
    }

    /// `aula build-cloud <out>`. The errors of the check and of the speech are a result, and the command then did its work.
    pub(super) async fn build_cloud(
        &self,
        command: &Command,
        out: Out,
    ) -> Result<CheckEnd, Failed> {
        let folder = || {
            for folder in [TEXTS, PLAYS] {
                make_folder(&*out.files, &out.path.join(folder))?;
            }
            Ok(Folder::new(Arc::clone(&out.files), out.path.join(FILES))?)
        };
        let ran = match self.right_language(command.language.as_deref().unwrap_or_default()) {
            Ok(()) => self.run(command, Some(&folder)).await?,
            Err(problem) => Ran::Refused(vec![problem]),
        };
        let (ProjectChecked { findings, videos, texts, .. }, saved) = match ran {
            Ran::Refused(problems) => {
                self.may_change().await?;
                let printed = self.take_printed();
                let refused = self
                    .first
                    .ask(move |scope| refused(State::of(scope), printed, &out, &problems));
                return Ok(refused.await?);
            }
            Ran::Checked(checked) => {
                self.may_change().await?;
                let (errors, warnings) = split(checked.findings);
                out.end(&self.version, warnings, BuildEnd::Failed { errors })?;
                return Ok(CheckEnd { lines: vec![], ok: true });
            }
            Ran::Unspoken(checked, problems) => {
                return self.unspoken(&out, split(checked.findings).1, problems).await;
            }
            Ran::Saved(checked, saved) => (checked, saved),
        };
        let (_, warnings) = split(findings);
        let listed = videos.iter().zip(texts).zip(saved);
        let json = &self.project.declared.json;
        let link_id = |video: &Written| json.video(&video.listed.id)?.link_id.clone();
        let listed =
            listed.map(|((video, text), saved)| out.video(link_id(video), video, text, saved));
        let listed = listed.collect::<Result<Vec<_>, _>>()?;
        let playlist = |playlist: &DeclaredPlaylist| BuildPlaylist {
            id: playlist.id.clone(),
            title: playlist.title.clone(),
            description: playlist.description.clone(),
            videos: playlist.videos.iter().map(|video| video.id.clone()).collect(),
        };
        let playlists = json.playlists.iter().map(playlist).collect();
        let line = format!("built {}", plural(listed.len(), "video", "videos"));
        let built = BuiltSite { description: json.description.clone(), playlists, videos: listed };
        out.end(&self.version, warnings, BuildEnd::Built(built))?;
        Ok(CheckEnd { lines: vec![line], ok: true })
    }
}
