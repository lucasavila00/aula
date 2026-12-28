//! `aula export`: the check of a video, then its MP4 file from its saved files. ffmpeg encodes it.

use std::process;
use std::sync::Arc;

use aula_check::export::{VideoFormat, mp4_file, result_line, stopped_line};
use aula_check::types::CheckEnd;
use aula_command::Command;
use aula_contract::ServerVoice;
use aula_diagnostic::Diagnostic;
use aula_site::{HostedFile, catalog};
use futures_util::future::FutureExt;

use super::running::NotSaved;
use super::saving::Folder;
use super::{Checking, Selected, say, tell, text_of};
use crate::chapters::Failed;
use crate::export_cloud::Folder as SavedFolder;
use crate::ffmpeg::cannot_run;
use crate::host::{Failure, read};
use crate::hosted;
use crate::mp4::{Ffmpeg, Made, Mp4, WorkFolder, holds_clip};
use crate::run::State;
use crate::speech_server::SpeechServer;

/// The least memory of an export with more than 1440 lines, in GB. With less, only one or two chapters are made at a time.
const GIGABYTES_OF_4K: u64 = 8;
/// A computer that is sold with 8 GB gives a program a little less, for example 7.7 GB. It passes.
const LEAST_OF_4K: u64 = 7 << 30;

/// An error for a 4K export when the process can use only `memory` bytes. A person can start it on a small server, and it then
/// takes hours.
fn enough_memory(command: &Command, memory: u64) -> Result<(), Diagnostic> {
    let large = command.resolution.is_some_and(|height| height > 1440);
    if command.ignore_memory || !large || memory >= LEAST_OF_4K {
        return Ok(());
    }
    let has = (memory as f64 / f64::from(1 << 30) * 10.0).floor() / 10.0;
    let error = format!(
        "a 4K export needs {GIGABYTES_OF_4K} GB of memory, and aula can use {has} GB here. It would be very slow, or fail
  The limit is limits.maxMemoryGigabytes (4 when no file sets it), or the memory of the computer or container when that is less."
    );
    let fix = format!(
        "on your computer, set \"limits\": {{ \"maxMemoryGigabytes\": {GIGABYTES_OF_4K} }} in ~/.config/aula/config.jsonc
     in aula-cloud, set limits.maxMemoryGigabytes in aula-cloud.jsonc
     or use --resolution 1440
     or pass --ignore-memory to export anyway"
    );
    Err(Diagnostic::error(error).code("not-enough-memory").hint(fix))
}

impl Checking {
    /// The command of the ffmpeg of the run, with no argument.
    async fn ffmpeg(&self) -> Result<process::Command, Failed> {
        let command = self.first.ask(|scope| State::of(scope).host.ffmpeg());
        Ok(command.await.map_err(|error| cannot_run(&error))?)
    }

    pub(super) fn work_folder(&self) -> Result<WorkFolder<'_>, Failed> {
        Ok(WorkFolder::new(&*self.files, &self.temp)?)
    }

    /// Writes what the code of the chapters wrote, then `lines`.
    pub(super) async fn say(&self, lines: &[String]) -> Result<(), Failed> {
        let (printed, text) = (self.take_printed(), text_of(lines));
        let said = self.first.ask(move |scope| say(State::of(scope), printed, &text, false));
        Ok(said.await?)
    }

    /// Gives the video of `selected` the voice of `--narrator`: the voices of the project. It is an error when the voice of the
    /// video is not one of them.
    pub(super) async fn export_voice(
        &self,
        command: &Command,
        selected: &mut Selected,
        server: Option<&Arc<SpeechServer>>,
    ) -> Result<Vec<ServerVoice>, Failed> {
        let language = self.project.declared.json.language;
        let video = selected.one()?.to_owned();
        let videos = &mut selected.project.videos;
        let one = videos.iter_mut().find(|one| one.id == video).expect("it is one of the project");
        if let Some(asked) = &command.narrator {
            one.narrator.clone_from(asked);
        }
        one.prebuilt_voices = None;
        let ids = [one.narrator.clone()];
        if server.is_none() {
            let live = catalog::default_voice(language);
            let more = format!(", or add --narrator {live} to use the voice of aula");
            if let Some(problem) = catalog::not_live(&ids, &more) {
                return Err(problem.into());
            }
        }
        let [id] = &ids;
        let voices = self.voices(&ids, server).await?;
        if voices.iter().any(|one| one.voice.id == *id) {
            return Ok(voices);
        }
        if server.is_some()
            && let Some(problem) = catalog::not_on_server(&video, &ids, &voices)
        {
            return Err(problem.into());
        }
        let voices: Vec<_> = voices.iter().map(|one| &*one.voice.id).collect();
        let message = format!(
            "aula export cannot speak {id} in a video with the language {}",
            language.tag()
        );
        let wrong = Diagnostic::error(message).code("wrong-argument");
        let hint = format!("give --narrator one of these voices: {}", voices.join(", "));
        Err(wrong.hint(hint).into())
    }

    /// The bytes of each of `files`, which come to the asset cache first.
    pub(super) async fn hosted(&self, files: Vec<HostedFile>) -> Result<Vec<Vec<u8>>, Failed> {
        let begun = self.first.ask(move |scope| {
            let state = State::of(scope);
            let one = |file| {
                let path = state.hosted.path(&file);
                hosted::begin(state, file).map(|got| (path, got))
            };
            let begun = files.into_iter().map(one).collect::<Result<Vec<_>, _>>()?;
            Ok::<_, Failure>((begun, Arc::clone(&state.hosted.files)))
        });
        let (begun, files) = begun.await?;
        let mut all = Vec::with_capacity(begun.len());
        for (path, got) in begun {
            got.await.map_err(|failed| failed.diagnostic())?;
            all.push(read(&*files, &path.to_string_lossy())?);
        }
        Ok(all)
    }

    /// `aula export`: checks and saves the video as a build does, with each open move an error, and writes one MP4 file (H.264
    /// and AAC) from the saved files, as `aula export-cloud` does.
    pub(super) async fn export(&self, cwd: &str, command: &Command) -> Result<CheckEnd, Failed> {
        enough_memory(command, self.kept.queue.most_memory())?;
        let out = mp4_file(cwd, command.positional.first().map_or("", String::as_str))?;
        let format = VideoFormat::new(command.resolution, command.fps);
        holds_clip(&self.kept, format)?;
        let command_of = || self.ffmpeg().boxed_local();
        let ffmpeg = Ffmpeg { command: &command_of, stop: Arc::clone(&self.stop) };
        let work = self.work_folder()?;
        let folder = async || {
            // Before the speech and the drawings, which take long.
            ffmpeg.starts().await?;
            Ok(Folder::new(Arc::clone(&self.files), work.path.clone())?)
        };
        let (checked, saved) = match self.run(command, folder).await {
            Ok(ran) => ran,
            Err(NotSaved::Refused(problems) | NotSaved::Unspoken(_, problems)) => {
                return Err(Failed::Problems(problems));
            }
            Err(NotSaved::Wrong(checked)) => {
                let lines = vec![stopped_line(checked.selected.one()?)];
                return Ok(CheckEnd { lines, ok: false });
            }
            Err(NotSaved::Failed(failed)) => return Err(failed),
        };
        let one = checked.videos.into_iter().zip(saved).next();
        let (video, saved) = one.expect("an export has one video");
        let voice = &video.listed.narrator;
        let folder = SavedFolder { files: Arc::clone(&self.files), path: work.path.clone() };
        let player = serde_json::from_value(saved.player).expect("it is a `PlayerVideo`");
        let times = folder.times(&player, voice)?;
        let file = Mp4 { out: &out, format, captions: command.captions };
        let first = self.first.clone();
        let say = Arc::new(move |line: &str| tell(&first, line.to_owned(), true));
        let Made { seconds, srt } =
            folder.film(times, voice, &file, &work, &ffmpeg, &self.runner, say).await?;
        let music = video.loaded.look.music.as_ref().map(|music| music.track.as_str());
        let mut lines = vec![result_line(&out, seconds, command.narrator.as_deref(), music)];
        lines.extend(srt);
        Ok(CheckEnd { lines, ok: true })
    }
}
