//! `aula build`: the check of the project, then its site in a folder. The files that a player needs to play a video
//! (`saving`) are in the site. With `--for-server`, the command writes no site, but a file with what a server needs to know
//! of the videos (docs/contracts/build-play.md).
//!
//! `aula-site` lists the files of the site. This module reads the page of the player and the files of the videos, and
//! writes the bytes of each file of the list.

use std::collections::BTreeMap;
use std::io;
use std::path::Path;
use std::time::Instant;

use aula_check::types::{CheckEnd, SnapshotMusic};
use aula_command::Command;
use aula_contract::{
    BUILD_FILE, BuildBuilt, BuildCue, BuildFailed, BuildMetadata, BuildPlaylist, BuildSite,
    BuildTimes, BuildVideo, CONTRACT, CheckTimes, Finding, Snapshot,
};
use aula_diagnostic::{Diagnostic, Severity, report};
use aula_narration::script::VideoText;
use aula_site::catalog::voice;
use aula_site::out::{earlier_site, is_list_name, site_line, site_out};
use aula_site::paths::resolve;
use aula_site::{
    SavedVideos, SiteContent, SiteFilesOptions, SiteSource, SiteSourcePlaylist, SiteSourceVideo,
    site_files,
};

use super::{BuildCheck, Checking, ProjectChecked, Scope, Written, ended, findings_of, say};
use crate::Files;
use crate::chapters::Failed;
use crate::draw::{make_folder, write};
use crate::host::{Failure, read, remove};
use crate::player::Player;
use crate::run::{Printed, State};

/// Why no `aula build` can have the options of `command`.
pub(super) fn permitted(command: &Command) -> Result<(), Diagnostic> {
    let of_site = [
        ("--base", command.base.is_some()),
        ("--copy-cdn", command.copy_cdn),
        ("--prebuilt", command.prebuilt),
    ];
    match of_site.into_iter().find(|(_, given)| command.for_server && *given) {
        Some((option, _)) => {
            let why = format!("{option} is for a website, and --for-server writes none");
            Err(Diagnostic::error(why).code("wrong-argument").hint("leave out one of the two"))
        }
        None => Ok(()),
    }
}

/// The milliseconds from `start` to now.
fn since(start: Instant) -> u64 {
    start.elapsed().as_millis() as u64
}

/// Writes the metadata file of a build for a server, in the folder `out`: how many bytes.
fn write_metadata(files: &dyn Files, out: &str, metadata: &BuildMetadata) -> Result<u64, Failure> {
    let mut json = serde_json::to_vec(metadata).map_err(|error| error.to_string())?;
    json.push(b'\n');
    make_folder(files, Path::new(out))?;
    write(files, &Path::new(out).join(BUILD_FILE), &json)?;
    Ok(json.len() as u64)
}

/// The metadata of a build whose check took `check` milliseconds and has the findings `findings`, one of them an error.
fn failed(aula: &str, findings: Vec<(Severity, Finding)>, check: u64) -> BuildMetadata {
    let (errors, warnings) = split(findings);
    let (aula, times) = (aula.to_owned(), CheckTimes { check });
    BuildMetadata::Failed(BuildFailed { contract: CONTRACT, aula, errors, warnings, times })
}

/// The errors of `findings`, and its warnings.
fn split(findings: Vec<(Severity, Finding)>) -> (Vec<Finding>, Vec<Finding>) {
    let of = |one: Severity| {
        let own = findings.iter().filter(move |(severity, _)| *severity == one);
        own.map(|(_, finding)| finding.clone()).collect()
    };
    (of(Severity::Error), of(Severity::Warning))
}

/// The end of a build for a server whose project does not load, with its metadata file in the folder `out`. The output has the problems
/// too: it is the log of the build. `printed` is what the code of the project wrote.
pub(super) fn refused(
    state: &mut State,
    printed: Vec<Printed>,
    out: &str,
    problems: &[Diagnostic],
    check: u64,
) -> Result<CheckEnd, Failure> {
    say(state, printed, &report::text(problems), true)?;
    let metadata = failed(&state.version, findings_of(None, None, problems), check);
    write_metadata(&*state.files, out, &metadata)?;
    Ok(CheckEnd { lines: vec![], ok: true })
}

/// What a file of the site has.
enum Content {
    Bytes(Vec<u8>),
    /// The bytes of the saved file with this name. The site gets a copy: the scenes, the sounds and the clips of a site are
    /// large.
    Saved(String),
}

/// The description of the video with the text `text`: its first paragraph.
fn first_paragraph(text: &VideoText) -> Option<String> {
    text.paragraphs().into_iter().flatten().next()
}

impl Checking {
    /// The site of the checked project `checked`: the path of each file, and what it has.
    fn site(
        &self,
        command: &Command,
        checked: &ProjectChecked,
        saved: SavedVideos,
    ) -> Result<Vec<(String, Content)>, Failed> {
        let player = Player::open(&*self.files, &self.page)?;
        let source = |video: &Written| {
            let Written { listed, loaded, text, .. } = video;
            let music = loaded.look.music.clone();
            SiteSourceVideo {
                id: listed.id.clone(),
                title: loaded.title.clone(),
                playlist: listed.playlist.clone(),
                description: first_paragraph(text),
                chapters: listed.chapters,
                notice: loaded.look.notice.clone(),
                music: music.map(|SnapshotMusic { track, seed }| (track, seed)),
            }
        };
        let project = &checked.project;
        let language = self.project.declared.json.language;
        let options = SiteFilesOptions {
            base: command.base.clone(),
            local_assets: command.copy_cdn,
            cloud: self.cloud.clone(),
            saved,
            live: !command.prebuilt,
        };
        let listed = site_files(
            &checked.videos.iter().map(source).collect::<Vec<_>>(),
            &SiteSource {
                root: project.root,
                title: project.title.clone(),
                description: project.description.clone(),
                language,
                playlists: project.playlists.clone(),
            },
            &String::from_utf8_lossy(&player.read("index.html")?),
            &player.paths(options.live)?,
            &options,
        )?;
        let content = |content| -> Result<Content, Failed> {
            let bytes = match content {
                SiteContent::Saved(name) => return Ok(Content::Saved(name)),
                SiteContent::Text(text) => text.into_bytes(),
                SiteContent::Hosted(file) => self.hosted(vec![file])?.remove(0),
                SiteContent::Page(file) => player.read(&file)?,
            };
            Ok(Content::Bytes(bytes))
        };
        listed.into_iter().map(|file| Ok((file.path, content(file.content)?))).collect()
    }

    /// Writes the files `files` of a site into the folder `out`, in place of those of the site before it: how many bytes.
    /// The folder `saved` has the saved files.
    fn write_site(
        &self,
        files: &[(String, Content)],
        out: &str,
        saved: &Path,
    ) -> Result<u64, Failed> {
        self.may_change()?;
        let folder = Path::new(out);
        make_folder(&*self.files, folder)?;
        let inside = self
            .files
            .list(folder)
            .map_err(|error| Failure::of_file(&error, &format!("list {out}")))?;
        let mut lists = Vec::new();
        for (name, _) in inside.into_iter().filter(|(name, _)| is_list_name(name)) {
            let list = read(&*self.files, &folder.join(&name).display().to_string())?;
            lists.push((name, String::from_utf8_lossy(&list).into_owned()));
        }
        let earlier = earlier_site(lists)?;
        for file in earlier.files {
            remove(&*self.files, &folder.join(file))?;
        }
        for parent in earlier.folders.into_iter().rev() {
            let parent = folder.join(parent);
            if self.files.list(&parent).is_ok_and(|inside| inside.is_empty()) {
                remove(&*self.files, &parent)?;
            }
        }
        let mut size = 0;
        for (path, content) in files {
            let path = folder.join(path);
            make_folder(&*self.files, path.parent().unwrap_or(folder))?;
            size += match content {
                Content::Bytes(bytes) => {
                    write(&*self.files, &path, bytes)?;
                    bytes.len() as u64
                }
                Content::Saved(name) => {
                    let from = saved.join(name);
                    let copy =
                        || io::copy(&mut self.files.open(&from)?, &mut self.files.create(&path)?);
                    let failed =
                        |error| Failure::of_file(&error, &format!("write {}", path.display()));
                    copy().map_err(failed)?
                }
            };
        }
        Ok(size)
    }

    /// What a server needs to know of the checked project `checked`.
    fn built(
        &self,
        checked: &ProjectChecked,
        (warnings, snapshot): (Vec<Finding>, Snapshot),
        times: BuildTimes,
    ) -> Result<BuildMetadata, Failed> {
        let ProjectChecked { project, videos, .. } = checked;
        let (mut versions, mut cues) = (BTreeMap::new(), Vec::new());
        for Written { listed, cues: own, .. } in videos {
            for own in listed.voices().iter().filter_map(|id| voice(id)) {
                versions.insert(own.id.to_owned(), own.version.to_owned());
            }
            for (chapter_number, own) in (0..).zip(own) {
                for cue in own {
                    let (video, sentences) = (listed.id.clone(), cue.spoken_sentences()?);
                    cues.push(BuildCue { video, chapter_number, sentences });
                }
            }
        }
        let playlist = |playlist: &SiteSourcePlaylist| {
            let own = videos.iter().filter(|video| video.listed.playlist == playlist.id);
            BuildPlaylist {
                id: playlist.id.clone(),
                title: playlist.title.clone(),
                description: playlist.description.clone(),
                videos: own.map(|video| video.listed.id.clone()).collect(),
            }
        };
        let video = |Written { listed, loaded, text, .. }: &Written| BuildVideo {
            id: listed.id.clone(),
            link_id: listed.link_id.clone(),
            title: loaded.title.clone(),
            description: first_paragraph(text),
            chapters: listed.chapters,
            narrator: loaded.look.narrator.clone(),
            prebuilt_voices: listed.voices().to_vec(),
        };
        Ok(BuildMetadata::Built(BuildBuilt {
            contract: CONTRACT,
            aula: self.version.to_string(),
            warnings,
            times,
            site: BuildSite {
                root: project.root,
                playlists: project.playlists.iter().map(playlist).collect(),
            },
            videos: videos.iter().map(video).collect(),
            language: self.project.declared.json.language,
            versions,
            cues,
            snapshot,
        }))
    }

    /// `aula build <out>`: checks the project, then writes its site. An error of the check stops it. With `--for-server`,
    /// it writes only the metadata file, which can say that the check found errors: the command then did its work.
    pub(super) fn build(&self, cwd: &str, command: &Command) -> Result<CheckEnd, Failed> {
        let for_server = command.for_server;
        let out = resolve(cwd, command.positional.first().map_or("", String::as_str));
        let start = Instant::now();
        let build =
            BuildCheck { site: !for_server, snapshot: for_server, prebuilt: command.prebuilt };
        let checked = self.project(&Scope { given: &[], only: None, build: Some(build) }, false);
        let check = since(start);
        let mut checked = match checked {
            Err(Failed::Problems(problems)) if for_server => {
                self.may_change()?;
                let printed = self.take_printed();
                let refused = move |scope: &mut v8::PinScope<'_, '_>| {
                    refused(State::of(scope), printed, &out, &problems, check)
                };
                return Ok(self.first.ask(refused).ok_or_else(ended)??);
            }
            checked => checked?,
        };
        self.say(&checked.end.lines)?;
        let findings = std::mem::take(&mut checked.findings);
        if !checked.end.ok {
            if for_server {
                self.may_change()?;
                write_metadata(&*self.files, &out, &failed(&self.version, findings, check))?;
            }
            return Ok(CheckEnd { lines: vec![], ok: for_server });
        }

        let start = Instant::now();
        let folder = &self.project.declared.folder;
        if let Some(snapshot) = checked.snapshot.take() {
            let checked_with = (split(findings).1, snapshot);
            let times = BuildTimes { check, site: since(start) };
            let metadata = self.built(&checked, checked_with, times)?;
            self.may_change()?;
            let size = write_metadata(&*self.files, &out, &metadata)?;
            let file = format!("{out}/{BUILD_FILE}");
            let line = site_line(folder, &file, checked.videos.len(), 1, size);
            return Ok(CheckEnd { lines: vec![line], ok: true });
        }
        self.told("making the site".to_owned(), false);
        // The final sounds and the bytes of each file, before the old site goes: a sentence that cannot be spoken, or a
        // file that cannot be read, stops the command with the old site in place.
        site_out(folder, &out)?;
        self.may_change()?;
        let work = self.work_folder()?;
        let saved = self.saved(&checked.videos, command.prebuilt, &work.path)?;
        let files = self.site(command, &checked, saved)?;
        let size = self.write_site(&files, &out, &work.path)?;
        let line = site_line(folder, &out, checked.videos.len(), files.len(), size);
        Ok(CheckEnd { lines: vec![line], ok: true })
    }
}
