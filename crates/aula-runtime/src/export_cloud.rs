//! `aula export-cloud`: the MP4 file of a video from the files that a build saved (docs/contracts/build-play.md). It loads no
//! project, runs no JavaScript, makes no speech and sends no request.

use std::path::PathBuf;
use std::process;
use std::sync::{Arc, Mutex, PoisonError};
use std::time::{Duration, Instant};

use aula_check::export::{VideoFormat, mp4_file, result_line};
use aula_check::saved::saved_video;
use aula_check::types::SnapshotLook;
use aula_command::Command;
use aula_contract::{ChapterSound, ChapterTimes, PlayerVideo, SavedScene, VIDEO_FILE, VideoTimes};
use aula_diagnostic::Diagnostic;
use aula_site::paths::resolve;
use aula_stage::mix::{Part, join};
use aula_stage::sound::decode;
use cached_dag::in_order;
use futures_util::future::{FutureExt, ready};
use serde::de::DeserializeOwned;

use crate::Files;
use crate::chapters::Failed;
use crate::checking::problems;
use crate::draw::Scene;
use crate::files::lock_files;
use crate::host::{Failure, read};
use crate::kept::Kept;
use crate::mp4::{Did, Ffmpeg, Film, Made, Mp4, WorkFolder, holds_clip};
use crate::nodes::{Context, Place, Runner, guarded, run};
use crate::outside::new_runtime;

/// The time between two lines of the progress of the drawing.
const QUIET: Duration = Duration::from_secs(5);

/// The height of the file, in pixels, with no `--resolution`.
const HEIGHT: u32 = 1080;

/// What `aula export-cloud` gets from its process.
pub struct ExportCloud {
    /// The files of the disk.
    pub files: Arc<dyn Files>,
    /// The current folder.
    pub cwd: String,
    /// The folder of the temporary files.
    pub temp: String,
    /// Its cores and its memory.
    pub kept: Arc<Kept>,
    /// Gives the command that starts ffmpeg, with no argument.
    pub ffmpeg: fn() -> process::Command,
    /// Prints a line of the progress, or the result.
    pub say: fn(&str),
}

/// Shows a line of the progress.
pub type Say = Arc<dyn Fn(&str) + Send + Sync>;

/// The folder of the saved files of a video.
#[derive(Clone)]
pub struct Folder {
    pub files: Arc<dyn Files>,
    pub path: PathBuf,
}

fn wrong_file(name: &str, why: impl std::fmt::Display) -> Failed {
    let error = Diagnostic::error(format!("the saved file {name}: {why}")).code("api-error");
    error.hint("use the files and the program of the version of aula that built the video").into()
}

impl Folder {
    fn path(&self, name: &str) -> String {
        self.path.join(name).to_string_lossy().into_owned()
    }

    fn json<T: DeserializeOwned>(&self, name: &str) -> Result<T, Failed> {
        let bytes = read(&*self.files, &self.path(name))?;
        serde_json::from_slice(&bytes).map_err(|error| wrong_file(name, error))
    }

    fn scene(&self, SavedScene { scene, pictures }: &SavedScene) -> Result<Scene, Failed> {
        let bytes = aula_scene::gunzip(&read(&*self.files, &self.path(&scene.name))?)
            .map_err(|error| wrong_file(&scene.name, error))?;
        // A scene names each picture by the SHA-256 of its bytes, which is the name of the file.
        let pictures = pictures
            .iter()
            .map(|one| Ok((one.name.clone(), read(&*self.files, &self.path(&one.name))?)));
        Ok(Scene { bytes, pictures: pictures.collect::<Result<_, Failed>>()? })
    }

    /// The times of `video` by its prebuilt voice `voice`.
    pub fn times(&self, video: &PlayerVideo, voice: &str) -> Result<VideoTimes, Failed> {
        let file = video.times.get(voice).ok_or_else(|| {
            let voices: Vec<_> = video.times.keys().map(String::as_str).collect();
            Diagnostic::error(format!("the video has no prebuilt voice {voice}"))
                .code("wrong-argument")
                .hint(format!("give one of its voices: {}", voices.join(", ")))
        })?;
        self.json(file)
    }

    /// Writes the MP4 file `file` of the video with the times `times`, by the voice `voice`. `say` gets the progress.
    #[expect(clippy::too_many_arguments, reason = "each one is another part of the command")]
    pub async fn film(
        &self,
        times: VideoTimes,
        voice: &str,
        file: &Mp4<'_>,
        work: &WorkFolder<'_>,
        ffmpeg: &Ffmpeg<'_>,
        runner: &Runner,
        say: Say,
    ) -> Result<Made, Failed> {
        let times = Arc::new(times);
        let chapters = &times.chapters;
        let sounds = (0..chapters.len()).map(async |chapter| {
            let (folder, times) = (self.clone(), Arc::clone(&times));
            let place = Place { chapter, ..Place::default() };
            run!(runner, place, SavedSound { folder, times, chapter })
        });
        let sounds = in_order(sounds).await?;
        let parts = sounds.iter().zip(chapters);
        let parts: Vec<_> =
            parts.map(|(samples, one)| Part { samples, length: one.samples }).collect();
        let sound = join(&parts);
        let scenes = chapters.iter().map(|one| self.scene(&one.scene).map(Arc::new));
        let scenes = scenes.collect::<Result<Vec<_>, _>>()?;
        let frames = scenes.iter().map(|scene| scene.frames()).collect::<Result<Vec<_>, _>>()?;

        let all = saved_video(&times, &frames, file.format.fps);
        let clips = all.video.chapters.iter().flat_map(|chapter| &chapter.clips);
        let clips = clips.map(|one| {
            (self.path(&one.path), one.image.as_ref().map(|picture| self.path(picture)))
        });
        let look = SnapshotLook {
            narrator: voice.to_owned(),
            notice: times.notice.clone(),
            captions: times.captions,
            // It is in the sound.
            music: None,
        };
        let names: Vec<_> = (0..chapters.len()).map(|at| format!("{at:02}")).collect();
        let film = Film {
            names: &names,
            scenes: &scenes,
            times: &all,
            sound: &sound,
            clips: clips.collect(),
            look: &look,
            background: chapters.first().map_or("", |one| &one.background),
            language: times.language,
        };
        let count = all.video.chapters.iter().map(|one| one.frames.len()).sum();
        let drawing = Drawing { count, now: Mutex::new((0, Instant::now())), say };
        let did: Arc<dyn Fn(Did) + Send + Sync> = Arc::new(move |did| drawing.did(did));
        file.write(film, &*self.files, work, ffmpeg, runner, &did).await
    }

    /// The final sound of `chapter`, with its tail.
    pub fn sound(&self, chapter: &ChapterTimes) -> Result<Vec<f32>, Failed> {
        let ChapterSound::Saved { file, tail } = &chapter.sound else {
            let error = Diagnostic::error("the video has no final sound: the browser speaks it");
            return Err(error.code("api-error").hint("build it with prebuilt sound").into());
        };
        let samples = (chapter.samples + tail) as usize;
        decode(&read(&*self.files, &self.path(file))?, samples).map_err(|why| wrong_file(file, why))
    }
}

/// The frames that are drawn, and the time of the last line about them.
struct Drawing {
    count: usize,
    now: Mutex<(usize, Instant)>,
    say: Say,
}

impl Drawing {
    fn did(&self, did: Did) {
        match did {
            Did::Frame => {
                let mut now = self.now.lock().unwrap_or_else(PoisonError::into_inner);
                let (drawn, last) = &mut *now;
                *drawn += 1;
                if *drawn == self.count || last.elapsed() >= QUIET {
                    *last = Instant::now();
                    (self.say)(&format!("drew {drawn}/{} frames", self.count));
                }
            }
            Did::Chapters => (self.say)("writing the MP4 file"),
        }
    }
}

/// `aula export-cloud <video> <file.mp4>`: writes the file, and says its progress and its result.
///
/// # Errors
///
/// An argument is wrong, a saved file is not there or is not right, or ffmpeg fails.
pub fn export_cloud(command: &Command, with: &ExportCloud) -> Result<(), Vec<Diagnostic>> {
    let failed = |failure: Failure| problems(failure.into());
    // Its drop waits for the native work that runs.
    let runtime = new_runtime().map_err(failed)?;
    runtime.block_on(guarded(export(command, with))).map_err(problems)
}

async fn export(command: &Command, with: &ExportCloud) -> Result<(), Failed> {
    let ExportCloud { files, cwd, temp, kept, ffmpeg, say } = with;
    let format = VideoFormat::new(Some(command.resolution.unwrap_or(HEIGHT)), command.fps);
    holds_clip(kept, format)?;
    let place = |at: usize| command.positional.get(at).map_or("", String::as_str);
    let out = mp4_file(cwd, place(1))?;
    let folder = Folder { files: Arc::clone(files), path: resolve(cwd, place(0)).into() };
    let video: PlayerVideo = folder.json(VIDEO_FILE)?;
    let voice = command.narrator.as_ref().unwrap_or(&video.narrator);
    let times = folder.times(&video, voice)?;
    let command_of = || ready(Ok(ffmpeg())).boxed_local();
    let ffmpeg = Ffmpeg { command: &command_of, stop: Arc::default() };
    ffmpeg.starts().await?;

    let context =
        Context { files: Arc::clone(files), stop: Arc::clone(&ffmpeg.stop), of_project: None };
    let runner = Runner::new(&kept.queue, kept.new_run(), lock_files(files), context);
    let work = WorkFolder::new(&**files, temp)?;
    let file = Mp4 { out: &out, format, captions: command.captions };
    say("reading the saved files");
    let made = folder.film(times, voice, &file, &work, &ffmpeg, &runner, Arc::new(*say)).await?;
    say(&result_line(&out, made.seconds, Some(voice), None));
    Ok(())
}
