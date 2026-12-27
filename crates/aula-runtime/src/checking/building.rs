//! `aula build`: the check of the project, then its site in a folder. The files that a player needs to play a video
//! (`saving`) are in the site, unless a server gets it (`--for-server`): the server has them, and the command writes a file
//! with what the server needs to know (docs/contracts/build-play.md).
//!
//! `aula-site` lists the files of the site. This module reads the page of the player and the files of the videos, and
//! writes the bytes of each file of the list.

use std::collections::{BTreeMap, BTreeSet};
use std::path::{Path, PathBuf};
use std::time::Instant;

use aula_check::types::{CheckEnd, SnapshotMusic};
use aula_command::Command;
use aula_contract::{
    BuildBuilt, BuildCue, BuildFailed, BuildMetadata, BuildTimes, BuildVideo, CONTRACT, CheckTimes,
    Finding, HOST_FILE, Snapshot,
};
use aula_diagnostic::{Diagnostic, Severity, report};
use aula_site::catalog::known_voice;
use aula_site::out::{self, earlier_files_in, site_line, site_out};
use aula_site::paths::resolve;
use aula_site::{
    BuiltVideo, CopyFile, FileRepository, SavedVideos, SiteBuilt, SiteContent, SiteFilesOptions,
    SiteHost, SiteSource, SiteSourceVideo, site_files,
};
use serde::Deserialize;

use super::{BuildCheck, Checking, ProjectChecked, Scope, Written, ended, findings_of, say};
use crate::Files;
use crate::chapters::Failed;
use crate::draw::{make_folder, write};
use crate::host::{Failure, look, read, remove};
use crate::run::{Printed, State};

/// The names of the files of the player that its build writes next to its page.
#[derive(Deserialize)]
struct PlayerFiles {
    /// The files that only a page whose browser speaks loads.
    live: Vec<String>,
}

/// Why no `aula build` can have the options of `command`.
pub(super) fn permitted(command: &Command) -> Result<(), Diagnostic> {
    if command.prebuilt && command.for_server.is_some() {
        return Err(Diagnostic::error("--prebuilt and --for-server cannot be together: the host makes the final sounds of a site with --for-server")
            .code("wrong-argument")
            .hint("leave out one of them"));
    }
    Ok(())
}

/// The milliseconds from `start` to now.
fn since(start: Instant) -> u64 {
    start.elapsed().as_millis() as u64
}

/// Writes the metadata file `file` of a build for a server.
fn write_metadata(files: &dyn Files, file: &str, metadata: &BuildMetadata) -> Result<(), Failure> {
    let mut json = serde_json::to_vec(metadata).map_err(|error| error.to_string())?;
    json.push(b'\n');
    make_folder(files, Path::new(file).parent().unwrap_or(Path::new("/")))?;
    write(files, Path::new(file), &json).map(|_| ())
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

/// The end of a build for a server whose project does not load, with the metadata file `file`. The output has the problems
/// too: it is the log of the build. `printed` is what the code of the project wrote.
pub(super) fn refused(
    state: &mut State,
    printed: Vec<Printed>,
    file: &str,
    problems: &[Diagnostic],
    check: u64,
) -> Result<CheckEnd, Failure> {
    say(state, printed, &report::text(problems), true)?;
    let metadata = failed(&state.version, findings_of(None, None, problems), check);
    write_metadata(&*state.files, file, &metadata)?;
    Ok(CheckEnd { lines: vec![], ok: true })
}

/// The files of the output folder, for `earlier_files_in`. A path where nothing is gives `None`.
struct Earlier<'a>(&'a dyn Files);

impl Earlier<'_> {
    fn is_there(&self, path: &str) -> Result<bool, String> {
        look(self.0, Path::new(path), true)
            .map(|found| found.is_some())
            .map_err(|error| Failure::of_file(&error, &format!("stat '{path}'")).message)
    }
}

impl out::Folder for Earlier<'_> {
    fn list(&self, folder: &str) -> Result<Option<Vec<String>>, String> {
        if !self.is_there(folder)? {
            return Ok(None);
        }
        match self.0.list(Path::new(folder)) {
            Ok(entries) => Ok(Some(entries.into_iter().map(|(name, _)| name).collect())),
            Err(error) => Err(Failure::of_file(&error, &format!("scandir '{folder}'")).message),
        }
    }

    fn read(&self, path: &str) -> Result<Option<Vec<u8>>, String> {
        if !self.is_there(path)? {
            return Ok(None);
        }
        read(self.0, path).map(Some).map_err(|failure| failure.message)
    }
}

/// What a file of the site has.
enum Content {
    Bytes(Vec<u8>),
    /// The bytes of the saved file with this name. They are read when the file is written: the scenes and the sounds of a
    /// site are large.
    Saved(String),
}

/// The site before it is written: the path of each file, and what it has.
struct Site {
    files: Vec<(String, Content)>,
    built: SiteBuilt,
}

impl Checking {
    /// The files of the videos `videos` that the site copies: each one by its name in the messages, one time.
    fn clips(&self, videos: &[Written]) -> Result<Vec<(String, Vec<u8>)>, Failed> {
        let names: BTreeSet<_> = videos.iter().flat_map(|video| &video.clips).collect();
        let clip =
            |name: &String| Ok((name.clone(), read(&*self.files, &self.project.file(name)?)?));
        names.into_iter().map(clip).collect()
    }

    /// The site of the checked project `checked`, with all its bytes but those of its saved files.
    fn site(
        &self,
        command: &Command,
        checked: &ProjectChecked,
        saved: Option<SavedVideos>,
    ) -> Result<Site, Failed> {
        let page = self.first.ask(|scope| State::of(scope).modules.next_to_entry("../web/site"));
        let page = PathBuf::from(page.ok_or_else(ended)?);
        let of_page = |name: &str| read(&*self.files, &page.join(name).to_string_lossy());
        if look(&*self.files, &page.join("index.html"), true).ok().flatten().is_none() {
            return Err(Diagnostic::error("the site page is not built")
                .hint("run `pnpm --filter @beff/aula-player build`")
                .into());
        }
        let player: PlayerFiles = serde_json::from_slice(&of_page(".player.json")?)
            .map_err(|error| Failed::Isolate(format!(".player.json of the page: {error}")))?;
        let source = |video: &Written| {
            let Written { listed, loaded, text, clips, .. } = video;
            let music = loaded.look.music.clone();
            SiteSourceVideo {
                id: listed.id.clone(),
                title: loaded.title.clone(),
                playlist: listed.playlist.clone(),
                description: text.paragraphs().into_iter().flatten().next(),
                chapters: listed.chapters,
                notice: loaded.look.notice.clone(),
                music: music.map(|SnapshotMusic { track, seed }| (track, seed)),
                clips: clips.clone(),
            }
        };
        let project = &checked.project;
        let language = self.project.declared.json.language;
        let for_server = command.for_server.is_some();
        let options = SiteFilesOptions {
            base: command.base.clone(),
            media: self.clips(&checked.videos)?,
            local_assets: command.copy_cdn,
            cloud: self.cloud()?,
            host: if for_server { SiteHost::Cloud(HOST_FILE.to_owned()) } else { SiteHost::Static },
            saved,
            live: !for_server && !command.prebuilt,
            live_files: player.live,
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
            &String::from_utf8_lossy(&of_page("index.html")?),
            &self.files_of(&page, |_| false)?,
            &options,
        )?;
        let content = |content| -> Result<Content, Failed> {
            let bytes = match content {
                SiteContent::Saved(name) => return Ok(Content::Saved(name)),
                SiteContent::Text(text) => text.into_bytes(),
                SiteContent::Hosted(file) => self.hosted(vec![file])?.remove(0),
                SiteContent::Copy(CopyFile { source: FileRepository::Page, file }) => {
                    of_page(&file)?
                }
                SiteContent::Copy(CopyFile { source: FileRepository::Repository, file }) => {
                    let clip = options.media.iter().find(|(name, _)| *name == file);
                    let clip = clip.map(|(_, bytes)| bytes.clone());
                    clip.ok_or_else(|| Failed::Isolate(format!("no bytes of {file}")))?
                }
            };
            Ok(Content::Bytes(bytes))
        };
        let files = listed.files.into_iter().map(|file| Ok((file.path, content(file.content)?)));
        Ok(Site { files: files.collect::<Result<_, Failed>>()?, built: listed.built })
    }

    /// Writes the files `files` of a site into the folder `out`, in place of those of the site before it: how many bytes.
    /// The folder `saved` has the saved files.
    fn write_site(
        &self,
        files: &[(String, Content)],
        out: &str,
        saved: Option<&Path>,
    ) -> Result<u64, Failed> {
        self.may_change()?;
        let folder = Path::new(out);
        make_folder(&*self.files, folder)?;
        let earlier = earlier_files_in(&Earlier(&*self.files), out)?;
        for file in earlier.files {
            remove(&*self.files, &folder.join(file))?;
        }
        for parent in earlier.folders {
            let parent = folder.join(parent);
            if self.files.list(&parent).is_ok_and(|inside| inside.is_empty()) {
                remove(&*self.files, &parent)?;
            }
        }
        let mut size = 0;
        for (path, content) in files {
            let of_saved;
            let bytes = match content {
                Content::Bytes(bytes) => bytes,
                Content::Saved(name) => {
                    let saved = saved.unwrap_or(folder).join(name);
                    of_saved = read(&*self.files, &saved.to_string_lossy())?;
                    &of_saved
                }
            };
            let path = folder.join(path);
            make_folder(&*self.files, path.parent().unwrap_or(folder))?;
            write(&*self.files, &path, bytes)?;
            size += bytes.len() as u64;
        }
        Ok(size)
    }

    /// What a server needs to know of the site `built` of `videos`.
    fn built(
        &self,
        videos: &[Written],
        built: SiteBuilt,
        thumbnails: Option<&str>,
        (warnings, snapshot): (Vec<Finding>, Snapshot),
        times: BuildTimes,
    ) -> Result<BuildMetadata, Failed> {
        let (mut cache_numbers, mut cues) = (BTreeMap::new(), Vec::new());
        for Written { listed, cues: own, .. } in videos {
            for voice in &listed.voices {
                cache_numbers.insert(voice.clone(), known_voice(voice)?.cache);
            }
            for (chapter_number, own) in (0..).zip(own) {
                for cue in own {
                    let (video, sentences) = (listed.id.clone(), cue.spoken_sentences()?);
                    cues.push(BuildCue { video, chapter_number, sentences });
                }
            }
        }
        let video = |one: BuiltVideo| {
            let of = videos.iter().find(|video| video.listed.id == one.id);
            let page = one.page.zip(of).ok_or_else(|| format!("no page of {}", one.id));
            let (page, Written { listed, loaded, .. }) = page.map_err(Failed::Isolate)?;
            Ok(BuildVideo {
                link_id: listed.link_id.clone(),
                title: one.title,
                description: one.description,
                chapters: one.chapters,
                page,
                thumbnail: thumbnails.map(|folder| thumbnail_file(folder, &one.id)),
                narrator: loaded.look.narrator.clone(),
                prebuilt_voices: listed.voices.clone(),
                id: one.id,
            })
        };
        Ok(BuildMetadata::Built(BuildBuilt {
            contract: CONTRACT,
            aula: self.version.to_string(),
            warnings,
            times,
            site: built.site,
            videos: built.videos.into_iter().map(video).collect::<Result<_, Failed>>()?,
            language: self.project.declared.json.language,
            cache_numbers,
            cues,
            snapshot,
        }))
    }

    /// `aula build <out>`: checks the project, then writes its site. An error of the check stops it. With `--for-server`,
    /// the metadata file then says so, and the command did its work.
    pub(super) fn build(&self, cwd: &str, command: &Command) -> Result<CheckEnd, Failed> {
        let absolute = |path: &Option<String>| path.as_ref().map(|path| resolve(cwd, path));
        let (for_server, thumbnails) =
            (absolute(&command.for_server), absolute(&command.thumbnails));
        let out = resolve(cwd, command.positional.first().map_or("", String::as_str));
        let start = Instant::now();
        let build = BuildCheck {
            site: for_server.is_none() && thumbnails.is_none(),
            snapshot: for_server.is_some(),
            prebuilt: command.prebuilt,
        };
        let checked = self.project(&Scope { given: &[], only: None, build: Some(build) }, false);
        let check = since(start);
        let mut checked = match (checked, for_server.clone()) {
            (Err(Failed::Problems(problems)), Some(file)) => {
                self.may_change()?;
                let printed = self.take_printed();
                let refused = move |scope: &mut v8::PinScope<'_, '_>| {
                    refused(State::of(scope), printed, &file, &problems, check)
                };
                return Ok(self.first.ask(refused).ok_or_else(ended)??);
            }
            (checked, _) => checked?,
        };
        self.say(&checked.end.lines)?;
        let findings = std::mem::take(&mut checked.findings);
        if !checked.end.ok {
            if let Some(file) = &for_server {
                self.may_change()?;
                write_metadata(&*self.files, file, &failed(&self.version, findings, check))?;
            }
            return Ok(CheckEnd { lines: vec![], ok: for_server.is_some() });
        }

        let start = Instant::now();
        self.told("making the site".to_owned(), false);
        let folder = &self.project.declared.folder;
        // The final sounds and the bytes of each file, before the old site goes: a sentence that cannot be spoken, or a
        // file that cannot be read, stops the command with the old site in place.
        let (mut work, mut saved) = (None, None);
        if for_server.is_none() {
            site_out(folder, &out)?;
            self.may_change()?;
            let made = work.insert(self.work_folder()?);
            saved = Some(self.saved(&checked.videos, command.prebuilt, &made.path)?);
        }
        let Site { files, built } = self.site(command, &checked, saved)?;
        let size = self.write_site(&files, &out, work.as_ref().map(|work| &*work.path))?;
        if let Some(folder) = &thumbnails {
            make_folder(&*self.files, Path::new(folder))?;
            for video in &checked.videos {
                let file = thumbnail_file(folder, &video.listed.id);
                write(&*self.files, Path::new(&file), &video.thumbnail.first_frame()?)?;
            }
        }
        if let Some((file, snapshot)) = for_server.zip(checked.snapshot.take()) {
            let times = BuildTimes { check, site: since(start) };
            let checked_with = (split(findings).1, snapshot);
            let metadata =
                self.built(&checked.videos, built, thumbnails.as_deref(), checked_with, times)?;
            write_metadata(&*self.files, &file, &metadata)?;
        }
        let line = site_line(folder, &out, checked.videos.len(), files.len(), size);
        Ok(CheckEnd { lines: vec![line], ok: true })
    }
}

/// The path of the picture of the thumbnail of the video `id` in `folder`.
fn thumbnail_file(folder: &str, id: &str) -> String {
    Path::new(folder).join(format!("{id}.png")).to_string_lossy().into_owned()
}
