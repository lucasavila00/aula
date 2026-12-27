//! The MP4 file of a video, from its scenes and its sound: `aula-render` draws the frames, and ffmpeg encodes them.
//! `aula export` makes the scenes and the sound in its run, and `aula export-cloud` reads those that a build saved.

use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::Arc;

use aula_check::export::{
    ClipFile, ExportOptions, VideoFormat, clip_input, export_plan, export_sync,
};
use aula_check::types::SnapshotLook;
use aula_command::Captions;
use aula_contract::NarrationLanguage;
use aula_diagnostic::Diagnostic;
use aula_narration::captions::CaptionedVideo;
use aula_stage::music;
use futures_util::future::LocalBoxFuture;

use crate::Files;
use crate::chapters::Failed;
use crate::draw::{Encoder, Scene, clip, clip_memory, make_folder, write};
use crate::ffmpeg::{Ran, Stop};
use crate::host::{Failure, remove};
use crate::kept::Kept;
use crate::order::{Layer, Order};
use crate::runner::{Runner, in_order};

/// The arguments of an ffmpeg that writes only errors, and asks nothing.
const QUIET: [&str; 5] = ["-hide_banner", "-loglevel", "error", "-nostdin", "-y"];

/// The memory of an ffmpeg that only reads the start of a clip.
pub const PROBE_MEMORY: u64 = 72 << 20;

/// The folder of the files that the command needs only until its end: the drop removes it.
pub struct WorkFolder<'a> {
    files: &'a dyn Files,
    pub path: PathBuf,
}

impl<'a> WorkFolder<'a> {
    /// A new folder in `temp`, the folder of the temporary files.
    pub fn new(files: &'a dyn Files, temp: &str) -> Result<Self, Failure> {
        let mut random = [0; 8];
        getrandom::fill(&mut random).map_err(|error| Failure::from(error.to_string()))?;
        let path = Path::new(temp).join(format!("aula-{:016x}", u64::from_ne_bytes(random)));
        make_folder(files, &path)?;
        Ok(Self { files, path })
    }
}

impl Drop for WorkFolder<'_> {
    fn drop(&mut self) {
        // It is in the folder of the temporary files: the system removes what stays.
        let _ = remove(self.files, &self.path);
    }
}

/// An error when no chapter of `format` ever fits in the memory of the process.
pub fn holds_clip(kept: &Kept, format: VideoFormat) -> Result<(), Diagnostic> {
    let what = format!("a chapter at --resolution {}", format.height);
    let fix = "use a lower --resolution, set a larger limits.maxMemoryGigabytes, or give the computer or the container more memory";
    kept.gate.holds(&what, clip_memory(format), fix)
}

/// The ffmpeg on the PATH.
pub struct Ffmpeg<'a> {
    /// Gives its command, with no argument.
    pub command: &'a dyn Fn() -> LocalBoxFuture<'a, Result<Command, Failed>>,
    pub stop: Arc<Stop>,
}

/// The end of an ffmpeg that is on the PATH.
fn started(ran: Option<Ran>) -> Result<Ran, Failed> {
    let missing =
        || Diagnostic::error("ffmpeg is not on the PATH").code("api-error").hint("install ffmpeg");
    ran.ok_or_else(|| missing().into())
}

impl Ffmpeg<'_> {
    async fn with(&self, args: &[&str]) -> Result<Command, Failed> {
        let mut command = (self.command)().await?;
        command.args(args);
        Ok(command)
    }

    /// Runs it with `args`, and gives an error when it fails.
    async fn run(&self, args: &[String]) -> Result<(), Failed> {
        let mut command = self.with(&QUIET).await?;
        command.args(args);
        started(self.stop.run(command, None)?)?.passed()
    }

    /// An error when it does not start.
    pub async fn starts(&self) -> Result<(), Failed> {
        self.run(&["-version".to_owned()]).await
    }
}

/// Whether the clip `file` has sound. `ffmpeg` is its command with no argument. With no output file, it always ends with an
/// error.
pub fn heard(mut ffmpeg: Command, stop: &Stop, file: &str) -> Result<bool, Failed> {
    ffmpeg.args(clip_input(file));
    let ran = started(stop.run(ffmpeg, None)?)?;
    if ran.reads() {
        return Ok(ran.sound());
    }
    let error = format!("ffmpeg cannot read the clip {file} as an MP4, WebM, WAV or MP3 file");
    Err(Diagnostic::error(error).code("api-error").hint("save the clip again as MP4").into())
}

/// What a video shows and says.
pub struct Film<'a> {
    /// The names of the chapters: those of their files in the work folder.
    pub names: &'a [String],
    /// The scene of each chapter.
    pub scenes: &'a [Arc<Scene>],
    /// The times, at the frame rate of the file.
    pub times: &'a CaptionedVideo,
    /// The samples of the whole video, at [`music::RATE`].
    pub sound: &'a [f32],
    /// Each clip, in order: its file, and the file of the picture of a sound.
    pub clips: Vec<(String, Option<String>)>,
    pub look: &'a SnapshotLook,
    pub background: &'a str,
    pub language: NarrationLanguage,
}

/// The file to write.
pub struct Mp4<'a> {
    pub out: &'a str,
    pub format: VideoFormat,
    pub captions: Option<Captions>,
}

/// What a finished file is.
pub struct Made {
    pub seconds: f64,
    /// The SRT file next to it.
    pub srt: Option<String>,
}

/// What the command did now.
#[derive(Clone, Copy)]
pub enum Did {
    /// It drew a frame.
    Frame,
    /// It encoded each chapter, and starts to put them in one file with the sound.
    Chapters,
}

impl Mp4<'_> {
    /// Writes the file of `film`. `did` gets the progress.
    pub async fn write(
        &self,
        film: Film<'_>,
        files: &dyn Files,
        work: &WorkFolder<'_>,
        ffmpeg: &Ffmpeg<'_>,
        runner: &Runner,
        did: &Arc<dyn Fn(Did) + Send + Sync>,
    ) -> Result<Made, Failed> {
        let Self { out, format, captions } = *self;
        let clips =
            in_order(film.clips.into_iter().enumerate().map(async |(at, (file, picture))| {
                let (command, stop) = (ffmpeg.with(&[]).await?, Arc::clone(&ffmpeg.stop));
                let work = move || {
                    let heard = heard(command, &stop, &file)?;
                    Ok(ClipFile { file, picture, heard })
                };
                runner
                    .run(Order { sentence: at, ..Order::first(Layer::Render) }, PROBE_MEMORY, work)
                    .await
            }));
        let clips = clips.await?;
        let plan = export_plan(
            film.times,
            &ExportOptions {
                work: &work.path.to_string_lossy(),
                out,
                chapters: film.names,
                format,
                captions,
                look: film.look,
                background: film.background,
                language: film.language,
                clips: &clips,
            },
        );
        let sound = aula_media::float_wav(film.sound, music::RATE as u32);
        write(files, Path::new(&plan.audio), &sound)?;
        let size = (format.width as u16, format.height as u16);
        let videos = plan.chapters.into_iter().zip(film.scenes).enumerate();
        let videos = videos.map(async |(at, (chapter, scene))| {
            let mut command = ffmpeg.with(&QUIET).await?;
            command.args(&chapter.ffmpeg);
            let (scene, stop, did) = (Arc::clone(scene), Arc::clone(&ffmpeg.stop), Arc::clone(did));
            let work = move || {
                let encoder = Encoder { ffmpeg: command, stop: &stop };
                started(clip(&scene, &chapter, size, encoder, &|| did(Did::Frame))?)?.passed()
            };
            let order = Order { chapter: at, ..Order::first(Layer::Render) };
            runner.run(order, clip_memory(format), work).await
        });
        // The other programs end before the work folder goes.
        in_order(videos).await.inspect_err(|_| ffmpeg.stop.end())?;
        did(Did::Chapters);
        make_folder(files, Path::new(out).parent().unwrap_or(Path::new("/")))?;
        write(files, Path::new(&plan.concat.0), plan.concat.1.as_bytes())?;
        write(files, Path::new(&plan.captions.0), plan.captions.1.as_bytes())?;
        ffmpeg.run(&plan.ffmpeg).await?;
        let written = started(ffmpeg.stop.run(ffmpeg.with(&["-i", out]).await?, None)?)?;
        let seconds = written.seconds(out)?;
        export_sync(out, seconds, film.times.video.end.seconds, format.fps)?;
        if let Some(srt) = &plan.srt {
            write(files, Path::new(srt), plan.captions.1.as_bytes())?;
        }
        Ok(Made { seconds, srt: plan.srt })
    }
}
